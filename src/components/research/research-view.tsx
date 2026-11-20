'use client'

// 研究视图 — 终端组合：
// 上下文条 ContextBar（研究对象/任务类型/报告期/研究时点，可展开数据范围/快照 ID/任务 ID）
//   → 行情指挥条 QuoteStrip → 流水线 Stepper（常驻：任何状态都不隐藏 8 阶段时间线）→ 待复核琥珀横幅 → 五 Tab
// - Stepper 携带各阶段实测耗时徽章（stageDurationsMs；旧记录无数据则不显示，绝不虚构）
// - gate 拦截（评级未发布）→ 琥珀「待复核」状态条，与 Stepper 同时常驻
// - 滚动越过 Stepper 后显示常驻迷你进度条（8 段时间线 + 百分比）
// - 完成态信息架构压缩（P2-01/P2-03）：QuoteStrip 单行摘要条 + 流水线单行完成条（PipelineDoneBar）+ Tabs 旁语义色图例
// - STATUS-01 口径修正：完成态不再显示 8/8 满格——主文案 status.pipelineDone（流程节点已结束）
//   + executedSkipped 计数（已执行 X · 跳过 Y，doneOf() 剔除 skipped）；待复核记录的评级降级为「模型输出」可展开区
// 轮询/自动切 Tab/对比切换/重新研究等行为保持不变；文案全部 i18n（research-frame 领域键）

import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { BookOpenText, ChevronDown, CheckCircle2, RefreshCw, ShieldAlert, SplitSquareHorizontal, XCircle } from 'lucide-react'
import { PIPELINE_STEPS, type DecisionDTO, type PipelineStatus, type SessionDTO } from '@/lib/types'
import { getModelSpec } from '@/lib/ai/model-catalog'
import type { ResearchAudit } from '@/lib/research-evidence/engine'
import { useResearchDetail } from '@/hooks/use-research-detail'
import type { GroupSessionLite } from '@/lib/client-utils'
import { ratingTone } from '@/lib/client-utils'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'
import { cn } from '@/lib/utils'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ModelOutputChip } from '@/components/ui/status-badge'
import { AgentTab } from '@/components/research/agent-tab'
import { ComparisonBanner } from '@/components/research/comparison-banner'
import { DebateTab } from '@/components/research/debate-tab'
import { DecisionTab } from '@/components/research/decision-tab'
import { ResearchDecision } from '@/components/research/research-decision'
import { OverviewTab } from '@/components/research/overview-tab'
import { QuoteStrip } from '@/components/research/quote-strip'
import { ReportTab } from '@/components/research/report-tab'
import { Stepper, STEP_LABEL_KEY, doneOf } from '@/components/research/stepper'
import { fmtDateTime, fmtElapsed, TerminalWait } from '@/components/research/bits'
import { EvidencePanel } from '@/components/research/evidence-panel'
import { FinancialComparisonPanel } from '@/components/research/financial-comparison-panel'
import { GateReviewBanner } from '@/components/research/gate-review-banner'

type TabKey = 'overview' | 'agents' | 'debate' | 'decision' | 'report'

const TAB_DEFS: { key: TabKey; no: string; labelKey: AllKey }[] = [
  { key: 'overview', no: '01', labelKey: 'ws.tabOverview' },
  { key: 'agents', no: '02', labelKey: 'ws.tabAgents' },
  { key: 'debate', no: '03', labelKey: 'ws.tabDebate' },
  { key: 'decision', no: '04', labelKey: 'ws.tabDecision' },
  { key: 'report', no: '05', labelKey: 'ws.tabReport' },
]

function ResearchLoadingSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-20 w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-48 w-full rounded-xl" />
        ))}
      </div>
    </div>
  )
}

/** 顶部上下文条（STATUS-01 §5.2）：研究对象 / 任务类型 / 报告期 / 研究时点常驻；
 *  可展开数据范围 / 快照 ID / 任务 ID。后端不提供的字段显示「未提供」，绝不猜测（§7.3） */
