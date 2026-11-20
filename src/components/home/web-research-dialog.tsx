'use client'

// 实时资讯检索（联网 web research）弹层 — 工作区弹层宿主模块之一（V3 重设计）
// - 数据：/api/market/news（z-ai web_search 真实网络检索；标题/来源/日期/链接原样透传，零虚构）
// - 交互：关键词检索 / 热门话题一键检索 → 结果卡片列表（来源徽章 + 摘要 + 外链溯源 + 一键「发起研究」）
// - 状态完备：骨架屏加载 / 失败重试 / 空结果引导 / 结果计数回显
// - 口径诚实：结果仅作研究线索，不构成投资建议；不做 AI 改写

import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ExternalLink, Flame, Loader2, Newspaper, Search, SearchX } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'
import type { NewsItem } from '@/lib/types'

interface WebResearchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 以资讯标题为线索发起研究（宿主接管跳转与发起） */
  onQuickResearch: (query: string) => void
}

/** 热门检索话题（一键填充 + 检索；覆盖宏观 / 个股 / 行业 / 商品高频研究入口） */
const HOT_TOPICS = ['美联储 降息', '贵州茅台 最新公告', 'A股 今日复盘', '宁德时代 业绩', '黄金价格 走势', '港股 科技股']

export function WebResearchDialog({ open, onOpenChange, onQuickResearch }: WebResearchDialogProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [items, setItems] = useState<NewsItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [searched, setSearched] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 60)
      return () => window.clearTimeout(timer)
    }
  }, [open])

  const runSearch = async (raw: string) => {
    const kw = raw.trim()
    if (!kw || loading) return
    setQuery(kw)
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/market/news?q=${encodeURIComponent(kw)}&num=8`, { cache: 'no-store' })
      const data = (await res.json().catch(() => null)) as { items?: NewsItem[]; error?: string } | null
      if (!res.ok) throw new Error(data?.error ?? `${res.status}`)
      setItems(Array.isArray(data?.items) ? data.items : [])
      setSearched(kw)
    } catch (e) {
      setError(e instanceof Error && e.message && !/^\d+$/.test(e.message) ? e.message : t('workspace.news.error'))
      setItems([])
      setSearched(kw)
    } finally {
      setLoading(false)
    }
  }

  const hasResults = items.length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        {/* 头部：品牌化资讯台标 */}
        <DialogHeader className="border-b border-border/60 px-5 pb-4 pt-5">
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-accent-faint text-primary">
              <Newspaper className="size-4" strokeWidth={1.8} aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col">
              <span>{t('workspace.news.title')}</span>
              <span className="micro-label mt-0.5 flex items-center gap-1.5 font-normal">
                <span className="inline-block size-1.5 rounded-full bg-[var(--hue-green)]" aria-hidden />
                LIVE · WEB RESEARCH
              </span>
            </span>
          </DialogTitle>
          <DialogDescription className="ps-[42px] text-left">{t('workspace.news.desc')}</DialogDescription>
        </DialogHeader>

        {/* 检索行（大输入 + 主按钮） */}
        <div className="px-5 pt-4">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void runSearch(query)
            }}
            className="field flex h-[46px] items-center gap-2.5 rounded-[12px] border border-border bg-background px-3.5 transition-colors focus-within:border-primary/60"
          >
            <Search className="size-4 shrink-0 text-subtle" aria-hidden />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('workspace.news.placeholder')}
              aria-label={t('workspace.news.placeholder')}
              className="h-full w-full min-w-0 border-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-subtle"
            />
            <Button
              type="submit"
              size="sm"
              disabled={loading || !query.trim()}
              className="primary-btn h-9 shrink-0 gap-1.5 rounded-[9px] px-3.5 text-xs font-semibold"
            >
              {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Search className="size-3.5" aria-hidden />}
              {loading ? t('workspace.news.searching') : t('workspace.news.title')}
            </Button>
          </form>

          {/* 热门检索（未检索时引导；检索后收起为紧凑单行） */}
          <div className={cn('mt-3', hasResults && 'hidden')}>
            <p className="micro-label mb-1.5 flex items-center gap-1.5">
              <Flame className="size-3 text-primary" aria-hidden />
              {t('workspace.news.hotLabel')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {HOT_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => void runSearch(topic)}
                  className="rounded-full border border-border bg-card px-3 py-1.5 text-[11px] text-tsec outline-none transition-colors hover:border-primary/50 hover:bg-accent-faint hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  {topic}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 结果区（限高滚动；骨架屏 / 重试 / 空态 / 卡片列表） */}
        <div className="nice-scroll max-h-[52vh] min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-3">
          {loading ? (
            <div className="space-y-2.5" aria-hidden>
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="rounded-[12px] border border-border bg-card p-4">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-4 w-24 rounded-md" />
                    <Skeleton className="h-4 w-16 rounded-md" />
                  </div>
                  <Skeleton className="mt-2.5 h-4.5 w-[85%] rounded-md" />
                  <Skeleton className="mt-2 h-3.5 w-[70%] rounded-md" />
                  <Skeleton className="mt-3 h-3 w-32 rounded-md" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 rounded-[12px] border border-dashed border-border px-6 py-10 text-center">
              <SearchX className="size-6 text-destructive" aria-hidden />
              <p className="text-sm text-destructive">{error}</p>
              <Button variant="outline" size="sm" onClick={() => void runSearch(searched)} className="gap-1.5">
                <Loader2 className="size-3.5" aria-hidden />
                {t('workspace.news.retry')}
              </Button>
            </div>
          ) : searched && items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-[12px] border border-dashed border-border px-6 py-10 text-center">
              <SearchX className="size-6 text-subtle" aria-hidden />
              <p className="text-sm text-muted-foreground">{t('workspace.news.empty')}</p>
            </div>
          ) : hasResults ? (
            <>
              <p className="micro-label mb-2">{t('workspace.news.resultCount', { q: searched, count: items.length })}</p>
              <ul className="space-y-2.5">
                {items.map((n, i) => (
                  <li
                    key={`${n.url}-${i}`}
                    className="group rounded-[12px] border border-border bg-card p-4 transition-colors hover:border-primary/40"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        aria-hidden
                        className="num mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-accent text-[11px] font-semibold text-muted-foreground"
                      >
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <a
                          href={n.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[13px] font-semibold leading-6 text-foreground transition-colors hover:text-primary"
                        >
                          <span className="line-clamp-2">{n.title}</span>
                        </a>
                        {n.summary && (
                          <p className="mt-1 line-clamp-2 text-[11px] leading-5 text-muted-foreground">{n.summary}</p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-subtle">
                          <span className="inline-flex max-w-[180px] items-center gap-1 truncate rounded-full bg-accent px-2 py-0.5 font-medium text-muted-foreground">
                            <ExternalLink className="size-2.5 shrink-0" aria-hidden />
                            <a href={n.url} target="_blank" rel="noopener noreferrer" className="truncate hover:text-muted-foreground">
                              {n.source || (n.url ? new URL(n.url).hostname : '')}
                            </a>
                          </span>
                          {n.date && <span className="num">· {n.date}</span>}
                          <button
                            type="button"
                            onClick={() => onQuickResearch(n.title)}
                            className="ms-auto inline-flex items-center gap-1 rounded-full bg-accent-faint px-2.5 py-1 text-[10px] font-semibold text-primary outline-none transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                          >
                            <ArrowUpRight className="size-3" aria-hidden />
                            {t('workspace.news.useForResearch')}
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        <p className="border-t border-border/60 px-5 py-2.5 text-[11px] leading-5 text-subtle">{t('workspace.news.note')}</p>
      </DialogContent>
    </Dialog>
  )
}
