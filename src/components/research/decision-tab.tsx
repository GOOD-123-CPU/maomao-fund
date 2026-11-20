'use client'

// 最终决策 Tab — CIO FINAL DECISION（仪式感 + 决策可解释性全面升级）
// 结构（自上而下）：
// 1. 结论发布状态条（ReviewStatusBadge 与缺口先于评级展示，§6.2）
// 2. 裁决台：REVIEW_REQUIRED 时评级/仓位主视觉降级为可展开「模型输出」区块（默认收起，§6.2）
//    PUBLISHED / 旧数据 → 直接呈现
// 3. 三区块分离（§5.3.5）：模型评分 / 委员会表决 / 最终公式结果，各自依据可点击展开
//    （模型评分→dimensionBreakdown；表决→voteLedger + §6.3 席位统计；公式结果→评分公式与风险扣分输入）
// 4. KPI 行（置信度旁始终带「模型自评／未校准」适用标签，§5.3.6）
// 5. 置信度拆解 → 风控覆盖审计 → 观点/执行指令分离 → 较上次研究 → 核心逻辑/主要风险
//    → 投资逻辑树 → 免责 → 时间口径
// 旧会话可解释性字段为 null/缺省时逐块降级（隐藏或显示「—」），绝不白屏。
// 注意：带语义色 tint 的状态块（发布门禁 / 背离解释 / 风控审计）不叠加 .panel 类 ——
// 全局 .panel 为未分层 CSS，会压过 @layer utilities 的 border-*/bg-* 工具类；
// 这些块改用裸 div + 工具类，确保琥珀/成功/风险 tint 真实生效。

import { useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  GitBranch,
  Info,
  Scale,
  ShieldAlert,
  Star,
} from 'lucide-react'
import type { DecisionDTO, DimensionBreakdownRow, RiskPenaltyItem, VoteLedgerRow, VoteType } from '@/lib/types'
import { ratingTone, riskTone, voteTone } from '@/lib/client-utils'
import { ConfidenceBar, ModelChip, ScoreDial, fmtDateTime, scoreTone } from '@/components/research/bits'
import { useI18n } from '@/lib/i18n/provider'
import { useToast } from '@/hooks/use-toast'
import { ModelOutputChip, ReviewStatusBadge } from '@/components/ui/status-badge'
import { cn } from '@/lib/utils'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

// ---------- 展示工具 ----------

/** 0-1 比例 → 百分比字符串（0.25 → '25%'，0.154 → '15.4%'）；非有限值 → '—' */
function pct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return `${Number((v * 100).toFixed(1))}%`
}

/** 方向簇：BUY/STRONG BUY=多方 · SELL/STRONG SELL=空方 · 其余=中性 · 空=null */
function directionCluster(r: string | null | undefined): 'bull' | 'bear' | 'neutral' | null {
  if (!r) return null
  if (r.includes('BUY')) return 'bull'
  if (r.includes('SELL')) return 'bear'
  return 'neutral'
}

/** 观点文案 → 方向色（纯展示启发式：含「空/跌/卖出」→空方，含「多/涨/增持」→多方） */
function stanceTone(s: string | null | undefined): string {
  if (!s) return 'text-muted-foreground/50'
  if (s.includes('空') || s.includes('跌') || s.includes('卖出')) return 'text-bear'
  if (s.includes('多') || s.includes('涨') || s.includes('增持')) return 'text-bull'
  return 'text-hold'
}

/** 动作文案 → 方向色（增持=多方 · 卖出=空方 · 减持=风险橙 · 持有/观望=待复核琥珀） */
function actionTone(s: string | null | undefined): string {
  if (!s) return 'text-muted-foreground/50'
  if (s.includes('增持')) return 'text-bull'
  if (s.includes('卖出')) return 'text-bear'
  if (s.includes('减持')) return 'text-risk'
  return 'text-hold'
}

/** 证据状态徽章元数据（未知状态按 limited 降级展示） */
const EVIDENCE_META: Record<string, { key: 'dec.evOk' | 'dec.evLimited' | 'dec.evDemo' | 'dec.evMissing'; cls: string }> = {
  ok: { key: 'dec.evOk', cls: 'border-success/30 bg-success/10 text-success' },
  limited: { key: 'dec.evLimited', cls: 'border-pending/40 bg-pending/10 text-pending' },
  demo_derived: { key: 'dec.evDemo', cls: 'border-pending/40 bg-pending/10 text-pending' },
  missing: { key: 'dec.evMissing', cls: 'border-danger/30 bg-danger/10 text-danger' },
}

/** 投票账本表决徽章：BUY/HOLD/SELL=方向票 · ABSTAIN=设计性弃权（虚线） · ABSENT=执行缺席 */
function LedgerVoteBadge({ vote }: { vote: VoteLedgerRow['vote'] }) {
  const { t } = useI18n()
  if (vote === 'ABSTAIN')
    return (
      <Badge variant="outline" className="border-dashed border-pending/50 bg-pending/5 text-xs font-bold text-pending">
        {t('dec.voteAbstain')}
      </Badge>
    )
  if (vote === 'ABSENT')
    return (
      <Badge variant="outline" className="border-danger/30 bg-danger/10 text-xs font-bold text-danger">
        {t('dec.voteAbsent')}
      </Badge>
    )
  const vt = voteTone(vote)
  return (
    <Badge variant="outline" className={cn('text-xs font-bold', vt.badge)}>
      {vote === 'BUY' ? t('dec.voteBuy') : vote === 'SELL' ? t('dec.voteSell') : t('dec.voteHold')}
    </Badge>
  )
}