function ContextBar({ session, decision, audit }: { session: SessionDTO; decision: DecisionDTO | null; audit?: ResearchAudit }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const asOfRaw = audit?.capturedAt ?? decision?.asOf ?? null
  const snapshotId = decision?.snapshotId ?? audit?.runId ?? null
  const taskType = session.meta?.intent === 'comparison' ? t('ws.intentComparison') : t('ws.intentSingle')
  // 数据范围：登记资料与模型引用的实际条数（audit 存在时）；否则取计划数据说明，不虚构覆盖范围
  const dataScope = audit
    ? t('ws.dataScopeRecords', { records: audit.records.length, claims: audit.claims.length })
    : (session.meta?.dataNote ?? t('ws.dataScopePending'))
  return (
    <section className="panel-flat px-4 py-2.5" aria-label={t('ws.contextAria')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="micro-label shrink-0">{t('ctx.object')}</span>
          <span className="flex min-w-0 items-baseline gap-1 text-xs font-semibold text-foreground">
            <span className="truncate">{session.stockName ?? session.stockCode ?? t('ws.notProvided')}</span>
            {session.stockName && session.stockCode && <span className="num shrink-0 text-muted-foreground"><bdi>{session.stockCode}</bdi></span>}
          </span>
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="micro-label shrink-0">{t('ctx.taskType')}</span>
          <span className="text-xs text-foreground/85">{taskType}</span>
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="micro-label shrink-0">{t('ctx.period')}</span>
          <span className="text-xs text-muted-foreground">{t('ws.notProvided')}</span>
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="micro-label shrink-0">{t('ctx.asOf')}</span>
          <span className="num text-xs text-foreground/85">{asOfRaw ? fmtDateTime(asOfRaw) : t('ws.notProvided')}</span>
        </span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? t('common.collapse') : t('common.expand')}
          className="ms-auto flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      </div>
      {open && (
        <div className="mt-2 grid gap-x-6 gap-y-1.5 border-t border-border/60 pt-2 text-xs sm:grid-cols-3">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="micro-label shrink-0">{t('ctx.dataScope')}</span>
            <span className="min-w-0 text-muted-foreground">{dataScope}</span>
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="micro-label shrink-0">{t('ctx.model')}</span>
            <span className="min-w-0 truncate text-muted-foreground">{getModelSpec(session.meta?.params?.modelId).label}</span>
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="micro-label shrink-0">{t('ctx.snapshot')}</span>
            <span className="num min-w-0 break-all text-muted-foreground">{snapshotId ?? t('ws.notProvided')}</span>
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="micro-label shrink-0">{t('ctx.taskId')}</span>
            <span className="num min-w-0 break-all text-muted-foreground">{session.id}</span>
          </div>
        </div>
      )}
    </section>
  )
}

/** 迷你进度条：8 段时间线 + 百分比（渲染于吸顶容器内部，随子头部行自然堆叠，无魔法 top 值） */
function StickyPipelineStrip({ session }: { session: SessionDTO }) {
  const { t } = useI18n()
  const failed = session.status === 'failed'
  const completed = session.status === 'completed'
  const currentIdx = PIPELINE_STEPS.findIndex((s) => s.key === session.status)
  const pct = Math.min(100, Math.max(0, completed ? 100 : failed ? session.progress : Math.max(session.progress, 0)))
  return (
    <div className="flex h-10 items-center gap-3 border-t border-border/60 bg-background/90" aria-label={t('ws.miniProgressAria')}>
      <span className={cn('led shrink-0', failed ? 'text-danger' : 'text-primary')} aria-hidden />
      <span className="micro-label shrink-0 text-xs">Pipeline</span>
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        {session.currentStepLabel ?? (completed ? t('status.completed') : failed ? t('status.failed') : t('status.inProgress'))}
      </span>
      <div className="flex w-28 shrink-0 items-center gap-1 sm:w-48" aria-hidden>
        {PIPELINE_STEPS.map((step, i) => {
          const skipped = session.meta?.audit?.skippedStages?.includes(step.key) ?? false
          const done = !skipped && (completed || (i < currentIdx && !failed))
          const isCurrent = failed ? i === currentIdx : isRunningStatus(session.status) && i === currentIdx
          const stepLabel = t(STEP_LABEL_KEY[step.key])
          return (
            <span
              key={step.key}
              title={skipped ? t('step.titleSkipped', { label: stepLabel }) : stepLabel}
              className={cn(
                'h-1 flex-1 rounded-full transition-colors duration-500',
                skipped ? 'bg-muted/40' : done ? 'bg-primary/70' : isCurrent ? (failed ? 'bg-danger/70' : 'bg-primary/40') : 'bg-muted',
              )}
            />
          )
        })}
      </div>
      <span className={cn('num shrink-0 text-xs font-bold', failed ? 'text-danger' : completed ? 'text-primary' : 'text-foreground')}>
        {Math.round(pct)}%
      </span>
    </div>
  )
}

