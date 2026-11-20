'use client'

// 对比模式裁决横幅：轮询 POST /api/compare，完成后渲染 VS 裁决台
// VS 得分对决（胜者金冠 + 分差 Δ）+ 裁决摘要 + 分维度对比 + 配置建议 + 明细表
// Task 4-b：
// - 默认折叠为一行摘要卡（GROUP VERDICT），展开才是完整裁决台；verdict 首次到达不强求展开
// - 轮询加上限：最多 20 次尝试或累计活跃 90 秒后停止自动刷新（提供「继续等待」手动重启）
// - 页面不可见（document.hidden）暂停轮询，恢复可见立即补一轮，隐藏时段不计入 90 秒
// - VS 区头部渲染全部参与方 chips（主对阵之外的标的以小号 chip 呈现）
// - 评分大字统一走 bits.tsx ScoreValue（scoreTone 语义色），本文件不再重复评分调色逻辑
// STATUS-01：文案全部 i18n；评分调色保持 ScoreValue 口径

import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ChevronDown, ChevronUp, Crown, RefreshCw, Sparkles, Trophy } from 'lucide-react'
import type { ComparisonVerdict } from '@/lib/types'
import { ratingTone } from '@/lib/client-utils'
import { cn } from '@/lib/utils'
import { ScoreValue, TerminalWait } from '@/components/research/bits'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/lib/i18n/provider'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

const MAX_ATTEMPTS = 20 // 轮询尝试上限
const MAX_ELAPSED_MS = 90_000 // 累计活跃时长上限（页面隐藏期间不计入）
const OK_DELAY_MS = 3_000
const ERR_DELAY_MS = 4_000

