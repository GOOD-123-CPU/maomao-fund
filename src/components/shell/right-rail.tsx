'use client'

// 猫猫fund · 右侧状态栏（STATUS-01 壳层部分：页签式单一活动面板 + 四轴分离）
// - 研究视图：「证据 / 任务 / 材料」三个页签（tabs.evidence/tabs.tasks/tabs.materials），
//   单一活动面板互斥渲染；右栏隐藏时中央内容自动扩展（由 AppShell 条件挂载完成）
// - 四轴分离呈现：
//   · 任务执行轴 → TaskStatusBadge（任务页签）
//   · 证据复核轴 → ReviewStatusBadge（证据页签）
//   · 模型观点轴 → ModelOutputChip + 评级/仓位默认收起的可展开「模型输出」区块
//     （REVIEW_REQUIRED 记录中评级/仓位绝不作为主视觉）
//   · 发布状态轴 → PublishStatusBadge（任务页签）
// - 流程行：执行中显示阶段名（status.*），结束显示 status.pipelineDone，
//   有跳过阶段显示 status.executedSkipped；口径与 stepper.doneOf() 一致（skipped 不入分子分母）
// - 席位与表决卡（§6.3）：分析角色数 / 具备投票资格席位数 / 实际投票数 / 弃权数 /
//   缺席席位 / 名义权重合计 / 有效票权重（重归一化后），分别列示
// - 流程完成 ≠ 证据通过：completed（任务轴）与 review 轴永远分开渲染
// - 数据源：sessionHint（page.tsx 15s 轮询派生）+ 会话详情补拉（skippedStages / agents / voteLedger）
// - 全部数据 fail-soft：加载骨架 / 失败可重试（ErrorState），绝不占位假数字

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ChevronDown, ChevronRight, FileText } from 'lucide-react'
import { PIPELINE_STEPS, type PipelineStatus, type VoteLedgerRow } from '@/lib/types'
import type { OpenSessionFn } from '@/lib/client-utils'
import { ratingTone, relTime } from '@/lib/client-utils'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState, LoadingState } from '@/components/ui/states'
import {
  ModelOutputChip,
  PublishStatusBadge,
  ReviewStatusBadge,
  TaskStatusBadge,
  type ReviewState,
} from '@/components/ui/status-badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'
import { cn } from '@/lib/utils'

/** 研究视图的轻量状态（page.tsx 每 15s 轮询 GET /api/research/{id} 派生） */
export interface SessionHint {
  stockName: string | null
  stockCode: string | null
  status: PipelineStatus
  progress: number
  currentStepLabel?: string | null
  publicationStatus?: string | null
  publicationGaps?: number
  evidenceCount?: number | null
  query?: string | null
  /** 模型观点（V3.2 规范 §5：结果摘要五字段之一；取 CIO 最终评级 rating，与决策卡/pipeline 同源；仅为研究倾向，非交易信号） */
  stance?: string | null
  /** 模型观点分（0-100 finalScore，与 stance 配对展示） */
  finalScore?: number | null
  /** 模型置信度（%：模型自评，与证据可靠度独立） */
  confidence?: number | null
}

export interface RightRailProps {
  view: 'home' | 'research'
  sessionHint: SessionHint | null
  hintState: 'loading' | 'ready' | 'unavailable'
  onOpenSession: OpenSessionFn
}

// ---------- 通用小件 ----------

function SectionHead({ title }: { title: string }) {
  return <p className="micro-label border-b border-border pb-2">{title}</p>
}

function StatRow({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-[13px] text-tsec">{label}</span>
      <span className={cn('num text-[13px] font-semibold text-foreground', tone)}>{value}</span>
    </div>
  )
}

/** 任务轴 LED 语义色（与 TaskStatusBadge 轴一致；文字由徽章给出，双通道） */
function ledTone(status: PipelineStatus): string {
  if (status === 'completed') return 'text-verified'
  if (status === 'failed') return 'text-rejected'
  if (status === 'queued') return 'text-muted-foreground'
  return 'text-pending'
}