function isRunningStatus(status: PipelineStatus): boolean {
  return status !== 'completed' && status !== 'failed'
}

/** 完成态流水线单行摘要（P2-01）：替代完整 8 步 Stepper 压缩首屏；运行中仍显示完整 Stepper
 *  STATUS-01 口径：完成态主文案 status.pipelineDone + executedSkipped 计数（绝不显示 8/8 满格）；
 *  待复核记录（REVIEW_REQUIRED）的评级降级为可展开的「模型输出」 */
function PipelineDoneBar({ session, decision }: { session: SessionDTO; decision: DecisionDTO | null }) {
  const { t } = useI18n()
  const failed = session.status === 'failed'
  // 后端实测总用时（stageDurationsMs.total；旧记录无数据则不显示，绝不虚构）
  const totalMs = session.meta?.audit?.stageDurationsMs?.total
  // 完成态计数：doneOf 已剔除 skipped —— executed=实际执行数，skipped=跳过数
  const skippedStages = session.meta?.audit?.skippedStages ?? []
  const currentIdx = PIPELINE_STEPS.findIndex((s) => s.key === session.status)
  const executedCount = doneOf(PIPELINE_STEPS, skippedStages, currentIdx, !failed)
  return (
    <div
      className="panel-flat flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 text-xs"
      role="status"
      aria-label={failed ? t('ws.pipeFailedAria') : t('ws.pipeDoneAria')}
    >
      {failed ? (
        <XCircle className="size-3.5 shrink-0 text-danger" aria-hidden />
      ) : (
        <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden />
      )}
      <span className="micro-label">{failed ? t('ws.pipeFailed') : t('ws.pipeDone')}</span>
      {failed ? (
        <span className="num text-xs font-bold text-danger">
          {Math.round(Math.max(0, session.progress))}%
        </span>
      ) : (
        <>
          <span className="num text-xs font-bold text-success">{t('status.pipelineDone')}</span>
          <span className="num rounded border border-border/70 bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
            {t('status.executedSkipped', { executed: executedCount, skipped: skippedStages.length })}
          </span>
        </>
      )}
      {typeof totalMs === 'number' && totalMs > 0 && (
        <span className="num text-xs text-muted-foreground">{t('ws.totalElapsed', { time: fmtElapsed(totalMs) })}</span>
      )}
      {decision && (
        decision.publicationStatus === 'PUBLISHED' ? (
          <span
            className={cn(
              'num ms-auto inline-flex shrink-0 items-center gap-1.5 rounded border border-border/70 bg-muted/30 px-2 py-0.5 text-xs font-bold',
              ratingTone(decision.rating).text,
            )}
          >
            {decision.rating} · {decision.finalScore}
          </span>
        ) : (
          /* 待复核记录：评级默认降级为「模型输出」可展开区（§6.2），不作首屏主视觉 */
          <Collapsible className="ms-auto shrink-0">
            <CollapsibleTrigger asChild>
              <button type="button" className="flex min-h-11 items-center rounded-md" aria-label={t('common.modelOutput')}>
                <ModelOutputChip label={`${decision.rating} · ${decision.finalScore}`} />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <p className="mt-1.5 max-w-72 text-xs leading-5 text-muted-foreground">{t('common.modelOutputNote')}</p>
            </CollapsibleContent>
          </Collapsible>
        )
      )}
    </div>
  )
}

/** 语义色图例（P2-03）：极小一行，说明全站方向/风险/状态/待复核色点语义（方向色随用户涨跌偏好翻转） */
function SemanticLegend() {
  const { t } = useI18n()
  return (
    <div className="flex h-6 flex-wrap items-center gap-x-3.5 gap-y-1" aria-label={t('ws.legendAria')}>
      <span className="flex shrink-0 items-center gap-1">
        <span className="flex shrink-0 -space-x-1" aria-hidden>
          <span className="size-2 rounded-full bg-bull" />
          <span className="size-2 rounded-full bg-bear" />
        </span>
        <span className="text-xs leading-none text-muted-foreground">{t('ws.legendDir')}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className="size-2 rounded-full bg-risk" aria-hidden />
        <span className="text-xs leading-none text-muted-foreground">{t('ws.legendRisk')}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className="flex shrink-0 -space-x-1" aria-hidden>
          <span className="size-2 rounded-full bg-success" />
          <span className="size-2 rounded-full bg-danger" />
        </span>
        <span className="text-xs leading-none text-muted-foreground">{t('ws.legendStatus')}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className="size-2 rounded-full bg-pending" aria-hidden />
        <span className="text-xs leading-none text-muted-foreground">{t('status.reviewRequired')}</span>
      </span>
    </div>
  )
}

