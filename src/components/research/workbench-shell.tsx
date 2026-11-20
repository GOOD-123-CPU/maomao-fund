'use client'

// 工作台统一壳层 — V3 石墨研究空间（/evidence /filings /forecast 三个独立工作台页共用）
// V3 全局框架：页面渲染于 AppShell（侧栏 / 顶栏 / 全局搜索 / 页脚）之内，
// 本组件只负责工作台页头（交叉链接行 → muted micro-label → 标题 → 一行描述）。
// 规格变更（Task 2-e）：
// - 面包屑与登录态 sr-only 文案走 wb.* i18n 键；eyebrow/标题/描述由调用方传 t() 结果
// - 导出通用 WorkbenchSteps 三步指示器（当前步高亮、已完成步带 verified 灯），供 filings 等用
// 全局搜索的「直接研究」：query 写入 sessionStorage('mm.pending-query') 后回首页，
// 由工作台 composer 预填并聚焦（不自动提交，避免误触发真实模型调用）。

import { useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-provider'
import { AppShell } from '@/components/shell/app-shell'
import type { AppView } from '@/components/shell/sidebar'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'

/** 交叉链接：站内路由（以 / 开头）走 next/link 客户端导航，其余按外链新开标签 */
export interface WorkbenchLink {
  href: string
  label: string
}

export interface WorkbenchShellProps {
  /** 工作台标识：决定侧栏高亮项与面包屑 */
  module: Exclude<AppView, 'home' | 'research'>
  /** 页头 micro-label（调用方传 t() 结果），如 t('fil.eyebrow') */
  eyebrow: string
  /** 页面标题（调用方传 t() 结果） */
  title: string
  /** 页面一行描述（max-w-3xl，调用方传 t() 结果） */
  description: string
  /** 页头上方的交叉链接行（micro-label 风格） */
  links?: WorkbenchLink[]
  /** 工作台主体内容（各 panel 小节） */
  children: React.ReactNode
}

// ---------- 三步指示器（规格 §5.4：导入来源 → 确认范围 → 查看核验结果） ----------

export interface WorkbenchStepsProps {
  /** 步骤标签（调用方传 t() 结果数组，如 [t('fil.step1'), …]） */
  steps: string[]
  /** 当前步骤（1 起始）；之前的步骤视为已完成（verified 灯），之后未开始 */
  current: number
  className?: string
}

/**
 * 通用三步指示器：
 * - 当前步高亮（primary 边框 + 主色数字 + 当前 LED）
 * - 已完成步带 verified 灯与核对编号
 * - 未开始步 muted
 * - 只读状态展示（非交互），aria 用 wb.steps.aria 完整句描述
 */
export function WorkbenchSteps({ steps, current, className }: WorkbenchStepsProps) {
  const { t } = useI18n()
  const total = steps.length
  const safeCurrent = Math.min(Math.max(current, 1), total)
  return (
    <nav
      aria-label={t('wb.steps.aria', { current: safeCurrent, total })}
      className={cn('flex flex-wrap items-stretch gap-2', className)}
    >
      {steps.map((label, i) => {
        const n = i + 1
        const done = n < safeCurrent
        const active = n === safeCurrent
        const tone = done ? 'text-verified' : active ? 'text-primary' : 'text-muted-foreground'
        return (
          <span
            key={label}
            aria-current={active ? 'step' : undefined}
            className={cn(
              'inline-flex min-h-9 flex-1 items-center gap-2 rounded-md border px-3 py-2 text-sm sm:flex-none sm:px-4',
              active ? 'border-primary/50 bg-primary/5 font-semibold' : 'border-border bg-background/60 font-medium',
            )}
          >
            <span className={cn('num text-xs', tone)}>{String(n).padStart(2, '0')}</span>
            <span aria-hidden className={cn('led', tone)} />
            <span className={cn('whitespace-nowrap', done || active ? 'text-foreground' : 'text-muted-foreground')}>{label}</span>
            <span className="sr-only">{done ? t('wb.steps.done') : active ? t('wb.steps.current') : t('wb.steps.todo')}</span>
          </span>
        )
      })}
    </nav>
  )
}

const BREADCRUMB_BY_MODULE: Record<Exclude<AppView, 'home' | 'research' | 'qa' | 'committee' | 'archive' | 'archived'>, 'wb.breadcrumb.filings' | 'wb.breadcrumb.forecast' | 'wb.breadcrumb.evidence'> = {
  filings: 'wb.breadcrumb.filings',
  forecast: 'wb.breadcrumb.forecast',
  evidence: 'wb.breadcrumb.evidence',
}

export function WorkbenchShell({
  module,
  eyebrow,
  title,
  description,
  links,
  children,
}: WorkbenchShellProps) {
  const router = useRouter()
  const { user, setOpen: openAuth, loading } = useAuth()
  const { t } = useI18n()
  const uid = user?.id ?? null

  // 全局搜索「直接研究」：暂存问题 → 回首页预填（不自动提交）
  const startResearchFromSearch = useCallback((query: string) => {
    try {
      sessionStorage.setItem('mm.pending-query', query)
    } catch {
      /* 隐私模式忽略 */
    }
    void router.push('/')
  }, [router])

  const openSession = useCallback<NonNullable<Parameters<typeof AppShell>[0]['onOpenSession']>>(
    (id) => {
      void router.push(`/?s=${id}`)
    },
    [router],
  )

  const goHomeView = useCallback(() => {
    void router.push('/')
  }, [router])

  return (
    <AppShell
      view={module}
      breadcrumb={t(BREADCRUMB_BY_MODULE[module])}
      onStartResearch={startResearchFromSearch}
      onOpenSession={openSession}
      onRequireAuth={() => openAuth(true)}
      onGoHome={() => void router.push('/')}
      // V2 IA 视图均挂在首页 SPA 状态机上；工作台路由页一律导航回首页
      onGoCommittee={goHomeView}
      onGoArchive={goHomeView}
      onOpenArchived={goHomeView}
      onOpenQAChat={goHomeView}
      onNewQAChat={goHomeView}
    >
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        {links && links.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {links.map(link =>
              link.href.startsWith('/') ? (
                <Link key={link.href} href={link.href} className="micro-label transition-colors hover:text-foreground">
                  {link.label}
                </Link>
              ) : (
                <a
                  key={link.href}
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="micro-label transition-colors hover:text-foreground"
                >
                  {link.label}
                </a>
              ),
            )}
          </div>
        )}
        <header className="border-b border-border pb-6">
          <p className="micro-label">{eyebrow}</p>
          <h1 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-tsec">{description}</p>
        </header>
        {children}
      </main>
      {/* loading 占位：避免登录态水合期间闪烁（uid 仅影响侧栏最近研究/搜索登录态，不阻断内容） */}
      {loading && <span className="sr-only">{t('wb.loginSyncing')}</span>}
      {!loading && !uid && <span className="sr-only">{t('wb.guestNotice')}</span>}
    </AppShell>
  )
}