function pctText(v: number): string {
  if (!Number.isFinite(v)) return '—'
  return `${Number((v * 100).toFixed(1))}%`
}

/** 评级 → i18n 键（方向语义色随 data-updown 翻转，文字键固定） */
function ratingKey(rating: string | null | undefined): AllKey | null {
  const r = rating?.toUpperCase() ?? ''
  if (r === 'STRONG BUY') return 'rating.strongBuy'
  if (r === 'BUY') return 'rating.buy'
  if (r === 'HOLD') return 'rating.hold'
  if (r === 'SELL') return 'rating.sell'
  if (r === 'STRONG SELL') return 'rating.strongSell'
  return null
}

// ---------- 会话详情补拉（skippedStages / agents / voteLedger / 仓位区间） ----------

interface RailDetail {
  skipped: string[]
  roles: number
  ledger: VoteLedgerRow[] | null
  publicationStatus: string | null
  gaps: number
  rating: string | null
  finalScore: number | null
  confidence: number | null
  positionMin: number | null
  positionMax: number | null
}

interface RailDetailResult {
  data: RailDetail | null
  state: 'idle' | 'loading' | 'ready' | 'error'
}

const EMPTY_DETAIL: RailDetail = {
  skipped: [],
  roles: 0,
  ledger: null,
  publicationStatus: null,
  gaps: 0,
  rating: null,
  finalScore: null,
  confidence: null,
  positionMin: null,
  positionMax: null,
}