interface ResearchViewProps {
  sessionId: string
  groupSessions: GroupSessionLite[]
  groupId: string | null
  onBack: () => void
  onSelectSession: (id: string) => void
  onRerun: (query: string) => Promise<void> | void
}

export function ResearchView({
  sessionId,
  groupSessions,
  groupId,
  onSelectSession,
  onRerun,
}: ResearchViewProps) {
  const { t } = useI18n()
  const { detail, error, loading, retry,refetch } = useResearchDetail(sessionId)
  const [tab, setTab] = useState<TabKey>('overview')
  const prevStatusRef = useRef<string | null>(null)
  const [rerunning, setRerunning] = useState(false)
  // 用户手动切过 Tab 后，轮询状态推进不再强制切 Tab（尊重用户当前语境）
  const userTouchedTabRef = useRef(false)
  // 常驻迷你进度条：Stepper 完全滚过吸顶容器下缘后出现（IntersectionObserver 于 Stepper 锚点）
  const stepperAnchorRef = useRef<HTMLDivElement | null>(null)
  const [stripVisible, setStripVisible] = useState(false)
  // 吸顶容器（子头部行 + 迷你流水线条）实测高度：滚动阈值用它替代魔法数 128/129
  const stickyRef = useRef<HTMLDivElement | null>(null)

  // 切换 session 时重置状态记忆
  useEffect(() => {
    prevStatusRef.current = null
    userTouchedTabRef.current = false
    setTab('overview')
  }, [sessionId])

  // 迷你进度条可见性：锚点（Stepper 包裹层）滚过吸顶容器实测下缘 → 显示
  // 阈值 = 吸顶容器 offsetHeight（子头部行 + 迷你条自然堆叠，无魔法数）；依赖含 hasSession：锚点挂载后建立 observer
  const hasSession = !!detail?.session
  useEffect(() => {
    setStripVisible(false)
    const el = stepperAnchorRef.current
    if (!el || !hasSession || typeof IntersectionObserver === 'undefined') return
    const stickyH = stickyRef.current?.offsetHeight ?? 104
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        // 回调内实时读取吸顶容器高度（迷你条出现后容器自然变高）
        const h = stickyRef.current?.offsetHeight ?? stickyH
        setStripVisible(!entry.isIntersecting && entry.boundingClientRect.top < h)
      },
      { rootMargin: `-${Math.round(stickyH) + 1}px 0px 0px 0px`, threshold: 0 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [sessionId, hasSession])

  // 初次加载决定默认 Tab；状态变为 completed 时切换到最终决策
  useEffect(() => {
    if (!detail) return
    const st = detail.session.status

    const completedTab=detail.decision || detail.session.meta?.audit?.researchConclusion
      ? 'decision' : detail.session.meta?.audit?.decisionGate?.canPublishDecision===false ? 'report' : 'decision'
    const prev = prevStatusRef.current
    prevStatusRef.current = st
    if (prev === null) {
      setTab(st === 'completed' ? completedTab : 'overview')
      return
    }
    if (st === 'completed' && prev !== 'completed' && !userTouchedTabRef.current) setTab(completedTab)
  }, [detail])

  const session = detail?.session ?? null
  const metaQuote = detail?.session.meta?.quote ?? null
  const isRunning = session ? isRunningStatus(session.status) : true
  // 终态（完成/失败）：行情条切换紧凑摘要 + Stepper 切换单行完成条（运行中保持完整模式）
  const sessionEnded = !!session && (session.status === 'completed' || session.status === 'failed')
  const showComparison = !!groupId && groupSessions.length > 1
  // 各阶段实测耗时：stageDurationsMs + CIO Agent 行耗时兜底（旧记录 decision 无专门键）
  const pipelineDurations = session
    ? {
        ...(session.meta?.audit?.stageDurationsMs ?? {}),
        ...(detail?.agents?.some((a) => a.agentKey === 'cio' && (a.durationMs ?? 0) > 0)
          ? { decision: detail.agents.find((a) => a.agentKey === 'cio')!.durationMs! }
          : {}),
      }
    : undefined

  const handleRerun = async () => {
    if (!session?.query) return
    setRerunning(true)
    try {
      await onRerun(session.query)
    } finally {
      setRerunning(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6">
      {/* 吸顶容器：子头部行（面包屑 + 对比切换 + 重新研究）+ 迷你流水线条自然堆叠（top-14 对齐全局 Header，无露缝） */}
      <div ref={stickyRef} className="sticky top-14 z-30 -mx-4 border-b border-border/60 bg-background/85 px-4 backdrop-blur-md sm:-mx-6 sm:px-6">
        <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2">
          {/* 面包屑（纯文本；返回入口保留在全局 Header） */}
          <span className="micro-label hidden items-center gap-2 sm:flex">
            <span className="size-1.5 rounded-full bg-muted-foreground/60" aria-hidden />
            {t('ws.breadcrumb')}
          </span>

          <div className="ms-auto flex items-center gap-2">
            {/* 重新研究 */}
            {session?.query && !isRunning && (
              <Button
                variant="outline"
                size="sm"
                className="min-h-8 gap-1.5 border-border/70 bg-transparent px-2.5 text-xs"
                onClick={() => void handleRerun()}
                disabled={rerunning}
                aria-label={t('ws.rerun')}
              >
                <RefreshCw className={cn('size-3.5', rerunning && 'animate-spin')} aria-hidden />
                {t('ws.rerun')}
              </Button>
            )}

            {/* 对比模式切换：普通按钮组（非 Tab 语义） */}
            {showComparison && (
              <div
                className="nice-scroll flex items-center gap-1 overflow-x-auto rounded-lg border border-border/70 p-1"
                role="group"
                aria-label={t('ws.compareModeAria')}
              >
                <span className="micro-label me-1 hidden shrink-0 px-1 md:inline">{t('ws.compareMode')}</span>
                {groupSessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={s.id === sessionId}
                    onClick={() => {
                      if (s.id !== sessionId) {
                        onSelectSession(s.id)
                        window.scrollTo({ top: 0, behavior: 'smooth' })
                      }
                    }}
                    className={cn(
                      'min-h-7 shrink-0 rounded-md px-2.5 text-xs font-medium transition-colors',
                      s.id === sessionId
                        ? 'bg-primary/15 text-primary ring-1 ring-primary/40'
                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    )}
                  >
                    {s.stockName ?? t('cmp.colTarget')}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 迷你进度条：8 阶段时间线（滚动越过主 Stepper 后出现，吸顶容器内自然堆叠） */}
        {session && stripVisible && <StickyPipelineStrip session={session} />}
      </div>

      <div className="space-y-4 pt-4">
        {/* 顶部上下文条（STATUS-01 §5.2）：对象/任务类型/报告期/研究时点 + 可展开明细 */}
        {session && (
          <ContextBar
            session={session}
            decision={detail?.decision ?? null}
            audit={session.meta?.audit}
          />
        )}

        {/* 热词解析横幅：易中天/茅指数等组合昵称 → 确定性解析结果（全链路可解释） */}
        {session?.meta?.hotTerm && (
          <div
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2.5"
            role="note"
            aria-label={t('ws.hotTermAria')}
          >
            <SplitSquareHorizontal className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="rounded-sm border border-border/70 bg-muted/50 px-1.5 py-0.5 text-xs font-bold text-foreground">
              {session.meta.hotTerm.term}
            </span>
            <span className="text-xs text-muted-foreground" aria-hidden>=</span>
            <span className="flex flex-wrap items-center gap-1.5">
              {session.meta.hotTerm.members.map((m) => (
                <span
                  key={m.code}
                  className="num rounded-sm border border-border/80 bg-muted/30 px-1.5 py-0.5 text-xs font-medium text-foreground/85"
                >
                  {m.name}
                  <span className="ms-1 text-xs text-muted-foreground">{m.code}</span>
                </span>
              ))}
            </span>
            <span className="min-w-0 flex-1 basis-full text-xs leading-4 text-muted-foreground sm:basis-auto lg:basis-full">
              {session.meta.hotTerm.note}
            </span>
          </div>
        )}

        {/* 黑话注释横幅：股票黑话大词典命中（Agent 分析时已自动对照理解） */}
        {session?.meta?.slangTerms && session.meta.slangTerms.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2.5"
            role="note"
            aria-label={t('ws.slangAria')}
          >
            <BookOpenText className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span className="text-xs font-semibold text-foreground/85">{t('ws.slangTitle')}</span>
            {session.meta.slangTerms.map((s) => (
              <span
                key={s.term}
                title={s.meaning}
                className="group/slang inline-flex max-w-full items-baseline gap-1.5 rounded-sm border border-border/70 bg-background/60 px-1.5 py-0.5 text-xs"
              >
                <span className="font-semibold text-primary">{s.term}</span>
                <span className="hidden max-w-[22rem] truncate text-muted-foreground group-hover/slang:inline-flex sm:inline-flex sm:max-w-[16rem]">
                  {s.meaning}
                </span>
              </span>
            ))}
            <span className="min-w-0 flex-1 basis-full text-xs leading-4 text-muted-foreground lg:basis-auto">
              {t('ws.slangNote')}
            </span>
          </div>
        )}

        {/* 行情指挥条 */}
        {session?.meta?.audit?.modelEvaluation==='not_run' ? (
          <p className="panel p-3 text-sm">{t('ws.registerOnlyNote')}</p>
        ) : session ? (
          <motion.div key={session.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            <QuoteStrip
              stockName={session.stockName}
              stockCode={session.stockCode}
              market={session.market}
              snapshot={metaQuote}
              compact={sessionEnded ? true : undefined}
              score={sessionEnded ? detail?.decision?.finalScore ?? null : undefined}
              conclusionStatus={sessionEnded ? detail?.decision?.publicationStatus ?? null : undefined}
            />
          </motion.div>
        ) : (
          <Skeleton className="h-28 w-full rounded-xl" />
        )}

        <EvidencePanel audit={session?.meta?.audit} historical={session?.status==='completed' && !session.meta?.audit} />
        {session?.meta?.audit?.financialComparison && <FinancialComparisonPanel comparison={session.meta.audit.financialComparison} />}

        {/* 流水线 Stepper（常驻：任何状态都展示 8 阶段时间线与耗时徽章） */}
        {session ? (
          <>
            {/* 实时同步中断：轮询达最大重试停止后不再静默假进度（Stepper 上方可见化） */}
            {!loading && error && (
              <Alert variant="destructive" className="border-danger/40">
                <ShieldAlert className="size-4" aria-hidden />
                <AlertTitle>{t('ws.syncLostTitle')}</AlertTitle>
                <AlertDescription className="flex flex-wrap items-center gap-2">
                  <span>{error}</span>
                  <Button size="sm" variant="outline" className="min-h-9 gap-1.5" onClick={retry}>
                    <RefreshCw className="size-3.5" aria-hidden />
                    {t('ws.reconnect')}
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            <motion.div key={`stepper-${session.id}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.05 }}>
              <div ref={stepperAnchorRef}>
                {sessionEnded ? (
                  /* 完成态单行摘要条（P2-01）：压缩首屏信息架构；口径 = pipelineDone + executedSkipped */
                  <PipelineDoneBar session={session} decision={detail?.decision ?? null} />
                ) : (
                  <Stepper
                    status={session.status}
                    progress={session.progress}
                    currentStepLabel={session.currentStepLabel}
                    skippedStages={session.meta?.audit?.skippedStages}
                    stageDurations={pipelineDurations}
                  />
                )}
              </div>
            </motion.div>
            {/* 决策门未放行：hold「待复核」状态条（与 Stepper 同时常驻，替代旧灰色 panel） */}
            {session.meta?.audit?.decisionGate && !session.meta.audit.decisionGate.canPublishDecision && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.1 }}>
                <GateReviewBanner
                  gate={session.meta.audit.decisionGate}
                  currentStepLabel={session.currentStepLabel}
                  conclusionStatus={session.meta.audit.researchConclusion?.status ?? null}
                  skippedDebate={session.meta.audit.skippedStages?.includes('debating') ?? false}
                  onOpenReport={() => setTab('report')}
                />
              </motion.div>
            )}
          </>
        ) : (
          !loading && <Skeleton className="h-20 w-full rounded-xl" />
        )}

        {/* 失败态 */}
        {session?.status === 'failed' && (
          <Alert variant="destructive" className="border-danger/40">
            <ShieldAlert className="size-4" aria-hidden />
            <AlertTitle>{t('ws.failedTitle')}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              <span>{session.error ?? t('ws.unknownError')}</span>
              <Button
                size="sm"
                variant="outline"
                className="min-h-9 gap-1.5"
                onClick={() => void handleRerun()}
                disabled={rerunning}
              >
                <RefreshCw className={cn('size-3.5', rerunning && 'animate-spin')} aria-hidden />
                {t('ws.rerunLaunch')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* 加载错误 */}
        {!session && !loading && error && (
          <Alert variant="destructive" className="border-danger/40">
            <ShieldAlert className="size-4" aria-hidden />
            <AlertTitle>{t('state.errorTitle')}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-2">
              <span>{error}</span>
              <Button size="sm" variant="outline" className="min-h-9" onClick={retry}>
                {t('common.retry')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* 加载中 */}
        {!session && loading && <ResearchLoadingSkeleton />}

        {/* 对比裁决横幅 */}
        {showComparison && groupId && <ComparisonBanner groupId={groupId} />}

        {/* Tabs */}
        {session && (
          <Tabs value={tab} onValueChange={(v) => { userTouchedTabRef.current = true; setTab(v as TabKey) }}>
            {/* Tab 行 + 语义色图例（P2-03）：恒为上下两行 —— 侧栏+右栏占位后同行放不下 5 个 Tab + 图例（1440px 实测「05 研究报告」被裁切）；图例极小一行不占地 */}
            <div className="flex flex-col gap-1.5">
              <div className="nice-scroll -mx-4 min-w-0 flex-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <TabsList className="h-11 w-full min-w-max justify-start gap-1 rounded-none border-b border-border bg-transparent p-0 sm:w-auto">
                  {TAB_DEFS.map((tab) => (
                    <TabsTrigger
                      key={tab.key}
                      value={tab.key}
                      className={cn(
                        'gap-2 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3.5 py-2 text-muted-foreground',
                        'data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none',
                        'dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-foreground',
                        'hover:text-foreground',
                      )}
                    >
                      <span className={cn('num text-xs font-bold', 'text-muted-foreground/70')}>{tab.no}</span>
                      <span className="whitespace-nowrap text-[13px] font-medium">{t(tab.labelKey)}</span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>
              <SemanticLegend />
            </div>

            <div className="pt-4">
              <TabsContent value="overview">
                <OverviewTab
                  detail={{ session, agents: detail?.agents ?? [], debates: detail?.debates ?? [], decision: detail?.decision ?? null, prevDecision: detail?.prevDecision ?? null }}
                  onOpenDecision={() => setTab('decision')}
                />
              </TabsContent>
              <TabsContent value="agents">
                {session.meta?.audit && <p className="mb-3 text-sm text-muted-foreground">{t('ws.scoreNote')}</p>}
                <AgentTab
                  agents={detail?.agents ?? []}
                  debates={detail?.debates ?? []}
                  analyzing={isRunningStatus(session.status) && session.status !== 'queued'}
                  canReview={session.status==='completed'&&!!session.meta?.audit?.researchConclusion}
                  revision={session.meta?.audit?.scoreReviewRevision??0}
                  onUpdated={async()=>{const fresh=await refetch();if(!fresh)throw new Error(t('ws.scoreSavedReload'))}}
                />
              </TabsContent>
              <TabsContent value="debate">
                <DebateTab
                  debates={detail?.debates ?? []}
                  debating={session.status === 'debating' || session.status === 'risk_review'}
                />
              </TabsContent>
              <TabsContent value="decision">
                {detail?.decision ? (
                  <DecisionTab
                    decision={detail.decision}
                    sessionId={sessionId}
                    stockName={session.stockName}
                    prevDecision={detail.prevDecision}
                  />
                ) : session.meta?.audit?.researchConclusion ? (
                  <div className="space-y-4">
                    <ResearchDecision
                      conclusion={session.meta.audit.researchConclusion}
                      pendingReview={!!session.meta.audit.decisionGate && !session.meta.audit.decisionGate.canPublishDecision}
                    />
                    {session.meta.audit.researchDiscussion?.some(tt=>tt.status!=='ok') && (
                      <details className="border-t border-border pt-4">
                        <summary className="cursor-pointer text-sm">{t('ws.debugSummary')}</summary>
                        <div className="mt-3 space-y-3">
                          {session.meta.audit.researchDiscussion.filter(tt=>tt.status!=='ok').map(tt=>(
                            <div className="rounded-lg border border-border/70 bg-muted/20 p-3" key={tt.role}>
                              <p className="text-xs font-semibold text-foreground/90">{t('ws.turnFailed', { role: tt.role })}</p>
                              <ul className="mt-1.5 list-disc space-y-1 ps-4 text-xs leading-5 text-muted-foreground">
                                {tt.issues.map((issue,i)=><li key={i}>{issue}</li>)}
                              </ul>
                              {/* 原始候选结构化展示：优先抽取正文/错误字段，其余字段逐行键值，避免 raw JSON 砸脸 */}
                              {(() => {
                                const orig = tt.original as Record<string, unknown> | null | undefined
                                if (!orig || typeof orig !== 'object') return null
                                const content = typeof orig.content === 'string' ? orig.content : null
                                const errText = typeof orig.error === 'string' ? orig.error : null
                                const rest = Object.entries(orig).filter(([k,v]) => k!=='content' && !(k==='error'&&errText) && (typeof v==='string'||typeof v==='number'||typeof v==='boolean'))
                                return (
                                  <div className="mt-2 space-y-1.5 border-t border-border/60 pt-2">
                                    {content && <p className="whitespace-pre-wrap break-words text-xs leading-5 text-foreground/80">{content.length>600?`${content.slice(0,600)}${t('ws.truncated')}`:content}</p>}
                                    {errText && <p className="text-xs leading-5 text-danger">{t('ws.errorPrefix', { message: errText })}</p>}
                                    {rest.map(([k,v])=>(
                                      <p className="text-xs leading-5 text-muted-foreground" key={k}>
                                        <span className="font-medium text-foreground/70">{k}</span>
                                        <span className="num break-all"> {String(v).length>200?`${String(v).slice(0,200)}…`:String(v)}</span>
                                      </p>
                                    ))}
                                  </div>
                                )
                              })()}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                ) : session.status==='completed' || session.status==='failed' ? (
                  <section className="panel p-6" aria-label={t('ws.noDecisionTitle')}>
                    <h3 className="font-semibold">{t('ws.noDecisionTitle')}</h3>
                    <p className="mt-2 text-sm text-muted-foreground">{t('ws.noDecisionBody')}</p>
                  </section>
                ) : (
                  <section className="panel mx-auto flex max-w-md flex-col gap-4 p-6" aria-label={t('ws.waitingVoteAria')}>
                    <TerminalWait label={t('ws.votingLabel')} model={t('ws.roleModelNote')} tone="gold" />
                    <div className="space-y-2" aria-hidden>
                      <Skeleton className="h-2 w-full rounded" />
                      <Skeleton className="h-2 w-3/4 rounded" />
                    </div>
                    <p className="text-sm text-muted-foreground">{t('ws.waitingVoteBody')}</p>
                  </section>
                )}
              </TabsContent>
              <TabsContent value="report">
                <ReportTab
                  reportMd={session.meta?.audit?.reportMd ?? detail?.decision?.reportMd ?? null}
                  stockName={session.stockName}
                  // 报告真实写入时间（FinalDecision.updatedAt，P0-04）：降级链路 gate.checkedAt → decision.createdAt
                  generatedAt={detail?.decision?.reportGeneratedAt ?? session.meta?.audit?.decisionGate?.checkedAt ?? detail?.decision?.createdAt ?? null}
                  audited={!!session.meta?.audit}
                  ended={session.status === 'completed' || session.status === 'failed'}
                  downloadUrl={session.meta?.audit ? `/api/evidence-export?runId=${session.id}&format=md` : undefined}
                  // P0-03/P1-05：来源登记册 + 证据 ID 链接化 + 快照声明接线（此前未传，登记册与快照组整组隐藏）
                  records={session.meta?.audit?.records ?? []}
                  runId={session.id}
                  researchAsOf={session.meta?.audit?.capturedAt ?? detail?.decision?.asOf ?? null}
                />
              </TabsContent>
            </div>
          </Tabs>
        )}
      </div>
    </div>
  )
}
