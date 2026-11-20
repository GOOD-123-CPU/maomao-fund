'use client'

// Agent 洞察 Tab — AI INVESTMENT COMMITTEE · 分析席位与表决（§6.3 准确表述）
// 6 分析席（5 分析师 + 风控官全宽特色卡）+ 3 博弈仲裁席（Bull / Bear / 冲突调解员，由辩论记录驱动）
// 默认视图 = 角色、观点摘要、主要支持、主要反证、证据状态；全文、调用信息与复核过程收起（§5.3.2）
// 分析中：终端式等待态（micro-label + typing-dot + shimmer 扫描线 + 流式占位）；完成：径向仪表 + 证据链

import { motion } from 'framer-motion'
import { ChevronDown, ShieldAlert, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type { AgentDTO, DebateDTO } from '@/lib/types'
import { AGENT_META, voteTone } from '@/lib/client-utils'
import {
  ConfidenceBar,
  GeoBadge,
  ModelChip,
  RadialGauge,
  TerminalWait,
  confidenceDot,
} from '@/components/research/bits'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ScoreReviewPanel } from '@/components/research/score-review-panel'
import { Skeleton } from '@/components/ui/skeleton'

// 模型约定：分析师 = 角色模型；风控官 = 角色模型
function deskModel(agentKey: string): { model: string; tone: 'primary' | 'gold' } {
  return agentKey === 'risk' ? { model: 'risk', tone: 'gold' } : { model: 'analysis', tone: 'primary' }
}

const PHASE_SHORT_KEYS: Record<DebateDTO['phase'], 'ag.phaseOpening' | 'ag.phaseRebuttal' | 'ag.phaseCrossexam' | 'ag.phaseClosing' | 'ag.phaseConflict' | 'ag.phaseRisk'> = {
  opening: 'ag.phaseOpening',
  rebuttal: 'ag.phaseRebuttal',
  crossexam: 'ag.phaseCrossexam',
  closing: 'ag.phaseClosing',
  conflict: 'ag.phaseConflict',
  risk: 'ag.phaseRisk',
}

/** semanticReview 标量值渲染：字符串/数字直出，数组拼接，对象紧凑单行（避免 raw JSON 砸脸） */
function renderScalarReviewValue(v: unknown): string {
  if (v == null) return '—'
  if (typeof v === 'string') return v.length > 300 ? `${v.slice(0, 300)}…（截断）` : v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) return v.map((x) => renderScalarReviewValue(x)).join('；')
  try {
    const s = JSON.stringify(v)
    return s && s.length > 200 ? `${s.slice(0, 200)}…` : (s ?? '—')
  } catch {
    return String(v)
  }
}

function EvidenceRow({
  claim,
  value,
  source,
  confidence,
}: {
  claim: string
  value?: string
  source?: string
  confidence?: 'High' | 'Medium' | 'Low'
}) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const isLong = claim.length > 64
  return (
    <div className="flex items-start gap-2 rounded-md border border-border/50 bg-muted/25 px-2.5 py-1.5">
      <span className={cn('mt-[6px] size-1.5 shrink-0 rounded-full', confidenceDot(confidence))} aria-hidden />
      <div className="min-w-0 flex-1">
        {/* 长主张默认两行截断，可展开全文（不再单行 truncate 依赖 title） */}
        <p
          className={cn(
            'min-w-0 flex-1 whitespace-pre-wrap break-words text-xs leading-5',
            !expanded && isLong && 'line-clamp-2',
          )}
        >
          {claim}
        </p>
        {isLong && (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-expanded={expanded}
            className="mt-0.5 inline-flex min-h-11 items-center gap-0.5 pe-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            {expanded ? t('common.collapse') : t('common.expand')}
            <ChevronDown className={cn('size-3 transition-transform', expanded && 'rotate-180')} aria-hidden />
          </button>
        )}
      </div>
      {value && <span className="num shrink-0 text-xs font-semibold text-foreground/85">{value}</span>}
      {source && <span className="num hidden shrink-0 max-w-32 truncate text-xs text-muted-foreground/70 sm:block">{source}</span>}
    </div>
  )
}