function useRailDetail(sid: string | null, hintStatus: PipelineStatus | null): RailDetailResult & { retry: () => void } {
  const [data, setData] = useState<RailDetail | null>(null)
  const [state, setState] = useState<RailDetailResult['state']>('idle')
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!sid) {
      setData(null)
      setState('idle')
      return
    }
    let cancelled = false
    setState('loading')
    void (async () => {
      try {
        const res = await fetch(`/api/research/${sid}`, { cache: 'no-store' })
        if (!res.ok) throw new Error('detail unavailable')
        const d = (await res.json().catch(() => null)) as {
          session?: { meta?: { audit?: { skippedStages?: unknown } } | null }
          agents?: { agentKey: string }[] | null
          decision?: {
            publicationStatus?: string | null
            publicationGaps?: unknown[]
            rating?: string | null
            finalScore?: number | null
            confidence?: number | null
            positionMin?: number | null
            positionMax?: number | null
            voteLedger?: VoteLedgerRow[] | null
          } | null
        } | null
        if (cancelled) return
        if (!d) throw new Error('detail unavailable')
        const skippedRaw = d.session?.meta?.audit?.skippedStages
        const skipped = Array.isArray(skippedRaw) ? skippedRaw.filter((x): x is string => typeof x === 'string') : []
        const agents = Array.isArray(d.agents) ? d.agents : []
        const roles = new Set(agents.map((a) => a.agentKey)).size
        const dec = d.decision ?? null
        setData({
          ...EMPTY_DETAIL,
          skipped,
          roles,
          ledger: Array.isArray(dec?.voteLedger) ? dec!.voteLedger! : null,
          publicationStatus: dec?.publicationStatus ?? null,
          gaps: Array.isArray(dec?.publicationGaps) ? dec!.publicationGaps!.length : 0,
          rating: dec?.rating ?? null,
          finalScore: typeof dec?.finalScore === 'number' ? dec.finalScore : null,
          confidence: typeof dec?.confidence === 'number' ? dec.confidence : null,
          positionMin: typeof dec?.positionMin === 'number' ? dec.positionMin : null,
          positionMax: typeof dec?.positionMax === 'number' ? dec.positionMax : null,
        })
        setState('ready')
      } catch {
        if (!cancelled) {
          setData(null)
          setState('error')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sid, hintStatus, nonce])

  return { data, state, retry: () => setNonce((n) => n + 1) }
}

/** 席位统计（§6.3）：全席位对账，名义权重恒为 1.0，有效权重按已投票席位重归一化 */
function seatStatsOf(detail: RailDetail | null) {
  const ledger = detail?.ledger ?? null
  if (!ledger || ledger.length === 0) return null
  const cast = ledger.filter((r) => r.vote === 'BUY' || r.vote === 'HOLD' || r.vote === 'SELL')
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const nominal = ledger.reduce((a, r) => a + num(r.nominalWeight), 0)
  const effective = cast.reduce((a, r) => a + num(r.effectiveWeight), 0)
  return {
    roles: detail?.roles ?? 0,
    seats: ledger.length,
    cast: cast.length,
    abstain: ledger.filter((r) => r.vote === 'ABSTAIN').length,
    absent: ledger.filter((r) => r.vote === 'ABSENT').length,
    nominal,
    effective,
  }
}

// ---------- 工作台模式（首页右栏，保持区块式） ----------

interface WorkspaceStats {
  researchCount: number | null
  filingsCount: number | null
  watchCount: number | null
  /** 最近一条研究的复核摘要（列表 + 详情两次请求派生；任一失败即 null） */
  latest: {
    id: string
    title: string
    createdAt: string
    status: PipelineStatus
    publicationStatus: string | null
    gaps: number
  } | null
}

function useWorkspaceStats(enabled: boolean): WorkspaceStats & { loaded: boolean } {
  const [stats, setStats] = useState<WorkspaceStats & { loaded: boolean }>({
    researchCount: null,
    filingsCount: null,
    watchCount: null,
    latest: null,
    loaded: false,
  })

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void (async () => {
      const next: WorkspaceStats = { researchCount: null, filingsCount: null, watchCount: null, latest: null }
      try {
        const res = await fetch('/api/research?limit=24', { cache: 'no-store' })
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { sessions?: { id: string; query: string; stockName: string | null; stockCode: string | null; status: PipelineStatus; createdAt: string }[] } | null
          const sessions = data?.sessions ?? []
          next.researchCount = sessions.length
          const first = sessions[0]
          if (first) {
            next.latest = {
              id: first.id,
              title: first.stockName ?? first.query,
              createdAt: first.createdAt,
              status: first.status,
              publicationStatus: null,
              gaps: 0,
            }
            // 最近一条研究的复核状态摘要：复用详情接口（失败不影响其余统计）
            try {
              const d = await fetch(`/api/research/${first.id}`, { cache: 'no-store' })
              if (d.ok && !cancelled) {
                const detail = (await d.json().catch(() => null)) as {
                  session?: { status: PipelineStatus }
                  decision?: { publicationStatus?: string | null; publicationGaps?: unknown[] } | null
                } | null
                if (detail) {
                  next.latest = {
                    ...next.latest,
                    status: detail.session?.status ?? first.status,
                    publicationStatus: detail.decision?.publicationStatus ?? null,
                    gaps: Array.isArray(detail.decision?.publicationGaps) ? detail.decision.publicationGaps.length : 0,
                  }
                }
              }
            } catch {
              /* 摘要缺省为状态列表值 */
            }
          }
        }
      } catch {
        /* 研究计数保持 null（显示暂不可用） */
      }
      try {
        const res = await fetch('/api/filings?action=list', { cache: 'no-store' })
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { items?: unknown[] } | null
          next.filingsCount = Array.isArray(data?.items) ? data.items.length : null
        }
      } catch {
        /* 优雅省略 */
      }
      try {
        const res = await fetch('/api/watchlist', { cache: 'no-store' })
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { items?: unknown[] } | null
          next.watchCount = Array.isArray(data?.items) ? data.items.length : null
        }
      } catch {
        /* 优雅省略 */
      }
      if (!cancelled) setStats({ ...next, loaded: true })
    })()
    return () => {
      cancelled = true
    }
  }, [enabled])

  return stats
}