function VsScoreBlock({
  name,
  code,
  score,
  rating,
  winner,
  delay,
}: {
  name: string
  code: string
  score: number
  rating: string
  winner: boolean
  delay: number
}) {
  const { t } = useI18n()
  const tone = ratingTone(rating) // 仅评级徽章用；评分数字颜色统一由 ScoreValue（scoreTone）决定
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      className={cn(
        'panel-flat relative flex flex-1 items-center gap-4 p-4',
        winner && 'border-foreground/30',
      )}
    >
      {winner && (
        <Crown className="absolute -top-2.5 left-4 size-5 rounded-full bg-background p-0.5 text-foreground" aria-label={t('cmp.winnerShort')} />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{name}</p>
        <p className="num text-xs text-muted-foreground">{code}</p>
        <span className={cn('mt-1.5 inline-flex rounded border px-1.5 py-0.5 text-xs font-bold', tone.badge)}>
          {rating}
        </span>
      </div>
      <ScoreValue value={score} size="lg" className="shrink-0" />
    </motion.div>
  )
}

interface ComparisonBannerProps {
  groupId: string
}

export function ComparisonBanner({ groupId }: ComparisonBannerProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [verdict, setVerdict] = useState<ComparisonVerdict | null>(null)
  const [blockedReason,setBlockedReason]=useState<string | null>(null)
  const [stopped, setStopped] = useState(false) // 轮询达上限后停止自动刷新
  const [pollNonce, setPollNonce] = useState(0) // 「继续等待」→ 重置计数并重启轮询
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // groupId 变化时重置结果：render 期调整模式（官方推荐，避免 effect 内同步 setState 级联渲染）
  const [prevGroupId, setPrevGroupId] = useState(groupId)
  if (prevGroupId !== groupId) {
    setPrevGroupId(groupId)
    setVerdict(null)
    setBlockedReason(null)
    setStopped(false)
  }

  useEffect(() => {
    let cancelled = false
    let paused = false // document.hidden → 暂停轮询
    let attempts = 0
    let startedAt = Date.now() // 活跃累计时钟起点（隐藏时段通过平移扣除）
    let hiddenAt: number | null = null
    let gotVerdict = false
    let blocked = false
    let hitLimit = false

    const clearTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    // 唯一的排程入口：先清残留定时器（避免隐藏恢复时双链路），再判上限
    const schedule = (delay: number) => {
      if (cancelled || gotVerdict || blocked || hitLimit) return
      clearTimer()
      if (attempts >= MAX_ATTEMPTS || Date.now() - startedAt >= MAX_ELAPSED_MS) {
        hitLimit = true
        setStopped(true) // UI：对比裁决生成中 · 已暂停自动刷新 + 继续等待
        return
      }
      timerRef.current = setTimeout(run, delay)
    }

    const run = async () => {
      if (cancelled || paused || gotVerdict || blocked || hitLimit) return
      attempts += 1
      try {
        const res = await fetch('/api/compare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groupId }),
          cache: 'no-store',
        })
        const data = (await res.json().catch(() => null)) as { verdict?: ComparisonVerdict | null; status?:string; reason?:string } | null
        if (cancelled || gotVerdict || blocked) return
        if (data?.status==='blocked') { blocked = true; setBlockedReason(data.reason ?? t('cmp.blockedFallback')); return }
        const v = data?.verdict ?? null
        setVerdict(v)
        if (v) { gotVerdict = true; return }
        schedule(OK_DELAY_MS)
      } catch {
        if (cancelled || paused) return // 隐藏期间失败不排程，恢复可见时统一补一轮
        schedule(ERR_DELAY_MS)
      }
    }

    const onVisibility = () => {
      if (cancelled || gotVerdict || blocked || hitLimit) return
      if (document.hidden) {
        paused = true
        hiddenAt = Date.now()
        clearTimer()
      } else if (paused) {
        paused = false
        if (hiddenAt != null) {
          startedAt += Date.now() - hiddenAt // 隐藏时段不计入累计 90 秒
          hiddenAt = null
        }
        schedule(0) // 恢复可见立即补一轮
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    void run()
    return () => {
      cancelled = true
      clearTimer()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [groupId, pollNonce, t])

  // 手动重启：nonce 变化使 effect 重跑，尝试数与累计时钟随之归零
  const resumePolling = () => {
    setStopped(false)
    setPollNonce((n) => n + 1)
  }

  if (blockedReason) return <details className="panel p-4"><summary className="cursor-pointer text-sm font-medium">{t('cmp.blockedTitle')}</summary><p className="mt-2 text-sm text-muted-foreground">{blockedReason}</p><p className="mt-2 text-sm text-muted-foreground">{t('cmp.blockedBody')}</p></details>

  const rows = verdict?.rows ?? []
  const topScore = Math.max(...rows.map((r) => r.finalScore))
  const delta = rows.length >= 2 ? Math.abs(rows[0].finalScore - rows[1].finalScore) : null

  // ---------- 收起态：一行摘要卡（轮询状态常驻可见） ----------
  if (!open) {
    return (
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="panel-flat"
        aria-label={t('cmp.aria')}
      >
        <div className="flex items-center gap-2.5 p-3 sm:gap-3 sm:px-4">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={false}
            aria-label={t('cmp.expandAria')}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left sm:gap-3"
          >
            <span className="micro-label flex shrink-0 items-center gap-2 text-foreground/80">
              <Trophy className="size-3.5" aria-hidden />
              {t('cmp.label')}
            </span>
            {verdict ? (
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="micro-label shrink-0 rounded border border-foreground/25 bg-foreground/5 px-2 py-0.5 text-foreground">
                  {t('cmp.winner', { name: verdict.winner })}
                </span>
                <span className="min-w-0 flex-1 line-clamp-1 text-xs text-muted-foreground">{verdict.summary}</span>
              </span>
            ) : (
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {stopped ? (
                  <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50" aria-hidden />
                ) : (
                  <span className="led shrink-0 text-pending" aria-hidden />
                )}
                <span className="min-w-0 flex-1 line-clamp-1 text-xs text-muted-foreground">
                  {stopped
                    ? t('cmp.paused')
                    : rows.length > 0
                      ? t('cmp.pollingCount', { count: rows.length })
                      : t('cmp.polling')}
                </span>
              </span>
            )}
          </button>
          {stopped && (
            <Button
              size="sm"
              variant="outline"
              className="min-h-7 shrink-0 gap-1.5 border-border/70 bg-transparent px-2.5 text-xs"
              onClick={resumePolling}
            >
              <RefreshCw className="size-3" aria-hidden />
              {t('cmp.resumeWait')}
            </Button>
          )}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
        </div>
      </motion.section>
    )
  }

  // ---------- 展开态：完整裁决台 ----------
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="panel p-5 sm:p-6"
      aria-label={t('cmp.aria')}
    >
      {/* 头部 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
        <span className="micro-label flex items-center gap-2 text-foreground/80">
          <Trophy className="size-3.5" aria-hidden />
          {t('cmp.label')}
        </span>
        <div className="flex items-center gap-2">
          {delta != null && (
            <span className="num rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 text-xs text-muted-foreground">
              {t('cmp.delta', { points: delta })}
            </span>
          )}
          {verdict && (
            <span className="micro-label rounded border border-foreground/25 bg-foreground/5 px-2 py-0.5 text-foreground">
              {t('cmp.winner', { name: verdict.winner })}
            </span>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-expanded={true}
            aria-label={t('cmp.collapseAria')}
            className="flex items-center gap-1 rounded-md border border-border/70 bg-background/60 px-2 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <span className="micro-label">{t('common.collapse')}</span>
            <ChevronUp className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      {/* 裁决未就绪：终端等待态 / 达上限后的停等提示（展开态下同样可见） */}
      {!verdict && (
        stopped ? (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border/80 bg-muted/20 px-4 py-3">
            <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50" aria-hidden />
            <span className="text-sm text-muted-foreground">{t('cmp.paused')}</span>
            <Button
              size="sm"
              variant="outline"
              className="min-h-8 gap-1.5 border-border/70 bg-transparent text-xs"
              onClick={resumePolling}
            >
              <RefreshCw className="size-3.5" aria-hidden />
              {t('cmp.resumeWait')}
            </Button>
          </div>
        ) : (
          <div className="mt-4 space-y-3" role="status" aria-label={t('cmp.generatingAria')}>
            <TerminalWait label={t('cmp.waitLabel')} tone="gold" />
            <Skeleton className="h-4 w-full rounded" />
            <Skeleton className="h-4 w-2/3 rounded" />
          </div>
        )
      )}

      {verdict && (
        <>
          {/* 参与方全量 chips：>2 标的时 VS 区同样能看到全部参与方名称（主对阵之外的为小号 chip） */}
          {rows.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label={t('cmp.participants')}>
              <span className="micro-label shrink-0">{t('cmp.participants')}</span>
              {rows.map((r, i) => (
                <span
                  key={r.stockCode || `${r.stockName}-${i}`}
                  className={cn(
                    'num inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold',
                    i < 2
                      ? 'border-border/80 bg-muted/40 text-xs text-foreground/90'
                      : 'border-border/60 bg-muted/20 text-xs text-muted-foreground/80',
                  )}
                >
                  {r.stockName}
                  {r.stockCode && <span className="text-xs font-normal text-muted-foreground/60">{r.stockCode}</span>}
                </span>
              ))}
            </div>
          )}

          {/* VS 得分对决（主对阵保持前两个标的的详细对比） */}
          {rows.length >= 2 && (
            <div className="mt-4 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
              <VsScoreBlock
                name={rows[0].stockName}
                code={rows[0].stockCode}
                score={rows[0].finalScore}
                rating={rows[0].rating}
                winner={rows[0].finalScore >= topScore && rows[0].finalScore > rows[1].finalScore}
                delay={0}
              />
              <span
                className="num flex items-center justify-center text-sm font-bold tracking-widest text-muted-foreground/60"
                aria-hidden
              >
                VS
              </span>
              <VsScoreBlock
                name={rows[1].stockName}
                code={rows[1].stockCode}
                score={rows[1].finalScore}
                rating={rows[1].rating}
                winner={rows[1].finalScore >= topScore && rows[1].finalScore > rows[0].finalScore}
                delay={0.08}
              />
            </div>
          )}

          <div className="mt-4">
            <span className="micro-label">{t('cmp.summary')}</span>
            <p className="mt-1 text-[13px] leading-6 text-foreground/90">{verdict.summary}</p>
          </div>

          {/* 分维度对比 */}
          {verdict.dimensions?.length > 0 && (
            <div className="mt-4 space-y-2">
              <span className="micro-label">{t('cmp.dimensions')}</span>
              {verdict.dimensions.map((dim, i) => {
                const better = rows.find((r) => r.stockName === dim.better)
                const betterTone = better ? ratingTone(better.rating) : null
                return (
                  <div
                    key={i}
                    className="grid gap-x-3 gap-y-1 rounded-lg border border-border/60 bg-background/40 px-3 py-2 md:grid-cols-[2rem_9rem_7rem_1fr] md:items-baseline"
                  >
                    <span className="num text-xs font-bold text-muted-foreground/60">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="text-[13px] font-semibold">{dim.name}</span>
                    <span
                      className={cn(
                        'micro-label w-fit rounded border px-1.5 py-0.5',
                        betterTone ? betterTone.badge : 'border-bull/30 bg-bull/10 text-bull',
                      )}
                    >
                      {t('cmp.better', { name: dim.better })}
                    </span>
                    <span className="min-w-0 text-xs leading-5 text-muted-foreground">{dim.reason}</span>
                  </div>
                )
              })}
            </div>
          )}

          {/* 配置建议 */}
          {verdict.allocationSuggestion && (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary/[0.06] px-4 py-3">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0">
                <p className="micro-label text-primary">{t('cmp.allocation')}</p>
                <p className="mt-0.5 text-[13px] leading-6">{verdict.allocationSuggestion}</p>
              </div>
            </div>
          )}

          {/* 明细表（全量标的） */}
          {rows.length > 0 && (
            <div className="nice-scroll mt-4 overflow-x-auto border-t border-border/50 pt-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('cmp.colTarget')}</TableHead>
                    <TableHead className="text-center">AI Score</TableHead>
                    <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('cmp.colRating')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('cmp.colStrong')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('cmp.colWeak')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => {
                    const tone = ratingTone(row.rating)
                    const isWinner = row.stockName === verdict.winner
                    return (
                      <TableRow key={row.stockCode} className={cn(isWinner && 'bg-muted/30')}>
                        <TableCell>
                          <span className="text-[13px] font-semibold">
                            {isWinner && <Crown className="me-1 inline size-3 text-foreground" aria-label={t('cmp.winnerShort')} />}
                            {row.stockName}
                          </span>
                          <span className="num ms-1.5 text-xs text-muted-foreground">{row.stockCode}</span>
                        </TableCell>
                        <TableCell className="text-center">
                          <ScoreValue value={row.finalScore} size="sm" />
                        </TableCell>
                        <TableCell>
                          <span className={cn('micro-label rounded border px-1.5 py-0.5', tone.badge)}>{row.rating}</span>
                        </TableCell>
                        <TableCell className="hidden max-w-56 align-top md:table-cell">
                          <p className="line-clamp-2 text-xs leading-5 text-muted-foreground" title={row.strongest}>
                            {row.strongest}
                          </p>
                        </TableCell>
                        <TableCell className="hidden max-w-56 align-top md:table-cell">
                          <p className="line-clamp-2 text-xs leading-5 text-muted-foreground" title={row.weakest}>
                            {row.weakest}
                          </p>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </motion.section>
  )
}