/** 分析席终端式等待态（替代普通骨架屏） */
function AgentSkeletonCard({ label, seatNo, active = true }: { label: string; seatNo: number; active?: boolean }) {
  const { t } = useI18n()
  const meta = AGENT_META[label]
  const Icon = meta?.icon
  const engine = deskModel(label)
  const engineModel = engine.model === 'risk' ? t('ag.modelRisk') : t('ag.modelAnalysis')
  if (!active) return <div className="panel p-5"><h3 className="font-bold">{meta?.label ?? 'Agent'}</h3><p className="mt-3 text-sm text-muted-foreground">{t('ag.notRun')}</p></div>
  return (
    <div className="panel flex h-full flex-col gap-4 p-5" aria-label={t('ag.cardAnalyzingAria', { name: meta?.label ?? 'AGENT' })}>
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
          {Icon ? <Icon className="size-5 text-muted-foreground/70" aria-hidden /> : null}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold leading-tight text-foreground/85">{meta?.label ?? 'AGENT'}</p>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="num text-xs tracking-widest text-muted-foreground/60">{t('ag.seatNo', { no: String(seatNo).padStart(2, '0') })}</span>
            <ModelChip model={engineModel} tone={engine.tone} />
          </div>
        </div>
      </div>

      <TerminalWait label={`${(meta?.label ?? 'AGENT').toUpperCase()} · WORKING`} model={engineModel} tone={engine.tone} />

      {/* 流式占位：模拟逐步到达的段落 */}
      <div className="space-y-2" aria-hidden>
        <Skeleton className="h-2 w-full rounded" />
        <Skeleton className="h-2 w-5/6 rounded" />
        <Skeleton className="h-2 w-2/3 rounded" />
      </div>

      <p className="num mt-auto flex items-center gap-1.5 text-xs text-muted-foreground/70">
        STREAMING PARTIAL RESULTS
        <span className="caret-blink inline-block h-3 w-[7px] bg-primary/70" aria-hidden />
      </p>
    </div>
  )
}

/**
 * DATA GAPS 数据缺口推导（P2-02，前端可解释性推导，兼容旧会话）：
 * 各席位的分数可信度不一 —— 基准值 50 / AI 估计 / 量化降级 / 执行失败 / 未核验引用在此显式声明缺口，
 * 让「每个分数都同样可信」的错觉消失；无缺口的席位不渲染，绝不虚构。
 */
function dataGapNotes(agent: AgentDTO, t: ReturnType<typeof useI18n>['t']): string[] {
  const notes: string[] = []
  const details = agent.details ?? {}
  const basis = typeof details.scoreBasis === 'string' ? details.scoreBasis : null
  const execution = typeof details.executionStatus === 'string' ? details.executionStatus : null
  if (basis === 'baseline') {
    notes.push(t('ag.gapBaseline'))
  }
  if (basis === 'ai_estimate') {
    notes.push(t('ag.gapAiEstimate'))
  }
  if (agent.agentKey === 'quant' && execution === 'limited') {
    // 数据门禁未通过的具体原因逐条展示（readinessReasons）；旧记录无该字段时给出降级说明
    const reasons = Array.isArray(details.readinessReasons)
      ? (details.readinessReasons as unknown[]).filter((r): r is string => typeof r === 'string' && r.trim() !== '')
      : []
    if (reasons.length > 0) notes.push(...reasons)
    else notes.push(t('ag.gapQuantGate'))
  }
  if (execution === 'failed') {
    notes.push(t('ag.gapFailed'))
  }
  const unverified = (agent.evidence ?? []).filter((e) => e.verification !== 'matched').length
  if (unverified > 0) {
    notes.push(t('ag.gapUnverified', { count: unverified }))
  }
  return notes
}