function WorkspaceSections({ onOpenSession }: { onOpenSession: OpenSessionFn }) {
  const { t } = useI18n()
  const stats = useWorkspaceStats(true)

  return (
    <>
      <section aria-label={t('rail.ws.progress')} className="flex flex-col gap-1">
        <SectionHead title={t('rail.ws.progress')} />
        {!stats.loaded ? (
          <div className="flex flex-col gap-2 py-2" role="status" aria-label={t('rail.ws.loading')}>
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : stats.researchCount == null ? (
          <p className="py-2 text-xs leading-5 text-muted-foreground">{t('rail.ws.unavailable')}</p>
        ) : (
          <>
            <StatRow label={t('rail.ws.recentTasks')} value={t('rail.ws.taskCount', { count: stats.researchCount })} />
            {stats.filingsCount != null && <StatRow label={t('rail.ws.filings')} value={t('rail.ws.companyCount', { count: stats.filingsCount })} />}
            {stats.watchCount != null && <StatRow label={t('rail.ws.watchlist')} value={t('rail.ws.stockCount', { count: stats.watchCount })} />}
          </>
        )}
      </section>

      {stats.latest && (
        <section aria-label={t('rail.ws.evidenceReview')} className="flex flex-col gap-1">
          <SectionHead title={t('rail.ws.evidenceReview')} />
          <button
            type="button"
            onClick={() =>
              onOpenSession(stats.latest!.id, [
                { id: stats.latest!.id, stockName: null, stockCode: null },
              ], null)
            }
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <span className="flex min-w-0 items-start gap-2">
              <span aria-hidden className={cn('led mt-1.5 shrink-0', ledTone(stats.latest.status))} />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-foreground">{stats.latest.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-4">
                  {/* 四轴分离：任务轴与发布轴并列渲染，不用完成绿勾暗示结论已验证 */}
                  <TaskStatusBadge status={stats.latest.status} withLed={false} />
                  {stats.latest.publicationStatus === 'PUBLISHED' && <PublishStatusBadge state="PUBLISHED" />}
                  {stats.latest.publicationStatus === 'REVIEW_REQUIRED' && <PublishStatusBadge state="REVIEW_REQUIRED" />}
                  {stats.latest.publicationStatus === 'REVIEW_REQUIRED' && stats.latest.gaps > 0 && (
                    <span className="text-pending">{t('rail.ws.gapCount', { count: stats.latest.gaps })}</span>
                  )}
                  <span className="text-muted-foreground">{t('rail.ws.citationNote')}</span>
                </span>
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground/50" aria-hidden />
          </button>
        </section>
      )}

      <section aria-label={t('rail.ws.output')} className="flex flex-col gap-1">
        <SectionHead title={t('rail.ws.output')} />
        <Link
          href="/filings"
          className="group flex min-h-11 items-center justify-between gap-2 rounded-md px-1 py-1.5 outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <span className="flex min-w-0 items-center gap-2">
            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-foreground">{t('rail.ws.filingsCompare')}</span>
              <span className="block text-xs leading-4 text-muted-foreground">{t('rail.ws.filingsCompareDesc')}</span>
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100" aria-hidden />
        </Link>
        {stats.latest && (
          <button
            type="button"
            onClick={() =>
              onOpenSession(stats.latest!.id, [
                { id: stats.latest!.id, stockName: null, stockCode: null },
              ], null)
            }
            className="group flex min-h-11 items-center justify-between gap-2 rounded-md px-1 py-1.5 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <span className="flex min-w-0 items-center gap-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-foreground">{t('rail.ws.researchReport')}</span>
                <span className="num block truncate text-xs leading-4 text-muted-foreground">
                  {stats.latest.title} · {relTime(stats.latest.createdAt)}
                </span>
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100" aria-hidden />
          </button>
        )}
      </section>
    </>
  )
}

// ---------- 研究视图模式：三页签 ----------

/** 证据复核轴派生（发布门禁是复核结果的体现；任务失败时该轴不适用） */
function reviewStateOf(hint: SessionHint): ReviewState {
  if (hint.status === 'failed') return 'na'
  if (hint.publicationStatus === 'PUBLISHED') return 'passed'
  if (hint.publicationStatus === 'REVIEW_REQUIRED') return 'pending'
  return 'unchecked'
}

function ModelOutputSection({ hint, detail }: { hint: SessionHint; detail: RailDetail | null }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  // 评级数据优先取详情补拉（含仓位区间），缺省回退 sessionHint 的 stance（同一来源：decision.rating）
  const rating = detail?.rating ?? hint.stance ?? null
  const rKey = ratingKey(rating)
  if (!rKey) return null
  const tone = ratingTone(rating)
  const finalScore = detail?.finalScore ?? hint.finalScore ?? null
  const confidence = detail?.confidence ?? hint.confidence ?? null
  const posMin = detail?.positionMin ?? null
  const posMax = detail?.positionMax ?? null
  const ratingText = t(rKey)

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          aria-expanded={open}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          {/* 模型输出以默认收起的灰底 chip 呈现：评级不作主视觉、不带方向色 */}
          <ModelOutputChip label={ratingText} className="max-w-[10.5rem]" />
          <ChevronDown aria-hidden className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-0.5 pb-1 pt-1">
          <StatRow
            label={t('rail.model.rating')}
            value={
              <span className={cn('font-semibold', tone.text)}>
                {ratingText}
                {tone.text !== 'text-hold' && (
                  <span aria-hidden className="ms-0.5">{tone.text === 'text-bull' ? '▲' : '▼'}</span>
                )}
              </span>
            }
          />
          {finalScore != null && <StatRow label={t('rail.model.score')} value={finalScore} />}
          {confidence != null && <StatRow label={t('rail.model.confidence')} value={`${confidence}%`} />}
          {posMin != null && posMax != null && (
            <StatRow label={t('rail.model.position')} value={t('rail.model.positionRange', { min: posMin, max: posMax })} />
          )}
          <p className="pt-1 text-xs leading-4 text-subtle">{t('common.modelOutputNote')}</p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function SeatCard({ detail, detailState, onRetry }: { detail: RailDetail | null; detailState: RailDetailResult['state']; onRetry: () => void }) {
  const { t } = useI18n()
  const stats = useMemo(() => seatStatsOf(detail), [detail])
  return (
    <div className="panel rounded-lg p-3">
      <p className="micro-label mb-1.5">{t('seat.title')}</p>
      {detailState === 'loading' || detailState === 'idle' ? (
        <LoadingState label={t('common.loading')} className="px-0 py-3" />
      ) : detailState === 'error' ? (
        <ErrorState onRetry={onRetry} className="px-0 py-3" hint={t('state.loadFailed')} />
      ) : stats ? (
        <>
          <StatRow label={t('seat.roles')} value={stats.roles} />
          <StatRow label={t('seat.votingSeats')} value={stats.seats} />
          <StatRow label={t('seat.votesCast')} value={stats.cast} />
          <StatRow label={t('seat.abstained')} value={stats.abstain} />
          {stats.absent > 0 && <StatRow label={t('seat.absent')} value={stats.absent} />}
          <StatRow label={t('seat.weightNominal')} value={pctText(stats.nominal)} />
          <StatRow label={t('seat.weightEffective')} value={pctText(stats.effective)} />
          <p className="pt-1.5 text-[11px] leading-4 text-subtle">{t('seat.note')}</p>
        </>
      ) : (
        <p className="py-2 text-xs leading-5 text-muted-foreground">{t('seat.pending')}</p>
      )}
    </div>
  )
}

function ResearchTabbedPanel({ sessionHint: hint, hintState }: { sessionHint: SessionHint | null; hintState: 'loading' | 'ready' | 'unavailable' }) {
  const { t } = useI18n()
  const searchParams = useSearchParams()
  const sid = searchParams?.get('s') ?? null
  // 详情补拉：sid 变化或任务轴状态变化时重取（投票/发布/跳过阶段为后写数据）
  const { data: detail, state: detailState, retry } = useRailDetail(sid, hint?.status ?? null)

  if (hintState === 'loading') {
    return (
      <section aria-label={t('rail.research.loading')} role="status" className="flex flex-col gap-1">
        <SectionHead title={t('tabs.currentResearch')} />
        <div className="flex flex-col gap-2 py-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </section>
    )
  }
  if (hintState === 'unavailable' || !hint) {
    return (
      <section aria-label={t('tabs.currentResearch')} className="flex flex-col gap-1">
        <SectionHead title={t('tabs.currentResearch')} />
        <p className="py-2 text-xs leading-5 text-muted-foreground">{t('rail.research.unavailable')}</p>
      </section>
    )
  }

  const target = hint.stockName
    ? `${hint.stockName}${hint.stockCode ? ` · ${hint.stockCode}` : ''}`
    : (hint.query ?? '—')

  // 流程口径（与 stepper.doneOf() 一致）：skipped 不计入分子与分母
  const skipped = detail?.skipped ?? []
  const executable = PIPELINE_STEPS.filter((s) => !skipped.includes(s.key))
  const currentIdx = PIPELINE_STEPS.findIndex((s) => s.key === hint.status)
  const doneCount = hint.status === 'completed' ? executable.length : Math.max(0, Math.min(currentIdx, executable.length))
  const skippedCount = skipped.length
  const completed = hint.status === 'completed'
  const failed = hint.status === 'failed'
  const running = !completed && !failed

  // 流程行主值：结束 → status.pipelineDone；执行中 → 阶段进度百分比；排队 → status.queued
  const flowValue = completed
    ? t('status.pipelineDone')
    : failed
      ? t('status.failed')
      : hint.status === 'queued'
        ? t('status.queued')
        : `${Math.round(Math.min(100, Math.max(0, hint.progress)))}%`

  const reviewState = reviewStateOf(hint)
  const gaps = hint.publicationGaps ?? 0
  const publishState = hint.publicationStatus === 'PUBLISHED' ? 'PUBLISHED' : hint.publicationStatus === 'REVIEW_REQUIRED' ? 'REVIEW_REQUIRED' : null
  // 模型观点轴：仅当评级存在（详情补拉或 hint.stance 同源）才渲染，避免空区块
  const hasModelOutput = ratingKey(detail?.rating ?? hint.stance ?? null) != null

  return (
    <Tabs defaultValue="tasks" className="gap-4">
      {/* 页签式单一活动面板：证据 / 任务 / 材料 */}
      <TabsList className="grid h-11 w-full grid-cols-3">
        <TabsTrigger value="evidence" className="text-xs">{t('tabs.evidence')}</TabsTrigger>
        <TabsTrigger value="tasks" className="text-xs">{t('tabs.tasks')}</TabsTrigger>
        <TabsTrigger value="materials" className="text-xs">{t('tabs.materials')}</TabsTrigger>
      </TabsList>

      {/* ---------- 任务页签：任务执行轴 + 发布轴 + 席位与表决 ---------- */}
      <TabsContent value="tasks" className="flex flex-col gap-4">
        <section aria-label={t('tabs.currentResearch')} className="flex flex-col gap-1">
          <SectionHead title={t('tabs.currentResearch')} />
          <StatRow label={t('ctx.object')} value={<span className="max-w-[9rem] truncate">{target}</span>} />
          <StatRow label={t('rail.axis.task')} value={<TaskStatusBadge status={hint.status} withLed={false} />} />
          <StatRow label={t('inspector.flow')} value={flowValue} />
          {skippedCount > 0 && (
            <p className="num pb-1 text-xs leading-4 text-muted-foreground">
              {t('status.executedSkipped', { executed: doneCount, skipped: skippedCount })}
            </p>
          )}
          {publishState && (
            <StatRow label={t('rail.axis.publish')} value={<PublishStatusBadge state={publishState} />} />
          )}
          {running && hint.currentStepLabel && (
            <p className="pb-1 text-xs leading-4 text-muted-foreground">{hint.currentStepLabel}</p>
          )}
        </section>

        {/* 模型观点轴：评级/仓位默认收起（REVIEW_REQUIRED 时同样不作主视觉） */}
        {hasModelOutput && (
          <section aria-label={t('rail.axis.model')} className="flex flex-col gap-1">
            <SectionHead title={t('rail.axis.model')} />
            <ModelOutputSection hint={hint} detail={detail} />
          </section>
        )}

        {/* 席位与表决卡（§6.3） */}
        <SeatCard detail={detail} detailState={detailState} onRetry={retry} />
      </TabsContent>

      {/* ---------- 证据页签：证据复核轴 ---------- */}
      <TabsContent value="evidence" className="flex flex-col gap-4">
        <section aria-label={t('rail.axis.review')} className="flex flex-col gap-1">
          <SectionHead title={t('rail.axis.review')} />
          <StatRow label={t('rail.axis.review')} value={<ReviewStatusBadge state={reviewState} withLed={false} />} />
          <StatRow
            label={t('inspector.evidenceCount')}
            value={hint.evidenceCount != null ? t('rail.ws.taskCount', { count: hint.evidenceCount }) : t('state.unavailable')}
          />
          <StatRow
            label={t('inspector.gaps')}
            value={
              hint.publicationStatus === 'REVIEW_REQUIRED' && gaps > 0
                ? <span className="text-pending">{t('rail.ws.gapCount', { count: gaps })}</span>
                : '—'
            }
          />
          {/* 流程完成 ≠ 证据通过：completed 与 review 轴分开渲染 */}
          <p className="pt-1 text-xs leading-4 text-subtle">{t('rail.reviewNote')}</p>
          <p className="text-xs leading-4 text-muted-foreground">{t('rail.ws.citationNote')}</p>
        </section>
      </TabsContent>

      {/* ---------- 材料页签：材料板说明与入口 ---------- */}
      <TabsContent value="materials" className="flex flex-col gap-4">
        <section aria-label={t('material.board')} className="flex flex-col gap-1">
          <SectionHead title={t('material.board')} />
          <p className="pb-1 text-xs leading-5 text-subtle">{t('material.boardNote')}</p>
          <StatRow
            label={t('inspector.evidenceCount')}
            value={hint.evidenceCount != null ? t('rail.ws.taskCount', { count: hint.evidenceCount }) : t('state.unavailable')}
          />
          <Link
            href="/filings"
            className="group flex min-h-11 items-center justify-between gap-2 rounded-md px-1 py-1.5 outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <span className="flex min-w-0 items-center gap-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-foreground">{t('nav.tools.filings')}</span>
                <span className="block text-xs leading-4 text-muted-foreground">{t('rail.materials.filingsHint')}</span>
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100" aria-hidden />
          </Link>
        </section>

        <section aria-label={t('rail.materials.reportCopy')} className="flex flex-col gap-1">
          <SectionHead title={t('common.viewReport')} />
          <p className="py-1.5 text-[13px] text-tsec">
            {t('rail.materials.reportCopy')}
            <span className="mt-1 block text-xs leading-4 text-muted-foreground">{t('rail.materials.reportHint')}</span>
          </p>
        </section>
      </TabsContent>
    </Tabs>
  )
}

// ---------- 主组件 ----------

export function RightRail({ view, sessionHint, hintState, onOpenSession }: RightRailProps) {
  const { t } = useI18n()
  return (
    <aside
      className="hidden w-[285px] shrink-0 border-s border-border min-[1100px]:block"
      aria-label={t('rail.statusPanel')}
    >
      <div className="nice-scroll sticky top-14 flex max-h-[calc(100vh-56px)] flex-col gap-6 self-start overflow-y-auto px-4 py-5">
        {view === 'research' ? (
          <ResearchTabbedPanel sessionHint={sessionHint} hintState={hintState} />
        ) : (
          <WorkspaceSections onOpenSession={onOpenSession} />
        )}

        {/* 研究纪律（常驻） */}
        <div className="rounded-lg border border-border bg-muted/30 p-3">
          <p className="micro-label mb-1.5">{t('rail.discipline')}</p>
          <p className="text-xs leading-5 text-muted-foreground">{t('rail.disciplineBody')}</p>
        </div>
      </div>
    </aside>
  )
}