/** 依据展开区（§5.3.5）：每区块头部带「依据」开关，展开后展示对应结构化输入 */
function BasisDisclosure({
  block,
  title,
  children,
}: {
  block: string
  title: string
  children: ReactNode
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-3 border-t border-border/50 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="micro-label">{title}</span>
        <CollapsibleTrigger
          aria-label={t('dec.basisToggleAria', { block })}
          className="micro-label inline-flex min-h-11 items-center gap-1.5 rounded border border-border/60 px-2.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
        >
          {t('dec.basis')}
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}

interface DecisionTabProps {
  decision: DecisionDTO
  sessionId: string
  stockName: string | null
  prevDecision?: { sessionId: string; finalScore: number; rating: string; createdAt: string } | null
}

export function DecisionTab({ decision: d, sessionId, stockName, prevDecision }: DecisionTabProps) {
  const { t } = useI18n()
  const risk = riskTone(d.riskLevel)
  const tone = ratingTone(d.rating)
  const { toast } = useToast()
  const [watchState, setWatchState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const needsReview = d.publicationStatus === 'REVIEW_REQUIRED'

  const handleAddWatch = async () => {
    if (!sessionId || watchState === 'saving' || watchState === 'saved') return
    setWatchState('saving')
    try {
      const res = await fetch('/api/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
      if (!res.ok) throw new Error(`(${res.status})`)
      setWatchState('saved')
      toast({ title: t('dec.watchToastOk'), description: t('dec.watchToastDesc', { name: stockName ?? '—' }) })
    } catch {
      setWatchState('error')
      toast({ title: t('dec.watchToastFail'), description: t('dec.watchToastFailDesc'), variant: 'destructive' })
    }
  }

  // ---------- 数组字段容错（旧会话可能 null/缺省） ----------
  const gaps = Array.isArray(d.publicationGaps) ? d.publicationGaps : []
  const ledger = Array.isArray(d.voteLedger) ? d.voteLedger : []
  const dims: DimensionBreakdownRow[] = Array.isArray(d.dimensionBreakdown) ? d.dimensionBreakdown : []
  const voteRows = Array.isArray(d.voteSummary) ? d.voteSummary : []
  const thesis = Array.isArray(d.thesis) ? d.thesis : []
  const keyLogic = Array.isArray(d.keyLogic) ? d.keyLogic : []
  const keyRisks = Array.isArray(d.keyRisks) ? d.keyRisks : []

  // ---------- 三源方向 ----------
  const voteWeightSum =
    typeof d.voteWeightSum === 'number' && Number.isFinite(d.voteWeightSum) ? d.voteWeightSum : 0
  const voteCluster = directionCluster(d.voteStance)
  const ratingCluster = directionCluster(d.rating)
  // 背离：表决方向簇 ≠ 最终评级方向簇（评分公式为准，表决只是成分之一）
  const divergent = d.voteStance != null && voteCluster !== null && voteCluster !== ratingCluster

  // ---------- 投票账本（有效权重堆叠 + 名义权重对账） ----------
  const votedRows = ledger.filter((r) => r.vote === 'BUY' || r.vote === 'HOLD' || r.vote === 'SELL')
  const effSum = (vote: VoteType) =>
    votedRows
      .filter((r) => r.vote === vote)
      .reduce((s, r) => s + (typeof r.effectiveWeight === 'number' && Number.isFinite(r.effectiveWeight) ? r.effectiveWeight : 0), 0)
  const ledBuy = effSum('BUY')
  const ledHold = effSum('HOLD')
  const ledSell = effSum('SELL')
  const ledTotal = ledBuy + ledHold + ledSell
  // 堆叠条宽度与图例统一口径：按「占有效权重合计的份额」展示（P0-01 修复：
  // 旧数据 effectiveWeight 存的是名义权重（合计≠1）时，图例若打印原始和会与条宽自相矛盾）
  const ledShare = (w: number) => (ledTotal > 0 ? w / ledTotal : 0)
  const ledRawOff = Math.abs(ledTotal - 1) > 0.001 // 有效权重原始和 ≠ 1（旧数据未重归一）
  const nomSum = (pred: (r: VoteLedgerRow) => boolean) =>
    ledger
      .filter(pred)
      .reduce((s, r) => s + (typeof r.nominalWeight === 'number' && Number.isFinite(r.nominalWeight) ? r.nominalWeight : 0), 0)
  const nomVoted = nomSum((r) => r.vote !== 'ABSTAIN' && r.vote !== 'ABSENT')
  const nomAbstain = nomSum((r) => r.vote === 'ABSTAIN')
  const nomAbsent = nomSum((r) => r.vote === 'ABSENT')

  // ---------- §6.3 席位与表决统计（名义权重与重归一化有效权重分开列示） ----------
  const ANALYST_SEAT_KEYS = new Set(['fundamental', 'industry', 'macro', 'quant', 'sentiment'])
  const seatRoles = ledger.filter((r) => ANALYST_SEAT_KEYS.has(r.agentKey)).length
  const seatEligible = ledger.filter((r) => r.vote !== 'ABSENT').length
  const seatVoted = votedRows.length
  const seatAbstain = ledger.filter((r) => r.vote === 'ABSTAIN').length
  const seatEffWeightPct = Math.round((voteWeightSum > 0 ? voteWeightSum : ledTotal) * 100)
  const seatNominalPct = Math.round(nomSum(() => true) * 100)

  // ---------- 风险扣分分项（P1-01） ----------
  const penaltyItems: RiskPenaltyItem[] = Array.isArray(d.riskPenaltyItems) ? d.riskPenaltyItems : []
  const penaltyItemSum = penaltyItems.reduce((s, x) => s + (typeof x.points === 'number' && Number.isFinite(x.points) ? x.points : 0), 0)
  const penaltyReconciled = penaltyItems.length > 0 && penaltyItemSum === d.riskPenalty

  // ---------- 较上次研究 ----------
  const scoreDiff = prevDecision ? d.finalScore - prevDecision.finalScore : null

  /** 裁决台主视觉：评级表盘 + 瀑布读数 + 加入自选（§6.2 降级时收入「模型输出」区块内部） */
  const verdictVisual = (
    <>
      <div className="flex flex-col items-center gap-8 md:flex-row md:gap-12">
        <ScoreDial value={d.finalScore} size={220} stroke={12} className="mx-auto" />
        <div className="min-w-0 flex-1 space-y-3.5 text-center md:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
            <span className="micro-label rounded border border-border/70 bg-muted/60 px-2 py-0.5 text-muted-foreground">
              {t('dec.cioTag')}
            </span>
            <span className="micro-label">{t('dec.cioLabel')}</span>
            <ModelChip model={t('ag.modelSeat')} tone="gold" />
          </div>
          <p className={cn('num text-4xl font-bold tracking-tight sm:text-5xl', tone.text)}>{d.rating}</p>
          {/* 瀑布读数：初始 − 风险调整 → 最终 */}
          <p className="num text-xs text-muted-foreground">
            {t('dec.waterfall', { initial: d.initialScore, penalty: d.riskPenalty, final: d.finalScore })}
          </p>
          {sessionId && (
            <button
              type="button"
              onClick={() => void handleAddWatch()}
              disabled={watchState === 'saving' || watchState === 'saved'}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border px-4 text-xs font-semibold text-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-60"
              aria-label={t('dec.watchAdd')}
            >
              {watchState === 'saved' ? <Check className="size-3.5" aria-hidden /> : <Star className="size-3.5" aria-hidden />}
              {watchState === 'saved' ? t('dec.watchSaved') : watchState === 'saving' ? t('dec.watchSaving') : t('dec.watchAdd')}
            </button>
          )}
        </div>
      </div>
      {needsReview && (
        <p className="mt-4 rounded-lg border border-pending/30 bg-pending/5 px-3.5 py-2.5 text-xs leading-5 text-foreground/80">
          {t('common.modelOutputNote')}
        </p>
      )}
    </>
  )

  return (
    <div className="space-y-4">
      {/* 1. 结论发布状态条：复核状态（ReviewStatusBadge）与缺口先于评级展示（§6.2） */}
      {needsReview ? (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="rounded-lg border border-pending/40 bg-pending/10 p-4"
          aria-label={t('dec.statusAriaReview')}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-pending" aria-hidden />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <ReviewStatusBadge state="pending" />
                <p className="num text-sm font-bold tracking-wide text-pending">{t('dec.reviewRequiredTitle')}</p>
              </div>
              <p className="text-xs leading-5 text-foreground/70">{t('dec.reviewRequiredBody')}</p>
              {gaps.length > 0 && (
                <ul className="space-y-1.5 pt-0.5" aria-label={t('dec.gapAria')}>
                  {gaps.map((g, i) => (
                    <li key={g.code ?? i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="num shrink-0 rounded border border-pending/40 bg-pending/10 px-1.5 py-0.5 text-xs font-semibold tracking-wide text-pending">
                        {g.label || g.code || 'GAP'}
                      </span>
                      {g.detail && (
                        <span className="min-w-0 flex-1 basis-full text-xs leading-4 text-muted-foreground/80 sm:basis-auto">
                          {g.detail}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </motion.section>
      ) : d.publicationStatus === 'PUBLISHED' ? (
        <div
          className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-success/30 bg-success/5 px-4 py-2.5"
          aria-label={t('dec.statusAriaPublished')}
        >
          <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden />
          <ReviewStatusBadge state="passed" />
          <span className="num text-xs font-bold tracking-wide text-success">{t('dec.publishedTitle')}</span>
          <span className="text-xs text-muted-foreground/80">{t('dec.publishedBody')}</span>
        </div>
      ) : null}

      {/* 2. 裁决台：REVIEW_REQUIRED → 评级/仓位主视觉降级为「模型输出」区块（默认收起，§6.2） */}
      {needsReview ? (
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="panel relative overflow-hidden p-6 sm:p-8"
          aria-label={t('dec.modelOutputAria')}
        >
          <Collapsible>
            <CollapsibleTrigger
              aria-label={t('dec.modelOutputAria')}
              className="group flex w-full flex-col items-start gap-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="micro-label rounded border border-border/70 bg-muted/60 px-2 py-0.5 text-muted-foreground">
                    {t('common.modelOutput')}
                  </span>
                  <span className="micro-label">{t('dec.modelOutputScope')}</span>
                </div>
                <p className="mt-1.5 max-w-2xl text-xs leading-4 text-subtle">{t('common.modelOutputNote')}</p>
              </div>
              <span className="micro-label inline-flex min-h-11 items-center gap-1.5 rounded border border-border/60 px-2.5 text-muted-foreground transition-colors group-hover:bg-accent group-hover:text-foreground">
                {t('common.expand')}
                <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-5 border-t border-border/50 pt-5">{verdictVisual}</div>
            </CollapsibleContent>
          </Collapsible>
        </motion.section>
      ) : (
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className={cn(
            'panel relative overflow-hidden p-6 sm:p-8',
            d.rating.includes('BUY') && 'border-bull/30',
            !d.rating.includes('BUY') && !d.rating.includes('SELL') && 'border-pending/30',
            d.rating.includes('SELL') && 'border-bear/30',
          )}
          aria-label={t('dec.verdictAria')}
        >
          {verdictVisual}
        </motion.section>
      )}

      {/* 3. 三区块分离（§5.3.5）：模型评分 / 委员会表决 / 最终公式结果，各自依据可展开 */}
      <section className="panel p-5" aria-label={t('dec.blockModel')}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
          <span className="micro-label text-foreground/80">{t('dec.blockModel')}</span>
          <span className="num text-xs text-muted-foreground/60">{t('dec.reproducible')}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p className={cn('num text-2xl font-bold leading-none tracking-tight', d.modelStance ? ratingTone(d.modelStance).text : 'text-muted-foreground/50')}>
            {d.modelStance ?? '—'}
          </p>
          <p className="num text-xs text-muted-foreground/70">{t('dec.modelStanceNote', { score: d.initialScore })}</p>
        </div>
        {dims.length > 0 && (
          <BasisDisclosure block={t('dec.blockModel')} title={t('dec.basisModelTitle')}>
            <div className="nice-scroll mt-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('dec.colDimension')}</TableHead>
                    <TableHead className="text-end">{t('dec.colRaw')}</TableHead>
                    <TableHead className="text-end">{t('dec.colWeight')}</TableHead>
                    <TableHead className="text-end">{t('dec.colEffWeight')}</TableHead>
                    <TableHead className="text-end">{t('dec.colContribution')}</TableHead>
                    <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('dec.colEvidence')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dims.map((row, i) => {
                    const raw = typeof row.rawScore === 'number' && Number.isFinite(row.rawScore) ? row.rawScore : null
                    const st = raw != null ? scoreTone(raw) : null
                    const ev = EVIDENCE_META[row.evidenceStatus] ?? EVIDENCE_META.limited
                    return (
                      <TableRow key={row.dimension ?? i}>
                        <TableCell>
                          <p className="text-[13px] font-medium">{row.label || row.dimension || '—'}</p>
                          {row.source && (
                            <p className="num mt-0.5 text-xs text-muted-foreground/60">{row.source}</p>
                          )}
                        </TableCell>
                        <TableCell className="text-end">
                          <span className={cn('num text-[13px] font-bold', st ? st.text : 'text-muted-foreground/50')}>
                            {raw != null ? Math.round(raw) : '—'}
                          </span>
                        </TableCell>
                        <TableCell className="text-end">
                          <span className="num text-xs text-muted-foreground">{pct(row.weight)}</span>
                        </TableCell>
                        <TableCell className="text-end">
                          <span
                            className={cn(
                              'num text-xs font-semibold',
                              row.effectiveWeight != null && row.effectiveWeight > 0
                                ? 'text-foreground/85'
                                : 'text-muted-foreground/50',
                            )}
                          >
                            {row.effectiveWeight != null ? pct(row.effectiveWeight) : '—'}
                          </span>
                        </TableCell>
                        <TableCell className="text-end">
                          <span className="num text-xs text-foreground/85">
                            {typeof row.contribution === 'number' && Number.isFinite(row.contribution)
                              ? row.contribution.toFixed(1)
                              : '—'}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={cn('text-xs font-bold', ev.cls)}>
                            {t(ev.key)}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            {dims.some((row) => row.evidenceStatus === 'demo_derived') && (
              <p className="mt-2 text-xs leading-5 text-pending">{t('dec.demoDerivedNote')}</p>
            )}
          </BasisDisclosure>
        )}
      </section>

      <section className="panel p-5" aria-label={t('dec.blockVote')}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
          <span className="micro-label text-foreground/80">{t('dec.blockVote')}</span>
          {ledger.length > 0 && (
            <span className="num text-xs text-muted-foreground/60">{t('dec.seatNominal')} {seatNominalPct}%</span>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p className={cn('num text-2xl font-bold leading-none tracking-tight', d.voteStance ? voteTone(d.voteStance).text : 'text-muted-foreground/50')}>
            {d.voteStance ?? '—'}
          </p>
          <p className="num text-xs text-muted-foreground/70">{t('dec.voteStanceNote', { weight: voteWeightSum > 0 ? Math.round(voteWeightSum * 100) : Math.round(ledTotal * 100) })}</p>
        </div>

        {/* §6.3 席位与表决统计：分析角色数 / 具备投票资格席位数 / 实际投票数 / 弃权数 / 有效票权重，逐项列示 */}
        {ledger.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border/50 bg-border/50 sm:grid-cols-3 lg:grid-cols-6" aria-label={t('dec.seatTitle')}>
            {[
              { label: t('dec.seatRoles'), value: seatRoles },
              { label: t('dec.seatEligible'), value: seatEligible },
              { label: t('dec.seatVoted'), value: seatVoted },
              { label: t('dec.seatAbstain'), value: seatAbstain },
              { label: t('dec.seatEffWeight'), value: `${seatEffWeightPct}%` },
              { label: t('dec.seatNominal'), value: `${seatNominalPct}%` },
            ].map((s) => (
              <div key={s.label} className="flex min-h-[64px] flex-col justify-center gap-1 bg-[var(--panel)] p-2.5">
                <span className="micro-label text-[11px] leading-4">{s.label}</span>
                <span className="num text-lg font-bold leading-none">{s.value}</span>
              </div>
            ))}
          </div>
        )}

        {(ledger.length > 0 || voteRows.length > 0) && (
          <BasisDisclosure block={t('dec.blockVote')} title={t('dec.basisVoteTitle')}>
            {ledger.length > 0 ? (
              <>
                {/* 有效权重堆叠条（BUY / HOLD / SELL） */}
                {ledTotal > 0 && (
                  <div className="mt-2">
                    <div
                      className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
                      role="img"
                      aria-label={t('dec.effWeightAria', { buy: Math.round(ledBuy * 100), hold: Math.round(ledHold * 100), sell: Math.round(ledSell * 100) })}
                    >
                      {ledBuy > 0 && <div className="h-full bg-bull/80" style={{ width: `${(ledBuy / ledTotal) * 100}%` }} />}
                      {ledHold > 0 && <div className="h-full bg-hold/80" style={{ width: `${(ledHold / ledTotal) * 100}%` }} />}
                      {ledSell > 0 && <div className="h-full bg-bear/80" style={{ width: `${(ledSell / ledTotal) * 100}%` }} />}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                      {[
                        { label: t('dec.voteBuy'), w: ledBuy, cls: 'bg-bull' },
                        { label: t('dec.voteHold'), w: ledHold, cls: 'bg-hold' },
                        { label: t('dec.voteSell'), w: ledSell, cls: 'bg-bear' },
                      ].map((x) => (
                        <span key={x.cls} className="num flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className={cn('size-1.5 rounded-full', x.cls)} aria-hidden />
                          {t('dec.weightLegend', { vote: x.label, pct: Math.round(ledShare(x.w) * 100) })}
                        </span>
                      ))}
                    </div>
                    {ledRawOff && (
                      <p className="num mt-1 text-xs leading-4 text-muted-foreground/60">
                        {t('dec.ledgerOffNote', { sum: Number((ledTotal * 100).toFixed(1)) })}
                      </p>
                    )}
                  </div>
                )}

                <div className="nice-scroll mt-3 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('dec.ledgerColSeat')}</TableHead>
                        <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('dec.ledgerColVote')}</TableHead>
                        <TableHead className="text-end">{t('dec.ledgerColNominal')}</TableHead>
                        <TableHead className="text-end">{t('dec.ledgerColEffective')}</TableHead>
                        <TableHead className="min-w-[220px]">{t('dec.ledgerColReason')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ledger.map((r, i) => (
                        <TableRow key={r.agentKey ?? i}>
                          <TableCell className="text-[13px] font-medium">{r.agentName || r.agentKey || '—'}</TableCell>
                          <TableCell>
                            <LedgerVoteBadge vote={r.vote} />
                          </TableCell>
                          <TableCell className="text-end">
                            <span className="num text-xs text-muted-foreground">{pct(r.nominalWeight)}</span>
                          </TableCell>
                          <TableCell className="text-end">
                            <span
                              className={cn(
                                'num text-xs font-semibold',
                                r.effectiveWeight != null && r.effectiveWeight > 0
                                  ? 'text-foreground/85'
                                  : 'text-muted-foreground/50',
                              )}
                            >
                              {r.effectiveWeight != null ? pct(r.effectiveWeight) : '—'}
                            </span>
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            <span className="text-xs leading-5 text-muted-foreground">
                              {r.reason?.trim() ? r.reason : '—'}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                    <TableFooter>
                      <TableRow>
                        <TableCell colSpan={5} className="whitespace-normal">
                          <span className="num text-xs text-muted-foreground">
                            {t('dec.ledgerFooter', { voted: Math.round(nomVoted * 100), abstain: Math.round(nomAbstain * 100), absent: Math.round(nomAbsent * 100) })}
                          </span>
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              </>
            ) : voteRows.length > 0 ? (
              /* 旧会话降级：voteSummary 简表 + 升级前数据说明（P0-01：不允许「剩余权重状态不明」） */
              <div className="mt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="micro-label">{t('dec.voteLegacyTitle')}</span>
                  <span className="num text-xs text-muted-foreground/60">{voteRows.length} VOTERS · WEIGHTED</span>
                </div>
                <div className="mt-2 flex items-start gap-2.5 rounded-lg border border-pending/40 bg-pending/5 px-3.5 py-2.5">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-pending" aria-hidden />
                  <p className="text-xs leading-5 text-foreground/80">
                    {t('dec.voteLegacyNote', {
                      count: voteRows.length,
                      weight: Math.round(voteRows.reduce((s, v) => s + (typeof v.weight === 'number' ? v.weight : 0), 0) * 100),
                    })}
                  </p>
                </div>
                <div className="nice-scroll mt-3 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('dec.voteLegacyColName')}</TableHead>
                        <TableHead className="h-9 bg-transparent text-xs font-medium text-muted-foreground">{t('dec.voteLegacyColVote')}</TableHead>
                        <TableHead className="w-[36%]">{t('dec.voteLegacyColWeight')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {voteRows.map((v) => {
                        const vt = voteTone(v.vote)
                        const w = Math.round(v.weight * 100)
                        return (
                          <TableRow key={v.agentKey}>
                            <TableCell className="text-[13px] font-medium">{v.agentName}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className={cn('text-xs font-bold', vt.badge)}>
                                {v.vote}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-2.5">
                                <div className="h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-muted">
                                  <div className={cn('h-full rounded-full', vt.bar)} style={{ width: `${w}%` }} />
                                </div>
                                <span className="num text-xs font-semibold text-muted-foreground">{w}%</span>
                              </div>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : null}
          </BasisDisclosure>
        )}
      </section>

      <section className="panel p-5" aria-label={t('dec.blockFinal')}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
          <span className="micro-label text-foreground/80">{t('dec.blockFinal')}</span>
          <span className="num text-xs text-muted-foreground/60">
            {d.decisionOrigin === 'RISK_OVERRIDE' ? t('dec.finalOverrideNote') : t('dec.finalFormulaNote')}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p className={cn('num text-2xl font-bold leading-none tracking-tight', tone.text)}>{d.rating}</p>
          <p className="num text-xs text-muted-foreground/70">{t('dec.finalScoreNote', { score: d.finalScore })}</p>
        </div>
        <BasisDisclosure block={t('dec.blockFinal')} title={t('dec.basisFinalTitle')}>
          <div className="mt-2 space-y-3">
            <p className="rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground">
              {t('dec.formulaText')}
            </p>
            <p className="num text-xs leading-5 text-muted-foreground">
              {t('dec.waterfall', { initial: d.initialScore, penalty: d.riskPenalty, final: d.finalScore })}
            </p>
            {/* 风险扣分分项拆解（P1-01）：每一分都可追溯到风险项与依据，分项合计对账至总扣分 */}
            {penaltyItems.length > 0 && (
              <div className="rounded-lg border border-risk/30 bg-risk/[0.04] px-3.5 py-3" aria-label={t('dec.penaltyTitle')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="micro-label text-xs text-risk">{t('dec.penaltyTitle')}</span>
                  <span className="num text-xs font-semibold text-muted-foreground">
                    {penaltyReconciled
                      ? t('dec.penaltySumOk', { sum: penaltyItemSum })
                      : t('dec.penaltySumOff', { sum: penaltyItemSum, actual: d.riskPenalty })}
                  </span>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {penaltyItems.map((p, i) => (
                    <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs leading-4">
                      <span className="num shrink-0 rounded border border-risk/40 bg-risk/10 px-1.5 font-bold text-risk">−{p.points}</span>
                      <span className="font-semibold text-foreground/90">{p.item}</span>
                      {p.basis && <span className="min-w-0 flex-1 basis-full text-xs text-muted-foreground/80 sm:basis-auto">{p.basis}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {penaltyItems.length === 0 && d.riskPenalty > 0 && (
              <p className="rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2 text-xs leading-4 text-muted-foreground">
                {t('dec.penaltyLegacy', { points: d.riskPenalty })}
              </p>
            )}
          </div>
        </BasisDisclosure>
      </section>

      {/* 背离解释：表决方向簇 ≠ 最终评级方向簇 */}
      {divergent && (
        <div className="flex items-start gap-2.5 rounded-lg border border-pending/40 bg-pending/5 px-3.5 py-2.5">
          <Scale className="mt-0.5 size-3.5 shrink-0 text-pending" aria-hidden />
          <p className="text-xs leading-5 text-foreground/80">
            {t('dec.divergent', { vote: d.voteStance ?? '—', rating: d.rating })}
          </p>
        </div>
      )}

      {/* 4. KPI 行：REVIEW_REQUIRED 时仓位主视觉已在「模型输出」区块内，此处不再重复展示 */}
      <div className={cn('grid grid-cols-2 gap-3', needsReview ? 'md:grid-cols-3' : 'md:grid-cols-4')}>
        <div className="panel-flat p-4">
          <span className="micro-label">{t('dec.kpiConfidence')}</span>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
            <p className="num text-xl font-bold leading-none">
              {d.confidence}
              <span className="text-sm text-muted-foreground">%</span>
            </p>
            {/* §5.3.6：置信度旁始终显示「模型自评／未校准」适用标签，不默认解释为上涨概率 */}
            <ModelOutputChip label={t('dec.confSelfRated')} />
          </div>
          <ConfidenceBar value={d.confidence} className="mt-2" />
          <p className="mt-1.5 text-xs leading-4 text-muted-foreground/70">{t('dec.kpiConfidenceNote')}</p>
        </div>
        {!needsReview && (
          <div className="panel-flat p-4">
            <span className="micro-label">{t('dec.kpiPosition')}</span>
            <p className="num mt-1.5 text-xl font-bold leading-none">
              {d.positionMin}–{d.positionMax}
              <span className="text-sm text-muted-foreground">%</span>
            </p>
            <div className="relative mt-2 h-1 w-full rounded-full bg-muted" aria-hidden>
              <div
                className="absolute inset-y-0 rounded-full bg-primary/70"
                style={{ insetInlineStart: `${d.positionMin}%`, width: `${Math.max(2, d.positionMax - d.positionMin)}%` }}
              />
            </div>
          </div>
        )}
        <div className="panel-flat p-4">
          <span className="micro-label">{t('dec.kpiHorizon')}</span>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm font-bold leading-none">
            <Clock className="size-3.5 text-muted-foreground" aria-hidden />
            {d.horizon}
          </p>
          <p className="num mt-2 text-xs text-muted-foreground/60">{t('dec.kpiHorizonTag')}</p>
        </div>
        <div className="panel-flat p-4">
          <span className="micro-label">{t('dec.kpiRisk')}</span>
          <p className="mt-1.5 leading-none">
            <Badge variant="outline" className={cn('text-xs font-bold', risk.badge)}>
              {d.riskLevel ?? '—'}
            </Badge>
          </p>
          {/* 风控官真实权限（P0-01）：扣分权 / 评级封顶权 / 表决权 / 门禁权 —— 不使用「否决权」误导文案 */}
          <p className="num mt-2 text-xs leading-4 text-muted-foreground/60">{t('dec.riskPowers')}</p>
        </div>
      </div>

      {/* 旧会话：可解释性结构化数据整体缺失时逐块降级说明 */}
      {dims.length === 0 && (d.dimensionBreakdown === null || d.dimensionBreakdown === undefined) && (d.confidenceBasis == null || d.instruction == null) && (
        <p className="rounded-lg border border-border/70 bg-muted/20 px-3.5 py-2 text-xs leading-5 text-muted-foreground">
          {t('dec.legacyNote')}
        </p>
      )}

      {/* 5. 置信度拆解（confidenceBasis 缺失时保留 KPI 行 ConfidenceBar 旧展示） */}
      {d.confidenceBasis && (
        <section className="panel p-5" aria-label={t('dec.confTitle')}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
            <span className="micro-label">{t('dec.confTitle')}</span>
            {/* §5.3.6：置信度出现处的适用标签 */}
            <ModelOutputChip label={t('dec.confSelfRated')} />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-foreground/70">
            {d.confidenceBasis.definition || '—'}
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="panel-flat p-4">
              <span className="micro-label">{d.confidenceBasis.evidenceCoverage?.label || t('dec.confCoverageFallback')}</span>
              <p className="num mt-2 text-2xl font-bold leading-none">
                {d.confidenceBasis.evidenceCoverage &&
                typeof d.confidenceBasis.evidenceCoverage.value === 'number' &&
                Number.isFinite(d.confidenceBasis.evidenceCoverage.value)
                  ? `${Math.round(d.confidenceBasis.evidenceCoverage.value)}%`
                  : '—'}
              </p>
              <p className="mt-2 text-xs leading-4 text-muted-foreground/70">
                {d.confidenceBasis.evidenceCoverage?.note || '—'}
              </p>
            </div>
            <div className="panel-flat p-4">
              <span className="micro-label">{d.confidenceBasis.committeeConsistency?.label || t('dec.confConsistencyFallback')}</span>
              <p className="num mt-2 text-2xl font-bold leading-none">
                {d.confidenceBasis.committeeConsistency &&
                typeof d.confidenceBasis.committeeConsistency.value === 'number' &&
                Number.isFinite(d.confidenceBasis.committeeConsistency.value)
                  ? `${Math.round(d.confidenceBasis.committeeConsistency.value)}%`
                  : '—'}
              </p>
              <p className="mt-2 text-xs leading-4 text-muted-foreground/70">
                {d.confidenceBasis.committeeConsistency?.note || '—'}
              </p>
            </div>
            <div className="panel-flat p-4">
              <span className="micro-label">{d.confidenceBasis.calibration?.label || t('dec.confCalibrationFallback')}</span>
              <p className="mt-2">
                <Badge variant="outline" className="border-pending/40 bg-pending/10 text-xs font-bold text-pending">
                  {t('dec.confUncalibrated')}
                </Badge>
              </p>
              <p className="mt-2 text-xs leading-4 text-muted-foreground/70">
                {d.confidenceBasis.calibration?.note || '—'}
              </p>
            </div>
          </div>
          {Array.isArray(d.confidenceBasis.adjustments) && d.confidenceBasis.adjustments.length > 0 && (
            <div className="mt-4 border-t border-border/50 pt-3">
              <span className="micro-label">{t('dec.confAdjustments')}</span>
              <ul className="mt-2 space-y-1.5">
                {d.confidenceBasis.adjustments.map((a, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                    <span
                      className={cn(
                        'num shrink-0 font-bold',
                        a.delta > 0 ? 'text-success' : a.delta < 0 ? 'text-danger' : 'text-muted-foreground',
                      )}
                    >
                      {a.delta > 0 ? '+' : a.delta < 0 ? '−' : '±'}
                      {Math.abs(a.delta)}
                    </span>
                    <span className="font-medium text-foreground/90">{a.label}</span>
                    {a.note && <span className="text-xs leading-4 text-muted-foreground/70">{a.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* 6. 风控覆盖审计（仅 riskOverride.triggered 时渲染） */}
      {d.riskOverride?.triggered && (
        <section
          className="rounded-lg border border-risk/40 bg-risk/5 p-5"
          aria-label={t('dec.overrideAria')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
            <span className="micro-label flex items-center gap-2">
              <ShieldAlert className="size-3.5 shrink-0 text-risk" aria-hidden />
              {t('dec.overrideTitle')}
            </span>
            {d.riskOverride.rule && (
              <span className="num text-xs text-muted-foreground/70">{d.riskOverride.rule}</span>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              <span className="micro-label">{t('dec.overrideRating')}</span>
              <p className="mt-1 flex items-center gap-2 text-lg font-bold">
                <span className={cn('num', ratingTone(d.riskOverride.fromRating).text)}>
                  {d.riskOverride.fromRating}
                </span>
                <ArrowRight className="size-4 text-muted-foreground/60" aria-hidden />
                <span className={cn('num', ratingTone(d.riskOverride.toRating).text)}>{d.riskOverride.toRating}</span>
              </p>
            </div>
            <div>
              <span className="micro-label">{t('dec.overrideScore')}</span>
              <p className="num mt-1 flex items-center gap-2 text-lg font-bold">
                <span className="text-muted-foreground">{d.riskOverride.fromScore}</span>
                <ArrowRight className="size-4 text-muted-foreground/60" aria-hidden />
                <span className={tone.text}>{d.riskOverride.toScore}</span>
              </p>
            </div>
          </div>
          {d.riskOverride.reason && (
            <p className="mt-3 border-t border-border/50 pt-3 text-xs leading-5 text-foreground/80">
              {d.riskOverride.reason}
            </p>
          )}
        </section>
      )}

      {/* 7. 观点与执行指令分离（instruction 缺失时隐藏） */}
      {d.instruction && (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="panel h-full p-5" aria-label={t('dec.viewAria')}>
            <div className="border-b border-border/50 pb-2.5">
              <span className="micro-label">{t('dec.viewTitle')}</span>
            </div>
            <p className={cn('mt-3 text-2xl font-bold tracking-tight', stanceTone(d.instruction.viewStance))}>
              {d.instruction.viewStance || '—'}
            </p>
            {d.instruction.shortTermNote && (
              <p className="mt-2 text-xs leading-5 text-muted-foreground">{d.instruction.shortTermNote}</p>
            )}
          </section>
          <section className="panel h-full p-5" aria-label={t('dec.actionAria')}>
            <div className="border-b border-border/50 pb-2.5">
              <span className="micro-label">{t('dec.actionTitle')}</span>
            </div>
            <p className={cn('mt-3 text-2xl font-bold tracking-tight', actionTone(d.instruction.action))}>
              {d.instruction.action || '—'}
            </p>
            {d.instruction.positionScope && (
              <p className="mt-2 text-xs leading-5 text-muted-foreground">{d.instruction.positionScope}</p>
            )}
            {Array.isArray(d.instruction.triggers) && d.instruction.triggers.length > 0 && (
              <ul className="mt-3 space-y-1.5 border-t border-border/50 pt-3">
                {d.instruction.triggers.map((tr, i) => (
                  <li key={i} className="flex gap-1.5 text-xs leading-5 text-foreground/85">
                    <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <span>{tr}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* 8. 较上次研究（prevDecision 缺失时隐藏） */}
      {prevDecision && (
        <section className="panel-flat flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3" aria-label={t('dec.prevAria')}>
          <span className="micro-label">{t('dec.prevTitle')}</span>
          <span className="flex items-baseline gap-1.5">
            <span className="text-xs text-muted-foreground">{t('dec.prevScoreDiff')}</span>
            <span
              className={cn(
                'num text-sm font-bold',
                scoreDiff != null && scoreDiff > 0 && 'text-bull',
                scoreDiff != null && scoreDiff < 0 && 'text-bear',
                (scoreDiff == null || scoreDiff === 0) && 'text-muted-foreground',
              )}
            >
              {scoreDiff == null ? '—' : `${scoreDiff > 0 ? '+' : scoreDiff < 0 ? '−' : '±'}${Math.abs(scoreDiff)}`}
            </span>
          </span>
          <span className="flex items-baseline gap-1.5">
            <span className="text-xs text-muted-foreground">{t('dec.prevRating')}</span>
            <span className="num text-sm font-semibold text-muted-foreground">{prevDecision.rating ?? '—'}</span>
            <ArrowRight className="size-3.5 self-center text-muted-foreground/60" aria-hidden />
            <span className={cn('num text-sm font-bold', tone.text)}>{d.rating}</span>
          </span>
          <span className="num text-xs text-muted-foreground/60">{t('dec.prevAt', { time: fmtDateTime(prevDecision.createdAt) })}</span>
        </section>
      )}

      {/* 9a. 核心逻辑 vs 主要风险 */}
      {(keyLogic.length > 0 || keyRisks.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {keyLogic.length > 0 && (
            <section className="panel h-full p-5" aria-label={t('dec.logicAria')}>
              <span className="micro-label text-bull">{t('dec.keyLogic')}</span>
              <ol className="mt-3 space-y-2.5">
                {keyLogic.map((k, i) => (
                  <li key={i} className="flex gap-3 text-[13px] leading-6">
                    <span className="num shrink-0 pt-0.5 text-xs font-bold text-bull">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span>{k}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {keyRisks.length > 0 && (
            <section className="panel h-full p-5" aria-label={t('dec.risksAria')}>
              <span className="micro-label text-risk">{t('dec.keyRisks')}</span>
              <ul className="mt-3 space-y-2.5">
                {keyRisks.map((r, i) => (
                  <li key={i} className="flex gap-2.5 text-[13px] leading-6">
                    <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-risk" aria-hidden />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* 9b. 投资逻辑树 */}
      {thesis.length > 0 && (
        <section className="panel p-5" aria-label={t('dec.thesisAria')}>
          <span className="micro-label flex items-center gap-2">
            <GitBranch className="size-3.5 text-primary" aria-hidden />
            {t('dec.thesis')}
          </span>
          <div className="relative mt-4 space-y-5 ps-6">
            <span className="absolute bottom-3 start-[7px] top-3 w-px bg-primary/25" aria-hidden />
            {thesis.map((node, i) => (
              <div key={i} className="relative">
                <span className="absolute -start-6 top-1.5 size-2.5 rounded-full bg-primary ring-4 ring-background" aria-hidden />
                <h4 className="text-sm font-semibold">
                  <span className="num me-2 text-xs text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                  {node.title}
                </h4>
                {node.points?.length > 0 && (
                  <ul className="mt-1 space-y-1 border-s border-border/60 ps-4">
                    {node.points.map((p, j) => (
                      <li key={j} className="flex gap-2 text-[13px] leading-5 text-muted-foreground">
                        <span className="shrink-0 text-primary" aria-hidden>
                          ·
                        </span>
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 9c. 免责 */}
      <Alert className="panel-flat border-border/70 bg-transparent">
        <Info className="size-4" aria-hidden />
        <AlertDescription className="text-xs leading-5 text-muted-foreground">
          {t('dec.disclaimer')}
        </AlertDescription>
      </Alert>

      {/* 10. 时间口径（研究时点 / 快照 / 报告生成）：三个时点统一北京时间呈现，直接可比 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1" aria-label={t('dec.timeAria')}>
        <span className="micro-label">{t('dec.timeBasis')}</span>
        <span className="num text-xs text-muted-foreground/60">
          {t('dec.timeBasisLine', {
            asOf: fmtDateTime(d.asOf),
            snapshot: d.snapshotId ?? '—',
            generated: fmtDateTime(d.reportGeneratedAt ?? d.createdAt),
          })}
        </span>
      </div>
    </div>
  )
}