function AgentCard({ agent, index, featured, canReview, revision, onUpdated }: { agent: AgentDTO; index: number; featured?: boolean; canReview?: boolean; revision: number; onUpdated: () => void | Promise<unknown> }) {
  const { t } = useI18n()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const executionStatus = agent.details?.executionStatus
  const technical = agent.details?.scoreKind === 'technical_momentum'
  const scoreBasis = agent.details?.scoreBasis
  const repaired = (agent.details?.semanticReview as { status?: string } | undefined)?.status === 'model_repaired'
  const reviewed = (agent.details?.semanticReview as { status?: string } | undefined)?.status === 'model_reviewed'
  const statusLabel =
    executionStatus === 'failed' ? t('ag.statusFailed')
      : executionStatus === 'review_required' ? t('ag.statusReviewRequired')
        : technical ? t('ag.statusTechnical')
          : repaired ? t('ag.statusRepaired')
            : reviewed ? t('ag.statusReviewed')
              : executionStatus === 'limited' ? t('ag.statusLimited')
                : t('ag.statusDone')
  const isRisk = agent.agentKey === 'risk'
  const meta = AGENT_META[agent.agentKey] ?? {
    label: agent.agentName,
    icon: ShieldAlert,
    accent: 'bg-primary/10 text-primary',
  }
  const Icon = meta.icon
  const engine = deskModel(agent.agentKey)
  const engineModelBase = engine.model === 'risk' ? t('ag.modelRisk') : t('ag.modelAnalysis')
  const calls = Array.isArray(agent.details?.llmCalls) ? (agent.details.llmCalls as { responseModel?: string; requestedModel?: string; status?: string }[]) : []
  const lastCall = [...calls].reverse().find((c) => c.status === 'ok') ?? calls.at(-1)
  let engineModel = engineModelBase
  if (technical) engineModel = t('ag.modelTechnical')
  if (lastCall) engineModel = lastCall.responseModel && lastCall.responseModel !== 'unknown' ? lastCall.responseModel : `${lastCall.requestedModel}（请求）`
  const vTone = agent.vote ? voteTone(agent.vote) : null
  const riskPenalty = isRisk && agent.details && typeof agent.details.riskPenalty === 'number' ? agent.details.riskPenalty : null
  const gapNotes = dataGapNotes(agent, t)

  // 证据状态统计（默认视图展示）
  const evRows = agent.evidence ?? []
  const evMatched = evRows.filter((e) => e.verification === 'matched').length
  const evRejected = evRows.filter((e) => e.verification === 'rejected').length
  const evUnverified = evRows.length - evMatched - evRejected

  // 主要支持 / 主要反证：默认展示前 3 条，其余收进折叠区
  const highlights = agent.highlights ?? []
  const concerns = agent.concerns ?? []
  const topHighlights = highlights.slice(0, 3)
  const restHighlights = highlights.slice(3)
  const topConcerns = concerns.slice(0, 3)
  const restConcerns = concerns.slice(3)

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.05, 0.3) }}
      className={cn(featured && 'md:col-span-2 xl:col-span-3')}
    >
      <section
        className={cn(
          'panel flex h-full flex-col p-5 transition-colors duration-150 hover:border-foreground/25',
          isRisk && 'border-risk/30 bg-risk/[0.03]',
        )}
        aria-label={meta.label}
      >
        {/* 头部：席位号 + 角色 + 模型 + 投票角标 */}
        <header className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg border border-border/60', meta.accent)}>
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 text-[15px] font-bold leading-tight">
                {meta.label}
                {isRisk && <ShieldAlert className="size-3.5 shrink-0 text-risk" aria-label={t('ag.riskRoleHint')} />}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="num text-xs tracking-widest text-muted-foreground/60">
                  {t('ag.seatNo', { no: String(index + 1).padStart(2, '0') })}
                </span>
                <ModelChip model={engineModel} tone={engine.tone} />
                {vTone && (
                  <Badge variant="outline" className={cn('px-1.5 py-0 text-xs font-bold', vTone.badge)}>
                    {agent.vote}
                  </Badge>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="flex items-center gap-1.5" aria-label={statusLabel}>
              <span className={cn('size-1.5 rounded-full', executionStatus === 'failed' ? 'bg-danger' : executionStatus === 'limited' || executionStatus === 'review_required' ? 'bg-pending' : 'bg-success')} aria-hidden />
              <span className="micro-label text-xs">{statusLabel}</span>
            </span>
            {agent.durationMs != null && (
              <span className="num text-xs text-muted-foreground/60">{(agent.durationMs / 1000).toFixed(1)}S</span>
            )}
          </div>
        </header>

        {/* 评分块：径向仪表 + 置信度 */}
        <div className="mt-4 flex items-center gap-5">
          {agent.score == null ? (
            <div className="flex size-24 shrink-0 flex-col items-center justify-center rounded-full border border-dashed border-border text-muted-foreground">
              <span className="text-sm">{t('ag.unscored')}</span>
              <span className="mt-1 text-xs">{t('ag.unscoredNote')}</span>
            </div>
          ) : (
            <RadialGauge
              value={agent.score}
              size={104}
              stroke={8}
              label={technical ? t('ag.gaugeTechnical') : t('ag.gaugeScale')}
              valueClassName={agent.score == null ? 'text-2xl text-muted-foreground/40' : 'text-2xl'}
            />
          )}
          <div className="min-w-0 flex-1 space-y-2.5">
            {agent.confidence != null && (
              <div>
                <div className="mb-1 flex items-baseline justify-between">
                  <span className="micro-label">{t('ag.confidence')}</span>
                  <span className="num text-xs font-bold">{agent.confidence}%</span>
                </div>
                <ConfidenceBar value={agent.confidence} />
              </div>
            )}
            {riskPenalty != null && riskPenalty > 0 && (
              <span className="num inline-flex items-center gap-1 rounded border border-risk/30 bg-risk/10 px-1.5 py-0.5 text-xs font-bold text-risk">
                {t('ag.riskPenalty', { points: riskPenalty })}
              </span>
            )}
            {/* 扣分分项（P1-01）：风控官席位直接展示拆解，与决策页瀑布展开同一数据源 */}
            {isRisk && Array.isArray(agent.details?.penaltyItems) && (agent.details.penaltyItems as unknown[]).length > 0 && (
              <ul className="space-y-1" aria-label={t('ag.penaltyItems')}>
                {(agent.details.penaltyItems as { item?: unknown; points?: unknown }[]).slice(0, 3).map((it, i) => (
                  <li key={i} className="flex items-baseline gap-1.5 text-xs leading-4 text-muted-foreground">
                    {typeof it.points === 'number' && Number.isFinite(it.points) && (
                      <span className="num shrink-0 font-bold text-risk">−{Math.round(it.points)}</span>
                    )}
                    <span className="min-w-0 truncate">{typeof it.item === 'string' ? it.item : t('ag.penaltyItems')}</span>
                  </li>
                ))}
                {(agent.details.penaltyItems as unknown[]).length > 3 && (
                  <li className="text-xs text-muted-foreground/70">{t('ag.penaltyMore', { count: (agent.details.penaltyItems as unknown[]).length - 3 })}</li>
                )}
              </ul>
            )}
            {typeof scoreBasis === 'string' && (
              <p className="text-xs font-medium text-foreground/80">
                {scoreBasis === 'human_adjusted' ? t('ag.basisHuman')
                  : scoreBasis === 'baseline' ? t('ag.basisBaseline')
                    : scoreBasis === 'ai_estimate' ? t('ag.basisAiEstimate')
                      : technical ? t('ag.basisTechnical') : t('ag.basisMaterial')}
              </p>
            )}
            {agent.summary && <p className="text-[13px] leading-5 text-muted-foreground">{agent.summary}</p>}
          </div>
        </div>

        {/* DATA GAPS · 数据缺口（P2-02）：summary 与多空要点之间；无缺口不渲染，头行仅在有内容时出现 */}
        {gapNotes.length > 0 && (
          <div className="mt-3 border-s-2 border-pending/50 ps-2" aria-label={t('ag.gapAria')}>
            <p className="micro-label text-xs text-pending">{t('ag.gapTitle')}</p>
            <ul className="mt-1 space-y-1">
              {gapNotes.slice(0, 3).map((g, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <TriangleAlert className="mt-px size-3 shrink-0 text-pending" aria-hidden />
                  <span className="text-xs leading-4 text-muted-foreground">{g}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 主要支持 / 主要反证（§5.3 默认视图字段）：各展示前 3 条，超出收进折叠区 */}
        {((topHighlights.length > 0 || topConcerns.length > 0) && (
          <div className="mt-4 grid gap-x-5 gap-y-2.5 border-t border-border/50 pt-3 sm:grid-cols-2">
            {topHighlights.length > 0 && (
              <div>
                <p className="micro-label text-xs text-bull">
                  {t('ag.supportTitle')} · {t('ag.countSuffix', { count: highlights.length })}
                </p>
                <ul className="mt-1.5 space-y-1.5">
                  {topHighlights.map((h, i) => (
                    <li key={i} className="flex gap-2 text-[13px] leading-5">
                      <span className="shrink-0 font-bold text-bull" aria-hidden>+</span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {topConcerns.length > 0 && (
              <div>
                <p className="micro-label text-xs text-bear">
                  {t('ag.counterTitle')} · {t('ag.countSuffix', { count: concerns.length })}
                </p>
                <ul className="mt-1.5 space-y-1.5">
                  {topConcerns.map((c, i) => (
                    <li key={i} className="flex gap-2 text-[13px] leading-5">
                      <span className="shrink-0 font-bold text-bear" aria-hidden>−</span>
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}

        {/* 证据状态（§5.3 默认视图字段）：核验计数徽章，无登记时如实说明 */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label={t('ag.evidenceStatus')}>
          <span className="micro-label text-xs">{t('ag.evidenceStatus')}</span>
          {evRows.length === 0 ? (
            <span className="text-xs text-subtle">{t('ag.evNone')}</span>
          ) : (
            <>
              {evMatched > 0 && (
                <span className="num rounded border border-verified/40 bg-verified/10 px-1.5 py-0.5 text-xs font-semibold text-verified">
                  {t('ag.evMatched', { count: evMatched })}
                </span>
              )}
              {evRejected > 0 && (
                <span className="num rounded border border-rejected/40 bg-rejected/10 px-1.5 py-0.5 text-xs font-semibold text-rejected">
                  {t('ag.evRejected', { count: evRejected })}
                </span>
              )}
              {evUnverified > 0 && (
                <span className="num rounded border border-pending/40 bg-pending/10 px-1.5 py-0.5 text-xs font-semibold text-pending">
                  {t('ag.evUnverified', { count: evUnverified })}
                </span>
              )}
            </>
          )}
        </div>

        {/* 全文与过程记录（§5.3）：评分说明、其余支持/反证、引用明细、调用记录、AI 复核过程 —— 默认收起 */}
        <Collapsible onOpenChange={setDetailsOpen} className="mt-3 border-t border-border/50 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="micro-label">{t('ag.detailsTitle')}</span>
            <CollapsibleTrigger
              aria-label={t('ag.expandAria')}
              className="micro-label inline-flex min-h-11 items-center gap-1.5 rounded border border-border/60 px-2.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
            >
              {detailsOpen ? t('common.collapse') : t('common.expand')}
              <ChevronDown className={cn('size-3 transition-transform', detailsOpen && 'rotate-180')} aria-hidden />
            </CollapsibleTrigger>
          </div>
          <p className="mt-1 text-xs leading-4 text-subtle">{t('ag.detailsHint')}</p>
          <CollapsibleContent>
            <div className="mt-3 space-y-4">
              {restHighlights.length > 0 && (
                <div>
                  <p className="micro-label text-xs text-bull">{t('ag.supportTitle')}</p>
                  <ul className="mt-1.5 space-y-1.5">
                    {restHighlights.map((h, i) => (
                      <li key={i} className="flex gap-2 text-[13px] leading-5">
                        <span className="shrink-0 font-bold text-bull" aria-hidden>+</span>
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {restConcerns.length > 0 && (
                <div>
                  <p className="micro-label text-xs text-bear">{t('ag.counterTitle')}</p>
                  <ul className="mt-1.5 space-y-1.5">
                    {restConcerns.map((c, i) => (
                      <li key={i} className="flex gap-2 text-[13px] leading-5">
                        <span className="shrink-0 font-bold text-bear" aria-hidden>−</span>
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {typeof agent.details?.scoreReason === 'string' && (
                <div className="text-xs leading-5 text-muted-foreground">
                  <p className="micro-label mb-1">{t('ag.scoreReason')}</p>
                  <p>{agent.details.scoreReason}</p>
                  {repaired && <p className="mt-1">{t('ag.repairedNote')}</p>}
                  {reviewed && <p className="mt-1">{t('ag.reviewedNote')}</p>}
                </div>
              )}
              {evRows.length > 0 && (
                <div>
                  <p className="micro-label mb-1.5">{t('ag.evSection')}</p>
                  <div className="nice-scroll max-h-56 space-y-1.5 overflow-y-auto pe-1">
                    {evRows.map((e, i) => (
                      <div key={i}>
                        <EvidenceRow claim={e.claim} value={e.value} source={e.source} confidence={e.confidence} />
                        <p className="mt-1 text-xs text-muted-foreground">
                          {e.evidenceId ?? t('ag.evNoId')} · {e.verification === 'matched' ? t('ag.evMatchedNote') : e.verification === 'rejected' ? t('ag.evRejectedNote') : t('ag.evUnverifiedNote')}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <p className="micro-label mb-1.5">{t('ag.callsSection')}</p>
                {calls.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t('ag.callEmpty')}</p>
                ) : (
                  <ul className="space-y-1">
                    {calls.map((c, i) => (
                      <li key={i} className="num flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span className={cn('rounded border px-1 py-px', c.status === 'ok' ? 'border-success/30 text-success' : 'border-danger/30 text-danger')}>
                          {c.status === 'ok' ? t('common.executed') : t('ag.callFailed')}
                        </span>
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {c.requestedModel}（请求） → {c.responseModel && c.responseModel !== 'unknown' ? c.responseModel : t('ag.callUnknown')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {!!agent.details?.semanticReview && (
                <div className="text-xs text-muted-foreground">
                  <p className="micro-label mb-1.5">{t('ag.reviewSection')}</p>
                  {/* 结构化键值展示，替代 raw JSON：一级字段逐行渲染，嵌套值紧凑单行 */}
                  <dl className="nice-scroll max-h-64 space-y-1.5 overflow-y-auto pe-1">
                    {Object.entries(agent.details.semanticReview as Record<string, unknown>).map(([k, v]) => (
                      <div className="flex min-w-0 gap-2" key={k}>
                        <dt className="w-28 shrink-0 truncate font-medium text-foreground/70">{k}</dt>
                        <dd className="min-w-0 flex-1 break-words leading-5">{renderScalarReviewValue(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>
        {canReview && <ScoreReviewPanel agent={agent} revision={revision} onUpdated={onUpdated} />}
      </section>
    </motion.div>
  )
}

/** 博弈仲裁席：Bull / Bear / 冲突调解员（由辩论记录驱动，勿臆造字段） */
function GameSeat({
  kind,
  title,
  msgs,
  analyzing,
  index,
}: {
  kind: 'bull' | 'bear' | 'conflict'
  title: string
  msgs: DebateDTO[]
  analyzing: boolean
  index: number
}) {
  const { t } = useI18n()
  const last = msgs.length > 0 ? msgs[msgs.length - 1] : null
  const waiting = msgs.length === 0
  const seatTone = kind === 'bull' ? 'text-bull' : kind === 'bear' ? 'text-bear' : 'text-pending'
  const seatBorder =
    kind === 'bull' ? 'border-bull/25' : kind === 'bear' ? 'border-bear/25' : 'border-pending/25'

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.15 + index * 0.05 }}
      className={cn('panel flex h-full flex-col p-4', waiting ? '' : seatBorder)}
      aria-label={title}
    >
      <header className="flex items-center gap-2.5">
        <GeoBadge kind={kind} className="size-9" />
        <div className="min-w-0 flex-1">
          <h3 className={cn('truncate text-[13px] font-bold leading-tight', !waiting && seatTone)}>{title}</h3>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="num text-xs tracking-widest text-muted-foreground/60">
              {t('ag.seatNo', { no: String(index + GAME_SEAT_BASE).padStart(2, '0') })}
            </span>
            <ModelChip model={t('ag.modelSeat')} tone="gold" />
          </div>
        </div>
        <span
          className={cn(
            'num shrink-0 rounded border px-1.5 py-0.5 text-xs font-bold',
            waiting
              ? 'border-border/70 bg-muted/50 text-muted-foreground'
              : kind === 'bull'
                ? 'border-bull/30 bg-bull/10 text-bull'
                : kind === 'bear'
                  ? 'border-bear/30 bg-bear/10 text-bear'
                  : 'border-pending/30 bg-pending/10 text-pending',
          )}
        >
          {waiting ? t('ag.waiting') : t('ag.speechCount', { count: msgs.length })}
        </span>
      </header>

      <div className="mt-3 min-w-0 flex-1">
        {waiting ? (
          <TerminalWait
            label={analyzing ? t('ag.awaitingSession') : t('ag.notSeated')}
            model={t('ag.modelSeat')}
            tone="gold"
          />
        ) : (
          <div className="space-y-2">
            <p className="line-clamp-3 text-xs leading-5 text-muted-foreground" title={last?.content}>
              {last?.content}
            </p>
            <p className="num text-xs text-muted-foreground/60">
              {t('ag.roundTag', { round: String(last?.round ?? 0).padStart(2, '0'), phase: last ? t(PHASE_SHORT_KEYS[last.phase]) : '' })}
            </p>
          </div>
        )}
      </div>
    </motion.section>
  )
}

interface AgentTabProps {
  agents: AgentDTO[]
  debates: DebateDTO[]
  analyzing: boolean
  canReview?: boolean
  revision?: number
  onUpdated?: () => void | Promise<unknown>
}

const ANALYST_KEYS = ['fundamental', 'industry', 'macro', 'quant', 'sentiment'] as const

/** 博弈席起始席位号 = 分析席(01-05) + 风控官(06) 之后的一位；席位总数 = 分析师数 + 1(风控) + 3(博弈) = 09 */
const GAME_SEAT_BASE = ANALYST_KEYS.length + 2

export function AgentTab({ agents, debates, analyzing, canReview = false, revision = 0, onUpdated = () => {} }: AgentTabProps) {
  const { t } = useI18n()
  const analysts = ANALYST_KEYS.map((key) => agents.find((a) => a.agentKey === key) ?? null)
  const risk = agents.find((a) => a.agentKey === 'risk') ?? null
  const loadedCount = analysts.filter(Boolean).length + (risk ? 1 : 0)

  // §6.3 席位与表决统计（本页只列分析席位维度；名义/有效权重对账见最终决策页）
  const roleAgents = agents.filter((a) => (ANALYST_KEYS as readonly string[]).includes(a.agentKey) || a.agentKey === 'risk')
  const roleVoted = roleAgents.filter((a) => a.vote === 'BUY' || a.vote === 'HOLD' || a.vote === 'SELL').length

  // 博弈席消息（按 speakerKey 聚合，来自 DebateDTO 真实数据）
  const bullMsgs = debates.filter((d) => d.speakerKey === 'bull')
  const bearMsgs = debates.filter((d) => d.speakerKey === 'bear')
  const conflictMsgs = debates.filter((d) => d.speakerKey === 'conflict')
  const gameSeats: { kind: 'bull' | 'bear' | 'conflict'; title: string; msgs: DebateDTO[] }[] = [
    { kind: 'bull', title: t('ag.seatBull'), msgs: bullMsgs },
    { kind: 'bear', title: t('ag.seatBear'), msgs: bearMsgs },
    { kind: 'conflict', title: t('ag.seatConflict'), msgs: conflictMsgs },
  ]
  const gameSeated = gameSeats.filter((s) => s.msgs.length > 0).length

  return (
    <div className="space-y-4">
      {/* 终端微标头（§6.3）：标题改为「分析席位与表决」，统计逐项列示而非「全 9 席位」概括 */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <h2 className="micro-label text-foreground/80">{t('ag.title')} — Analyst Desks</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="num text-xs text-muted-foreground">
            {t('ag.statLine', { roles: loadedCount, voted: roleVoted, notVoted: roleAgents.length - roleVoted, game: gameSeated })}
          </span>
          <span className="micro-label">{analyzing ? t('ag.stateStreaming') : t('ag.stateSettled')}</span>
        </div>
      </div>

      {/* 6 分析席 */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {analysts.map((agent, i) =>
          agent ? (
            <AgentCard key={agent.id} agent={agent} index={i} canReview={canReview} revision={revision} onUpdated={onUpdated} />
          ) : (
            <AgentSkeletonCard key={`${ANALYST_KEYS[i]}-skeleton`} label={ANALYST_KEYS[i]} seatNo={i + 1} active={analyzing} />
          ),
        )}

        {/* 风控官：全宽特色卡 */}
        {risk ? (
          <AgentCard agent={risk} index={analysts.length} featured canReview={canReview} revision={revision} onUpdated={onUpdated} />
        ) : (
          <div className="md:col-span-2 xl:col-span-3">
            <AgentSkeletonCard label="risk" seatNo={6} active={analyzing} />
          </div>
        )}
      </div>

      {/* 博弈仲裁席分隔 */}
      <div className="flex items-center gap-3" aria-hidden>
        <span className="micro-label shrink-0">{t('ag.gameLabel')}</span>
        <span className="h-px flex-1 bg-border/60" />
        <span className="num shrink-0 text-xs text-muted-foreground/60">ROLE ANALYSIS</span>
      </div>

      {/* 3 博弈席 */}
      <div className="grid gap-4 sm:grid-cols-3">
        {gameSeats.map((s, i) => (
          <GameSeat key={s.kind} kind={s.kind} title={s.title} msgs={s.msgs} analyzing={analyzing} index={i} />
        ))}
      </div>

      {agents.length === 0 && analyzing && (
        <p className="num flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">
          <span className="led text-primary" aria-hidden />
          {t('ag.assembling')}
        </p>
      )}
    </div>
  )
}
