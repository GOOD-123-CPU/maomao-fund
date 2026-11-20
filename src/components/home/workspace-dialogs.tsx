'use client'

// 工作台弹层宿主（页面级单实例）：把原首页的次级区块收进侧栏入口
// - 事件驱动：侧栏 / 全局搜索派发 mm:open-market / mm:open-watchlist / mm:open-brief /
//   mm:open-flow / mm:open-slang / mm:open-portfolio / mm:open-news，本组件统一打开对应弹层
// - useIndices 全局唯一轮询实例迁至此处（首页极简化后不再持有），弹层关闭时数据复用
// - SlangDialog / PortfolioDialog / WebResearchDialog 自身就是 Dialog，直接透传 open 状态
// - V8 弹层壳：数据密集型工具弹层（行情/自选池/简报/流水线）统一「精简顶栏 + 大窗 + 全屏切换」，
//   移动端满屏（100dvh 无圆角），桌面默认 ~86vh 高 / 1280px 宽，一键 Maximize 全屏（解决"放大不了"）

import { useEffect, useState } from 'react'
import { Maximize2, Minimize2, X } from 'lucide-react'
import { useIndices } from '@/hooks/use-indices'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { MarketMonitor } from '@/components/home/market-monitor'
import { MarketPulse } from '@/components/home/market-pulse'
import { PipelineFlow } from '@/components/home/pipeline-flow'
import { PortfolioDialog } from '@/components/home/portfolio-dialog'
import { SlangDialog } from '@/components/home/slang-dialog'
import { SourceBrief } from '@/components/home/source-brief'
import { WatchlistSection } from '@/components/home/watchlist-section'
import { WebResearchDialog } from '@/components/home/web-research-dialog'
import { useAuth } from '@/components/auth/auth-provider'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'
import type { GroupSessionLite, OpenSessionFn } from '@/lib/client-utils'

type ModuleKey = 'market' | 'watchlist' | 'brief' | 'flow' | 'slang' | 'portfolio' | 'news'

const OPEN_EVENT: Record<ModuleKey, string> = {
  market: 'mm:open-market',
  watchlist: 'mm:open-watchlist',
  brief: 'mm:open-brief',
  flow: 'mm:open-flow',
  slang: 'mm:open-slang',
  portfolio: 'mm:open-portfolio',
  news: 'mm:open-news',
}

/** 顶栏操作按钮（全屏切换 / 关闭）：44px 触达 + focus 环 */
const BAR_BTN =
  'flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border/60 bg-muted/20 text-muted-foreground outline-none transition-colors duration-150 hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60'

/** 弹层壳尺寸：移动端满屏（app 式无圆角），桌面默认大窗；full=true 时桌面也全屏。
 *  注意：ui/dialog 基类自带 sm:max-w-lg，基础类必须常驻 sm:max-w-none 才能在全屏态不被压回 512px */
function dialogShellCls(full: boolean, maxW = 'sm:max-w-[1280px]'): string {
  return cn(
    // 基础 = 满屏无圆角（移动端 app 式体验，任何端都不再有"放不大"的死角）
    'flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:max-w-none',
    !full && cn('sm:h-[calc(100dvh-3rem)] sm:w-[calc(100%-3rem)] sm:rounded-lg sm:border', maxW),
  )
}

