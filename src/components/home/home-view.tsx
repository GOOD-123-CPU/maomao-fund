'use client'

// Home 视图编排（V7 · ChatGPT 式极简首屏）：
// 首屏 = Hero（问候语 + 主输入 + 生成参数选择器）→ 推荐问题卡（随机 3 条 · 换一批 · 隐藏/恢复）。
// 「最近研究」区块已按需求移除 —— 历史会话统一收敛到侧栏（按模式分组）与「研究档案」视图。
// 组合分析弹层仍监听 Shell 的 mm:open-portfolio 事件。

import { useAuth } from '@/components/auth/auth-provider'
import { useEffect, useState } from 'react'
import { Hero } from '@/components/home/hero'
import { PromptSuggestions } from '@/components/home/prompt-suggestions'
import { PortfolioDialog } from '@/components/home/portfolio-dialog'
import type { OpenSessionFn } from '@/lib/client-utils'
import type { AttachmentMeta } from '@/lib/attachments'

interface HomeViewProps {
  /** 兼容保留（page.tsx 传入）：最近研究区块已移除，仅用于触发提示等轻量刷新 */
  onGoArchive?: () => void
  refreshKey: number
  onSubmit: (query: string, attachments?: AttachmentMeta[]) => Promise<void> | void
  /** 兼容保留（page.tsx 传入）：历史会话统一经侧栏 / 研究档案打开 */
  onOpenSession: OpenSessionFn
  /** 工作台全局搜索「发起研究」带回的预填问题（不自动提交） */
  initialQuery?: string
}

export function HomeView({ onSubmit, initialQuery }: HomeViewProps) {
  const { user, setOpen: openAuth } = useAuth()
  const [portfolioOpen, setPortfolioOpen] = useState(false)

  // Shell（侧栏 / 搜索面板）「组合分析」→ 登录则打开弹层，否则触发登录
  useEffect(() => {
    const onOpenPortfolio = () => {
      if (user) setPortfolioOpen(true)
      else openAuth(true)
    }
    window.addEventListener('mm:open-portfolio', onOpenPortfolio)
    return () => window.removeEventListener('mm:open-portfolio', onOpenPortfolio)
  }, [user, openAuth])

  return (
    <div className="w-full">
      {/* 首屏：问候语 + 主输入 + 生成参数选择器（V2 hero：内容优先，别无他物） */}
      <Hero onSubmit={onSubmit} initialQuery={initialQuery} />

      {/* home-sections：推荐问题（V2 结构，760px 窄栏居中） */}
      <div className="mx-auto w-full max-w-[742px] px-1 pb-12 max-[640px]:px-3">
        <PromptSuggestions
          onPick={(q) => {
            // 与全局搜索草稿一致：填入输入框 + 聚焦（不自动提交）
            window.dispatchEvent(new CustomEvent('mm:composer-draft', { detail: { query: q } }))
            window.dispatchEvent(new CustomEvent('mm:focus-composer'))
          }}
        />
      </div>

      {user && <PortfolioDialog key={`p-${user.id}`} open={portfolioOpen} onOpenChange={setPortfolioOpen} />}
    </div>
  )
}