/** 精简顶栏：标题 + 一句话说明（桌面）+ 全屏切换 + 关闭（radix 默认关闭钮由 showCloseButton=false 关掉） */
function DialogTopBar({
  title,
  desc,
  full,
  onToggleFull,
  onClose,
}: {
  title: string
  desc: string
  full: boolean
  onToggleFull: () => void
  onClose: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex shrink-0 items-center gap-2.5 border-b border-border/60 bg-background/90 px-4 py-2.5 backdrop-blur-md sm:gap-3 sm:px-5">
      <div className="min-w-0 flex-1">
        <DialogTitle className="truncate text-sm font-bold tracking-tight">{title}</DialogTitle>
        <DialogDescription className="hidden truncate text-xs leading-4 text-muted-foreground sm:block">
          {desc}
        </DialogDescription>
      </div>
      <button
        type="button"
        onClick={onToggleFull}
        aria-label={full ? t('workspace.exitFullscreen') : t('workspace.fullscreen')}
        aria-pressed={full}
        title={full ? t('workspace.exitFullscreen') : t('workspace.fullscreen')}
        className={BAR_BTN}
      >
        {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label={t('workspace.close')}
        title={t('workspace.close')}
        className={cn(BAR_BTN, 'hover:text-destructive')}
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  )
}

interface WorkspaceDialogsProps {
  refreshKey: number
  onOpenSession: OpenSessionFn
  onQuickResearch: (query: string) => void
}

export function WorkspaceDialogs({ refreshKey, onOpenSession, onQuickResearch }: WorkspaceDialogsProps) {
  const { t } = useI18n()
  const { user, setOpen: openAuth } = useAuth()
  const [open, setOpen] = useState<ModuleKey | null>(null)
  // 全屏切换（同一时刻只开一个弹层，单布尔足够；关闭时复位）
  const [full, setFull] = useState(false)
  // 全局唯一行情轮询实例（弹层按需展示；轮询本身轻量，保持首页极简架构下的单一持有方）
  const indices = useIndices(10_000)

  useEffect(() => {
    const handlerFor = (key: ModuleKey) => () => {
      if (key === 'watchlist' || key === 'portfolio') {
        // 登录态由打开方最终裁决：未登录先触发登录
        if (!user) {
          openAuth(true)
          return
        }
      }
      setFull(false)
      setOpen(key)
    }
    const unsubs = (Object.keys(OPEN_EVENT) as ModuleKey[]).map((key) => {
      const fn = handlerFor(key)
      window.addEventListener(OPEN_EVENT[key], fn)
      return () => window.removeEventListener(OPEN_EVENT[key], fn)
    })
    return () => unsubs.forEach((u) => u())
  }, [user, openAuth])

  const close = (o: boolean) => {
    if (!o) {
      setOpen(null)
      setFull(false)
    }
  }

  const openSessionInDialog = (id: string, group: GroupSessionLite[], gid: string | null) => {
    // 自选池内「发起研究/打开会话」：先关弹层再走宿主跳转
    setOpen(null)
    onOpenSession(id, group, gid)
  }

  return (
    <>
      <Dialog open={open === 'market'} onOpenChange={close}>
        <DialogContent showCloseButton={false} aria-describedby={undefined} className={dialogShellCls(full)}>
          <DialogTopBar
            title={t('workspace.market.title')}
            desc={t('workspace.market.desc')}
            full={full}
            onToggleFull={() => setFull((v) => !v)}
            onClose={() => close(false)}
          />
          <div className="@container nice-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="flex flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:gap-5 sm:p-5">
              <MarketPulse indices={indices} />
              <MarketMonitor indices={indices} onResearch={onQuickResearch} />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open === 'watchlist'} onOpenChange={close}>
        <DialogContent showCloseButton={false} aria-describedby={undefined} className={dialogShellCls(full)}>
          <DialogTopBar
            title={t('workspace.watchlist.title')}
            desc={t('workspace.watchlist.desc')}
            full={full}
            onToggleFull={() => setFull((v) => !v)}
            onClose={() => close(false)}
          />
          <div className="nice-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
              {user && (
                <WatchlistSection
                  refreshKey={refreshKey}
                  onOpenSession={openSessionInDialog}
                  onQuickResearch={onQuickResearch}
                />
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open === 'brief'} onOpenChange={close}>
        <DialogContent showCloseButton={false} aria-describedby={undefined} className={dialogShellCls(full)}>
          <DialogTopBar
            title={t('workspace.brief.title')}
            desc={t('workspace.brief.desc')}
            full={full}
            onToggleFull={() => setFull((v) => !v)}
            onClose={() => close(false)}
          />
          <div className="nice-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
              <SourceBrief />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open === 'flow'} onOpenChange={close}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          className={dialogShellCls(full, 'sm:max-w-[1024px]')}
        >
          <DialogTopBar
            title={t('workspace.flow.title')}
            desc={t('workspace.flow.desc')}
            full={full}
            onToggleFull={() => setFull((v) => !v)}
            onClose={() => close(false)}
          />
          <div className="nice-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5">
              <PipelineFlow />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 自身即 Dialog 的模块直接透传 */}
      <SlangDialog open={open === 'slang'} onOpenChange={close} />
      {user && <PortfolioDialog key={user.id} open={open === 'portfolio'} onOpenChange={close} />}
      <WebResearchDialog
        open={open === 'news'}
        onOpenChange={close}
        onQuickResearch={(q) => {
          setOpen(null)
          onQuickResearch(q)
        }}
      />
    </>
  )
}
