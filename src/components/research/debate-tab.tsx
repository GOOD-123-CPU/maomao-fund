'use client'

// 投资辩论 Tab — INVESTMENT DEBATE · 多空辩论厅
// 默认先展示三段摘要（分歧 / 已达成共识 / 仍需补证，§5.3.3），由 DebateMessage 的
// stance/phase/structuredJson 聚合；争议裁定台账收入 Collapsible 展开区并支持
// 轮次 / 阶段 / 发言方 / 裁定类型筛选（§5.3.3）。
// 「已被推翻」改为「对方提出反驳」（§5.3.4）：仅描述对方角色的判断；
// 只有独立复核确认后才能标为「核验不成立」，辩论层不使用该表述。
// 双栏对峙（bull 左绿光晕 / bear 右红光晕）+ 居中窄卡（仲裁/风控）+ ROUND 回合时间线 + 冲突警示带
// 角色头像一律几何单色 SVG 徽章（GeoBadge），禁 emoji

import { Fragment, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Check,
  ChevronDown,
  Gavel,
  GitBranch,
  HelpCircle,
  Plus,
  Scale,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Undo2,
  Zap,
} from 'lucide-react'
import type { DebateDTO } from '@/lib/types'
import { GeoBadge, ModelChip, TerminalWait } from '@/components/research/bits'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

/** 轮次语义（P1-03）：R1 主张 → R2 质证 → R3 补证 → R4 观点更新；R5/R6 为仲裁与风控窄卡 */
const PHASE_TAG_KEYS: Record<DebateDTO['phase'], 'db.phaseOpening' | 'db.phaseRebuttal' | 'db.phaseCrossexam' | 'db.phaseClosing' | 'db.phaseConflict' | 'db.phaseRisk'> = {
  opening: 'db.phaseOpening',
  rebuttal: 'db.phaseRebuttal',
  crossexam: 'db.phaseCrossexam',
  closing: 'db.phaseClosing',
  conflict: 'db.phaseConflict',
  risk: 'db.phaseRisk',
}

interface Segment {
  key: string
  kind: 'pair' | 'flow'
  round: number
  phase: DebateDTO['phase']
  bull: DebateDTO[]
  bear: DebateDTO[]
  flow: DebateDTO[]
}

/** 回合分组：折叠 UI 以回合为单位聚合段落（纯渲染派生，不改 buildSegments 数据逻辑） */
interface RoundGroup {
  round: number
  phase: DebateDTO['phase']
  pairSegments: Segment[]
  flowSegments: Segment[]
  count: number
  hasConflict: boolean
}

/** 折叠 UI 状态：applied=默认策略已套用；prevMax=上次渲染的最大 round（守卫比较用）；collapsed=折叠回合集合 */
interface FoldState {
  applied: boolean
  prevMax: number | null
  collapsed: Set<number>
}

/**
 * 将连续同 (round, phase) 的消息分段；bull/bear 入双栏，其余全宽。
 * 数据边界：pair 段已含 bull/bear 后再遇 neutral/risk → 先落盘 pair 段、再新开 flow 段；
 * 对称地，flow 段已含消息后再遇 bull/bear → 新开 pair 段。保证每段内消息同质，
 * 此前「同段先 bull/bear 后 neutral 会让双栏消息永远不可渲染」的缺陷在此消除（渲染分支不变）。
 */
function buildSegments(sorted: DebateDTO[]): Segment[] {
  const segments: Segment[] = []
  let cur: Segment | null = null
  for (const msg of sorted) {
    const paired = msg.stance === 'bull' || msg.stance === 'bear'
    if (!cur || cur.round !== msg.round || cur.phase !== msg.phase) {
      cur = { key: `${msg.round}-${msg.phase}-${segments.length}`, kind: paired ? 'pair' : 'flow', round: msg.round, phase: msg.phase, bull: [], bear: [], flow: [] }
      segments.push(cur)
    } else if (cur.kind === 'pair' && !paired && (cur.bull.length > 0 || cur.bear.length > 0)) {
      // 先落盘已填充的 pair 段，再为 neutral / risk 新开 flow 段
      cur = { key: `${msg.round}-${msg.phase}-${segments.length}`, kind: 'flow', round: msg.round, phase: msg.phase, bull: [], bear: [], flow: [] }
      segments.push(cur)
    } else if (cur.kind === 'flow' && paired && cur.flow.length > 0) {
      // 对称边界：flow 段已填充后再遇 bull/bear → 新开 pair 段
      cur = { key: `${msg.round}-${msg.phase}-${segments.length}`, kind: 'pair', round: msg.round, phase: msg.phase, bull: [], bear: [], flow: [] }
      segments.push(cur)
    }
    if (msg.stance === 'bull') cur.bull.push(msg)
    else if (msg.stance === 'bear') cur.bear.push(msg)
    else {
      // neutral / risk 消息居中窄卡展示；该段不再混入双栏
      cur.kind = 'flow'
      cur.flow.push(msg)
    }
  }
  return segments
}

function flowBadgeKind(msg: DebateDTO): 'risk' | 'conflict' | 'neutral' {
  if (msg.stance === 'risk') return 'risk'
  if (msg.speakerKey === 'conflict' || msg.phase === 'conflict') return 'conflict'
  return 'neutral'
}

/** 发言方方向色（新增证据标签）：bull/bear 用各自方向色；flow 窄卡按 stance 落到 risk/gold。方向永不只靠颜色（均配图标） */
function evidenceTagCls(side: 'bull' | 'bear' | 'flow', stance: DebateDTO['stance']): string {
  if (side === 'bull') return 'border-bull/30 text-bull'
  if (side === 'bear') return 'border-bear/30 text-bear'
  if (stance === 'risk') return 'border-risk/30 text-risk'
  return 'border-pending/30 text-pending'
}

const STRUCTURED_TAG_BASE =
  'inline-flex max-w-full items-start gap-1 rounded border bg-transparent px-1.5 py-0.5 text-xs leading-4'

/**
 * 结构化裁定标签区（P1-03 去重）：content 下方展示本轮增量记录 —
 * 新增证据（方向色）/ 对方提出反驳 / 认可 / 未决 / 观点更新，紧凑 flex-wrap，不喧宾夺主。
 * 「对方提出反驳」仅为对方角色的判断（§5.3.4）；「核验不成立」表述保留给独立复核确认后的引用状态。
 */
function StructuredTags({ msg, side }: { msg: DebateDTO; side: 'bull' | 'bear' | 'flow' }) {
  const { t } = useI18n()
  const s = msg.structured
  if (!s) return null
  const evCls = evidenceTagCls(side, msg.stance)
  const hasTagGroup =
    s.newEvidence.length > 0 || s.overturnedClaims.length > 0 || s.acceptedClaims.length > 0 || s.unresolved.length > 0
  if (!hasTagGroup && !s.positionUpdate) return null
  return (
    <div className="mt-2 space-y-1.5 border-t border-border/40 pt-2">
      {hasTagGroup && (
        <div className="flex flex-wrap gap-1.5" aria-label={t('db.tagsAria')}>
          {s.newEvidence.map((e, i) => (
            <span key={`ev-${i}`} className={cn(STRUCTURED_TAG_BASE, evCls)} title={t('db.tagNewEvidence')}>
              <Plus className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">{e}</span>
            </span>
          ))}
          {s.overturnedClaims.map((c, i) => (
            <span key={`ov-${i}`} className={cn(STRUCTURED_TAG_BASE, 'border-border text-foreground/80')} title={t('db.tagRebutted')}>
              <Undo2 className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                <span className="font-semibold">{t('db.tagRebutted')}</span> · {c}
              </span>
            </span>
          ))}
          {s.acceptedClaims.map((c, i) => (
            <span key={`ac-${i}`} className={cn(STRUCTURED_TAG_BASE, 'border-success/30 text-success')} title={t('db.tagAccepted')}>
              <Check className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                <span className="font-semibold">{t('db.tagAccepted')}</span> · {c}
              </span>
            </span>
          ))}
          {s.unresolved.map((c, i) => (
            <span key={`un-${i}`} className={cn(STRUCTURED_TAG_BASE, 'border-pending/40 text-pending')} title={t('db.tagUnresolved')}>
              <HelpCircle className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">
                <span className="font-semibold">{t('db.tagUnresolved')}</span> · {c}
              </span>
            </span>
          ))}
        </div>
      )}
      {s.positionUpdate && (
        <p className="flex items-start gap-1.5 text-xs italic leading-4 text-foreground/80">
          <GitBranch className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">
            <span className="font-semibold not-italic">{t('db.tagPosition')}</span> · {s.positionUpdate}
          </span>
        </p>
      )}
    </div>
  )
}

function DebateMessage({ msg, side, index }: { msg: DebateDTO; side: 'bull' | 'bear' | 'flow'; index: number }) {
  const { t } = useI18n()
  const fromRight = side === 'bear'
  const badgeKind: 'bull' | 'bear' | 'risk' | 'conflict' | 'neutral' =
    side === 'bull' ? 'bull' : side === 'bear' ? 'bear' : flowBadgeKind(msg)
  return (
    <motion.article
      initial={{ opacity: 0, x: fromRight ? 16 : side === 'bull' ? -16 : 0, y: side === 'flow' ? 8 : 0 }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.2) }}
      className={cn(
        'rounded-lg border-s-2 px-4 py-3',
        side === 'bull' && 'border-s-bull bg-bull/5',
        side === 'bear' && 'border-s-bear bg-bear/5',
        side === 'flow' &&
          (msg.stance === 'risk'
            ? 'mx-auto w-full max-w-2xl border-s-risk bg-risk/5'
            : msg.phase === 'conflict'
              ? 'mx-auto w-full max-w-2xl border-s-pending bg-pending/5'
              : 'mx-auto w-full max-w-2xl border-s-border bg-muted/40'),
      )}
    >
      <header className="mb-1.5 flex items-center gap-2">
        <GeoBadge kind={badgeKind} className="size-7" />
        <span className="text-[13px] font-bold">{msg.speakerName}</span>
        {side === 'bull' && (
          <span className="inline-flex shrink-0 items-center rounded-md border border-bull/40 px-1.5 py-0.5 text-xs font-medium text-bull">{t('db.sideBull')}</span>
        )}
        {side === 'bear' && (
          <span className="inline-flex shrink-0 items-center rounded-md border border-bear/40 px-1.5 py-0.5 text-xs font-medium text-bear">{t('db.sideBear')}</span>
        )}
        <span className="micro-label rounded bg-muted/60 px-1.5 py-0.5 text-xs">{t(PHASE_TAG_KEYS[msg.phase])}</span>
        <ModelChip model={t('ag.modelSeat')} tone="gold" className="hidden sm:inline-flex" />
        <span className="num ms-auto shrink-0 text-xs text-muted-foreground/60">
          R{String(msg.round).padStart(2, '0')}
        </span>
      </header>
      <p className="whitespace-pre-wrap text-[13px] leading-6 text-foreground/90">{msg.content}</p>
      <StructuredTags msg={msg} side={side} />
    </motion.article>
  )
}

/**
 * 回合分隔条 → 可点击折叠开关：横线 + ROUND 居中标签 + 消息数徽章 + 旋转 chevron。
 * 纯窄卡回合（风控/裁决等，无双栏对峙）无可折叠内容，退化为静态分隔条。
 */
function RoundSeparator({
  round,
  phase,
  count,
  collapsible,
  collapsed,
  onToggle,
  controlsId,
}: {
  round: number
  phase: DebateDTO['phase']
  count: number
  collapsible: boolean
  collapsed: boolean
  onToggle: () => void
  controlsId: string
}) {
  const { t } = useI18n()
  const label = t('db.roundTag', { round: String(round).padStart(2, '0'), phase: t(PHASE_TAG_KEYS[phase]) })
  if (!collapsible) {
    return (
      <div className="flex items-center gap-3" role="separator" aria-label={t('db.roundSeparator', { round, phase: t(PHASE_TAG_KEYS[phase]) })}>
        <span className="h-px flex-1 bg-border/80" aria-hidden />
        <span className="num rounded border border-border/70 bg-muted/50 px-2 py-0.5 text-xs font-bold tracking-[0.2em] text-muted-foreground">
          {label}
        </span>
        <span className="num rounded border border-border/60 px-1.5 py-0.5 text-xs text-muted-foreground/70">{t('db.roundCount', { count })}</span>
        <span className="h-px flex-1 bg-border/80" aria-hidden />
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-controls={controlsId}
      className="group flex w-full cursor-pointer items-center gap-3 rounded-sm py-1 text-left transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60 motion-reduce:transition-none"
    >
      <span className="h-px flex-1 bg-border/80 transition-colors group-hover:bg-foreground/30 motion-reduce:transition-none" aria-hidden />
      <span className="num rounded border border-border/70 bg-muted/50 px-2 py-0.5 text-xs font-bold tracking-[0.2em] text-muted-foreground transition-colors group-hover:border-border group-hover:text-foreground motion-reduce:transition-none">
        {label}
      </span>
      <span className="num rounded border border-border/60 bg-muted/30 px-1.5 py-0.5 text-xs text-muted-foreground/80 transition-colors group-hover:text-foreground/90 motion-reduce:transition-none">
        {t('db.roundCount', { count })}
      </span>
      <ChevronDown
        className={cn(
          'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground motion-reduce:transition-none',
          collapsed && '-rotate-90',
        )}
        aria-hidden
      />
      <span className="h-px flex-1 bg-border/80 transition-colors group-hover:bg-foreground/30 motion-reduce:transition-none" aria-hidden />
    </button>
  )
}

/** 双栏对峙段（bull 左 / bear 右）：受回合折叠控制；打字气泡只出现在全局最后一段 */
function PairSegment({ seg, isLast, typingSide }: { seg: Segment; isLast: boolean; typingSide: 'bull' | 'bear' | null }) {
  if (seg.kind !== 'pair') return null
  return (
    <div className="grid gap-4 md:grid-cols-2 md:gap-8">
      <div className="space-y-3">
        {seg.bull.map((msg, i) => (
          <DebateMessage key={msg.id} msg={msg} side="bull" index={i} />
        ))}
        {typingSide === 'bull' && isLast && <TypingBubble side="bull" />}
      </div>
      <div className="space-y-3">
        {seg.bear.map((msg, i) => (
          <DebateMessage key={msg.id} msg={msg} side="bear" index={i} />
        ))}
        {typingSide === 'bear' && isLast && <TypingBubble side="bear" />}
      </div>
    </div>
  )
}

/** 居中窄卡段（仲裁/风控/裁决等 neutral 消息）：始终展开，不受回合折叠影响 */
function FlowSegment({ seg }: { seg: Segment }) {
  if (seg.kind !== 'flow') return null
  return (
    <div className="space-y-3">
      {seg.flow.map((msg, i) => (
        <DebateMessage key={msg.id} msg={msg} side="flow" index={i} />
      ))}
    </div>
  )
}

// ---------- 三段辩论摘要（§5.3.3，REPORT-01 摘要优先） ----------
// 分歧 = 被对方提出反驳的主张；已达成共识 = 被明确认可的主张；仍需补证 = 未决争议。
// 全部来自 structuredJson 聚合，缺结构化数据（旧会话）时如实说明，不猜测。

function dedupeClaims(items: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const s of items) {
    const key = s.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out
}

function SummarySegment({
  title,
  note,
  tone,
  items,
  icon,
}: {
  title: string
  note: string
  tone: string
  items: string[]
  icon: React.ReactNode
}) {
  const { t } = useI18n()
  const top = items.slice(0, 3)
  const rest = items.length - top.length
  return (
    <div className="min-w-0">
      <p className={cn('micro-label flex items-center gap-1.5 text-xs', tone)}>
        {icon}
        {title}
        <span className="num rounded border border-border/60 bg-muted/40 px-1 py-px text-muted-foreground">{items.length}</span>
      </p>
      <p className="mt-0.5 text-xs leading-4 text-subtle">{note}</p>
      {items.length === 0 ? (
        <p className="mt-1.5 text-xs text-muted-foreground/70">{t('ov.notProvided')}</p>
      ) : (
        <>
          <ul className="mt-1.5 space-y-1.5">
            {top.map((c, i) => (
              <li key={i} className="flex items-start gap-1.5 text-[13px] leading-5 text-foreground/85">
                <span className={cn('mt-[7px] size-1.5 shrink-0 rounded-full', tone.replace('text-', 'bg-'))} aria-hidden />
                <span className="min-w-0 [overflow-wrap:anywhere]">{c}</span>
              </li>
            ))}
          </ul>
          {rest > 0 && (
            <p className="num mt-1 text-xs text-muted-foreground/70">{t('db.summaryMore', { count: rest })}</p>
          )}
        </>
      )}
    </div>
  )
}

function DebateSummary({ debates }: { debates: DebateDTO[] }) {
  const { t } = useI18n()
  const structuredMsgs = useMemo(() => debates.filter((m) => m.structured), [debates])
  const disputes = useMemo(() => dedupeClaims(structuredMsgs.flatMap((m) => m.structured?.overturnedClaims ?? [])), [structuredMsgs])
  const consensus = useMemo(() => dedupeClaims(structuredMsgs.flatMap((m) => m.structured?.acceptedClaims ?? [])), [structuredMsgs])
  const openItems = useMemo(() => dedupeClaims(structuredMsgs.flatMap((m) => m.structured?.unresolved ?? [])), [structuredMsgs])

  return (
    <section className="panel p-5" aria-label={t('db.summaryTitle')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
        <span className="micro-label text-foreground/80">{t('db.summaryTitle')}</span>
        <span className="text-xs leading-4 text-subtle">{t('db.summaryNote')}</span>
      </div>
      {structuredMsgs.length === 0 ? (
        <p className="text-xs leading-5 text-muted-foreground">{t('db.summaryUnavailable')}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          <SummarySegment
            title={t('db.summaryDispute')}
            note={t('db.summaryDisputeNote')}
            tone="text-bear"
            items={disputes}
            icon={<Undo2 className="size-3 shrink-0" aria-hidden />}
          />
          <SummarySegment
            title={t('db.summaryConsensus')}
            note={t('db.summaryConsensusNote')}
            tone="text-verified"
            items={consensus}
            icon={<Check className="size-3 shrink-0" aria-hidden />}
          />
          <SummarySegment
            title={t('db.summaryOpen')}
            note={t('db.summaryOpenNote')}
            tone="text-pending"
            items={openItems}
            icon={<HelpCircle className="size-3 shrink-0" aria-hidden />}
          />
        </div>
      )}
    </section>
  )
}

// ---------- 争议裁定总表（DISPUTE LEDGER，P1-03 + §5.3.3 展开区 + 筛选） ----------
// structured.overturnedClaims / acceptedClaims 语义为「本发言方对对方主张提出反驳/认可」，
// 因此主张提出方 = 本轮对方：bull 行的主张来自 bear，反之亦然。
// 「已被推翻」一律表述为「对方提出反驳」（§5.3.4）；「核验不成立」仅用于独立复核确认后的引用状态。

type LedgerKind = 'overturn' | 'accept' | 'unresolved' | 'position'

interface LedgerRow {
  key: string
  round: number
  phase: DebateDTO['phase']
  kind: LedgerKind
  claim: string
  /** 主张提出方（仅对方提出反驳/认可行有；未决与观点更新行为 null） */
  owner: string | null
  /** 裁定方（未决行无 → 渲染「—」） */
  arbiter: string | null
  stance: DebateDTO['stance']
}

/** 推导对方发言方：优先同回合对手，退而取全场同立场者，最终退化为确定性立场称谓（非虚构） */
function opponentOf(msg: DebateDTO, sorted: DebateDTO[]): string | null {
  const target = msg.stance === 'bull' ? 'bear' : msg.stance === 'bear' ? 'bull' : null
  if (!target) return null
  const opp = sorted.find((m) => m.round === msg.round && m.stance === target) ?? sorted.find((m) => m.stance === target)
  return opp?.speakerName ?? (target === 'bull' ? '多方' : '空方')
}

/** 聚合全部 structured 非空的 debates → 四类裁定行（按轮次序，即 sorted 的 round→createdAt 序） */
function buildLedgerRows(sorted: DebateDTO[]): LedgerRow[] {
  const rows: LedgerRow[] = []
  for (const msg of sorted) {
    const s = msg.structured
    if (!s) continue
    const owner = opponentOf(msg, sorted)
    s.overturnedClaims.forEach((claim, i) =>
      rows.push({ key: `${msg.id}-ov-${i}`, round: msg.round, phase: msg.phase, kind: 'overturn', claim, owner, arbiter: msg.speakerName, stance: msg.stance }),
    )
    s.acceptedClaims.forEach((claim, i) =>
      rows.push({ key: `${msg.id}-ac-${i}`, round: msg.round, phase: msg.phase, kind: 'accept', claim, owner, arbiter: msg.speakerName, stance: msg.stance }),
    )
    s.unresolved.forEach((claim, i) =>
      rows.push({ key: `${msg.id}-un-${i}`, round: msg.round, phase: msg.phase, kind: 'unresolved', claim, owner: null, arbiter: null, stance: msg.stance }),
    )
    if (s.positionUpdate)
      rows.push({
        key: `${msg.id}-pu`,
        round: msg.round,
        phase: msg.phase,
        kind: 'position',
        claim: s.positionUpdate,
        owner: null,
        arbiter: msg.speakerName,
        stance: msg.stance,
      })
  }
  return rows
}

const VERDICT_KEYS: Record<LedgerKind, 'db.verdictRebutted' | 'db.verdictAccepted' | 'db.verdictUnresolved' | 'db.verdictPosition'> = {
  overturn: 'db.verdictRebutted',
  accept: 'db.verdictAccepted',
  unresolved: 'db.verdictUnresolved',
  position: 'db.verdictPosition',
}

function ledgerChip(row: LedgerRow): { label: string; cls: string } {
  switch (row.kind) {
    case 'overturn':
      return { label: 'rebutted', cls: 'border-border text-foreground/80' }
    case 'accept':
      return { label: 'accept', cls: 'border-success/40 text-success' }
    case 'unresolved':
      return { label: 'unresolved', cls: 'border-pending/40 text-pending' }
    case 'position':
      return {
        label: 'position',
        cls:
          row.stance === 'bull'
            ? 'border-bull/30 text-bull'
            : row.stance === 'bear'
              ? 'border-bear/30 text-bear'
              : 'border-border text-foreground/80',
      }
  }
}

const STANCE_KEYS: Record<DebateDTO['stance'], 'db.stanceBull' | 'db.stanceBear' | 'db.stanceNeutral' | 'db.stanceRisk'> = {
  bull: 'db.stanceBull',
  bear: 'db.stanceBear',
  neutral: 'db.stanceNeutral',
  risk: 'db.stanceRisk',
}

const PHASE_OPT_KEYS: Record<DebateDTO['phase'], 'db.phaseOptOpening' | 'db.phaseOptRebuttal' | 'db.phaseOptCrossexam' | 'db.phaseOptClosing' | 'db.phaseOptConflict' | 'db.phaseOptRisk'> = {
  opening: 'db.phaseOptOpening',
  rebuttal: 'db.phaseOptRebuttal',
  crossexam: 'db.phaseOptCrossexam',
  closing: 'db.phaseOptClosing',
  conflict: 'db.phaseOptConflict',
  risk: 'db.phaseOptRisk',
}

function LedgerFilter({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={label}
        className="h-11 min-h-11 w-auto min-w-[9rem] gap-1.5 border-border/70 bg-transparent text-xs"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className="text-xs">
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** 争议裁定总表面板：收入 Collapsible 展开区（默认收起）+ 轮次/阶段/发言方/裁定类型筛选 + 尾行统计 */
function DisputeLedger({ rows }: { rows: LedgerRow[] }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [roundFilter, setRoundFilter] = useState('all')
  const [phaseFilter, setPhaseFilter] = useState('all')
  const [stanceFilter, setStanceFilter] = useState('all')
  const [verdictFilter, setVerdictFilter] = useState('all')

  const rounds = useMemo(() => [...new Set(rows.map((r) => r.round))].sort((a, b) => a - b), [rows])
  const phases = useMemo(() => [...new Set(rows.map((r) => r.phase))], [rows])
  const stances = useMemo(() => [...new Set(rows.map((r) => r.stance))], [rows])

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (roundFilter !== 'all' && r.round !== Number(roundFilter)) return false
        if (phaseFilter !== 'all' && r.phase !== phaseFilter) return false
        if (stanceFilter !== 'all' && r.stance !== stanceFilter) return false
        if (verdictFilter !== 'all' && r.kind !== verdictFilter) return false
        return true
      }),
    [rows, roundFilter, phaseFilter, stanceFilter, verdictFilter],
  )

  const hasFilter = roundFilter !== 'all' || phaseFilter !== 'all' || stanceFilter !== 'all' || verdictFilter !== 'all'
  const overturnCount = rows.filter((r) => r.kind === 'overturn').length
  const acceptCount = rows.filter((r) => r.kind === 'accept').length
  const unresolvedCount = rows.filter((r) => r.kind === 'unresolved').length
  const positionCount = rows.filter((r) => r.kind === 'position').length

  const clearFilters = () => {
    setRoundFilter('all')
    setPhaseFilter('all')
    setStanceFilter('all')
    setVerdictFilter('all')
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="panel px-4 py-4 sm:px-6">
      <CollapsibleTrigger
        aria-label={t('db.ledgerOpenAria')}
        className="group flex w-full flex-wrap items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
      >
        <Scale className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="micro-label text-foreground/80">{t('db.ledgerTitle')}</span>
        <span className="num rounded border border-border/60 bg-muted/30 px-1.5 py-0.5 text-xs text-muted-foreground/80">
          {t('db.ledgerCount', { count: rows.length })}
        </span>
        <span className="micro-label ms-auto inline-flex min-h-11 items-center gap-1.5 text-muted-foreground transition-colors group-hover:text-foreground">
          {open ? t('db.ledgerClose') : t('db.ledgerOpen')}
          <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
        </span>
      </CollapsibleTrigger>

      <CollapsibleContent>
        {/* 筛选行：轮次 / 阶段 / 发言方 / 裁定类型，筛控件均带 aria-label（§5.3.3） */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/40 pt-3">
          <LedgerFilter
            label={t('db.filterRound')}
            value={roundFilter}
            onChange={setRoundFilter}
            options={[
              { value: 'all', label: `${t('db.filterRound')} · ${t('db.filterAll')}` },
              ...rounds.map((r) => ({ value: String(r), label: `R${r}` })),
            ]}
          />
          <LedgerFilter
            label={t('db.filterPhase')}
            value={phaseFilter}
            onChange={setPhaseFilter}
            options={[
              { value: 'all', label: `${t('db.filterPhase')} · ${t('db.filterAll')}` },
              ...phases.map((p) => ({ value: p, label: t(PHASE_OPT_KEYS[p]) })),
            ]}
          />
          <LedgerFilter
            label={t('db.filterStance')}
            value={stanceFilter}
            onChange={setStanceFilter}
            options={[
              { value: 'all', label: `${t('db.filterStance')} · ${t('db.filterAll')}` },
              ...stances.map((s) => ({ value: s, label: t(STANCE_KEYS[s]) })),
            ]}
          />
          <LedgerFilter
            label={t('db.filterVerdict')}
            value={verdictFilter}
            onChange={setVerdictFilter}
            options={[
              { value: 'all', label: `${t('db.filterVerdict')} · ${t('db.filterAll')}` },
              { value: 'overturn', label: t('db.verdictRebutted') },
              { value: 'accept', label: t('db.verdictAccepted') },
              { value: 'unresolved', label: t('db.verdictUnresolved') },
              { value: 'position', label: t('db.verdictPosition') },
            ]}
          />
          {hasFilter && (
            <>
              <span className="num text-xs text-muted-foreground">{t('db.filterResult', { shown: filtered.length, total: rows.length })}</span>
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex min-h-11 items-center rounded border border-border/60 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {t('db.filterClear')}
              </button>
            </>
          )}
        </div>

        {/* 长列表：max-h + 纵向滚动 + sticky 表头（§5.3 长表格规则） */}
        <div className="nice-scroll mt-3 max-h-96 overflow-y-auto">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted">
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-8 bg-transparent px-2 text-xs font-bold tracking-[0.15em] text-muted-foreground">{t('db.colRound')}</TableHead>
                <TableHead className="h-8 bg-transparent px-2 text-xs font-bold tracking-[0.15em] text-muted-foreground">{t('db.colClaim')}</TableHead>
                <TableHead className="h-8 bg-transparent px-2 text-xs font-bold tracking-[0.15em] text-muted-foreground">{t('db.colVerdict')}</TableHead>
                <TableHead className="h-8 bg-transparent px-2 text-xs font-bold tracking-[0.15em] text-muted-foreground">{t('db.colArbiter')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="whitespace-normal px-2 py-4 text-center text-xs text-muted-foreground">
                    {t('ov.notProvided')}
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((row) => {
                  const chip = ledgerChip(row)
                  return (
                    <TableRow key={row.key}>
                      <TableCell className="num whitespace-nowrap px-2 py-1.5 text-xs text-muted-foreground">R{row.round}</TableCell>
                      <TableCell
                        className={cn(
                          'whitespace-normal px-2 py-1.5 text-[12px] leading-5 [overflow-wrap:anywhere]',
                          row.kind === 'overturn' ? 'text-foreground/80' : 'text-foreground/90',
                        )}
                      >
                        {row.owner
                          ? t('db.claimOf', { owner: row.owner, claim: row.claim })
                          : row.kind === 'unresolved'
                            ? t('db.claimQuoted', { claim: row.claim })
                            : row.claim}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-2 py-1.5">
                        <span
                          className={cn(
                            'inline-flex items-center rounded border bg-transparent px-1.5 py-0.5 text-xs leading-4',
                            chip.cls,
                          )}
                        >
                          {t(VERDICT_KEYS[chip.label as LedgerKind])}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-2 py-1.5 text-xs text-muted-foreground">{row.arbiter ?? '—'}</TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        <p className="num mt-2.5 border-t border-border/50 pt-2 text-xs text-muted-foreground">
          {t('db.statLine', { rebutted: overturnCount, accepted: acceptCount, unresolved: unresolvedCount, position: positionCount })}
        </p>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** 旧会话矮卡：无结构化裁定记录时说明不可回填（完整句，不猜测） */
function LedgerLegacyNotice() {
  const { t } = useI18n()
  return (
    <section className="panel px-4 py-3 sm:px-6" aria-label={t('db.ledgerTitle')}>
      <div className="flex items-center gap-2">
        <Scale className="size-3.5 text-muted-foreground" aria-hidden />
        <h3 className="micro-label text-foreground/80">{t('db.ledgerTitle')}</h3>
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{t('db.ledgerLegacy')}</p>
    </section>
  )
}

function ConflictBanner() {
  const { t } = useI18n()
  return (
    <div className="overflow-hidden rounded-lg border border-pending/40" role="alert">
      {/* 顶部警示斜纹带 */}
      <div className="conflict-hazard h-1.5 w-full" aria-hidden />
      <div className="flex items-center gap-3 bg-pending/5 px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-pending/15 text-pending">
          <Zap className="size-4 live-dot" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="micro-label text-pending">{t('db.conflictTitle')}</p>
          <p className="text-[13px] font-semibold text-pending">{t('db.conflictBody')}</p>
        </div>
        <span className="micro-label ms-auto hidden shrink-0 text-pending sm:inline">ARBITRATION</span>
      </div>
    </div>
  )
}

function TypingBubble({ side }: { side: 'bull' | 'bear' }) {
  const { t } = useI18n()
  return (
    <div className={cn('flex', side === 'bear' && 'justify-end')}>
      <div
        className={cn(
          'flex items-center gap-2 rounded-lg border-s-2 px-4 py-3',
          side === 'bull' ? 'border-s-bull bg-bull/5' : 'border-s-bear bg-bear/5',
        )}
        aria-label={t('db.typingAria')}
      >
        <GeoBadge kind={side} className="size-7" />
        <span className={cn('flex gap-1', side === 'bull' ? 'text-bull' : 'text-bear')} aria-hidden>
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
        </span>
        <span className="num text-xs text-muted-foreground">{side === 'bull' ? 'BULL' : 'BEAR'} DRAFTING…</span>
      </div>
    </div>
  )
}

interface DebateTabProps {
  debates: DebateDTO[]
  debating: boolean
}

export function DebateTab({ debates, debating }: DebateTabProps) {
  const { t } = useI18n()
  const sorted = useMemo(
    () =>
      [...debates].sort((a, b) => {
        if (a.round !== b.round) return a.round - b.round
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      }),
    [debates],
  )
  const segments = useMemo(() => buildSegments(sorted), [sorted])
  // 争议裁定总表（P1-03）：仅 structured 非空的消息聚合；空数组 → 旧会话矮卡
  const ledgerRows = useMemo(() => buildLedgerRows(sorted), [sorted])

  // ---- 回合级折叠（渲染派生，不改 buildSegments 数据逻辑）----
  // 按 round 聚合段落：pair 段（双栏对峙）受折叠控制；flow 段（仲裁/风控/裁决窄卡）始终展开
  const roundGroups = useMemo(() => {
    const groups: RoundGroup[] = []
    const byRound = new Map<number, RoundGroup>()
    for (const seg of segments) {
      let g = byRound.get(seg.round)
      if (!g) {
        g = { round: seg.round, phase: seg.phase, pairSegments: [], flowSegments: [], count: 0, hasConflict: false }
        byRound.set(seg.round, g)
        groups.push(g)
      }
      if (seg.kind === 'pair') g.pairSegments.push(seg)
      else g.flowSegments.push(seg)
      g.count += seg.bull.length + seg.bear.length + seg.flow.length
      if (seg.phase === 'conflict') g.hasConflict = true
    }
    return groups
  }, [segments])
  const lastSegmentKey = segments.length > 0 ? segments[segments.length - 1].key : null
  const maxRound = roundGroups.length > 0 ? roundGroups[roundGroups.length - 1].round : 0

  // 惰性初始化：首渲染即有历史数据时直接套用默认折叠（SSR / hydration 首渲染输出一致，避免闪跳）
  const [fold, setFold] = useState<FoldState>(() => {
    if (roundGroups.length === 0) return { applied: false, prevMax: null, collapsed: new Set<number>() }
    const minRound = roundGroups[0].round
    const newestRound = roundGroups[roundGroups.length - 1].round
    return {
      applied: true,
      prevMax: newestRound,
      collapsed: new Set(roundGroups.filter((g) => g.round > minRound).map((g) => g.round)),
    }
  })

  // 折叠状态与 segments 的同步（React 官方守卫模式：渲染期比较 prev 后条件 setState，
  // 一次额外渲染内收敛、不产生 effect 级联；见 react.dev "You Might Not Need an Effect"）。
  // 默认策略：segments 首次就绪时前 1 个回合（最小 round）展开、其余全部折叠；
  // 流式追加的新最大回合自动展开（最新对峙保持可见）；回合数倒退视为会话更换、重套默认；清空则重置
  if (roundGroups.length === 0) {
    if (fold.applied || fold.prevMax !== null) {
      setFold({ applied: false, prevMax: null, collapsed: new Set() })
    }
  } else {
    const minRound = roundGroups[0].round
    const newestRound = roundGroups[roundGroups.length - 1].round
    if (!fold.applied || fold.prevMax !== newestRound) {
      let collapsed = fold.collapsed
      if (!fold.applied || (fold.prevMax !== null && newestRound < fold.prevMax)) {
        collapsed = new Set(roundGroups.filter((g) => g.round > minRound).map((g) => g.round))
      } else if (fold.collapsed.has(newestRound)) {
        collapsed = new Set([...fold.collapsed].filter((r) => r !== newestRound))
      }
      setFold({ applied: true, prevMax: newestRound, collapsed })
    }
  }

  const toggleRound = (round: number) => {
    setFold((s) => {
      const collapsed = new Set(s.collapsed)
      if (collapsed.has(round)) collapsed.delete(round)
      else collapsed.add(round)
      return { ...s, collapsed }
    })
  }
  const hasCollapsed = fold.collapsed.size > 0
  const toggleAll = () => {
    setFold((s) => {
      if (s.collapsed.size > 0) {
        return { ...s, collapsed: new Set<number>() }
      }
      // 收起至最新：仅保留最新回合展开（纯窄卡回合无可折叠内容，不参与）
      return {
        ...s,
        collapsed: new Set(roundGroups.filter((g) => g.pairSegments.length > 0 && g.round !== maxRound).map((g) => g.round)),
      }
    })
  }

  // 打字指示：推断下一个发言方（最后一条是 bull → bear 起草，反之类）
  const lastMsg = sorted.length > 0 ? sorted[sorted.length - 1] : null
  const typingSide: 'bull' | 'bear' | null =
    debating && lastMsg
      ? lastMsg.stance === 'bull'
        ? 'bear'
        : lastMsg.stance === 'bear'
          ? 'bull'
          : null
      : debating && !lastMsg
        ? 'bull'
        : null
  const hasConflict = segments.some((s) => s.phase === 'conflict')
  const bullCount = sorted.filter((m) => m.stance === 'bull').length
  const bearCount = sorted.filter((m) => m.stance === 'bear').length

  return (
    <div className="space-y-4">
      {/* 辩论厅标头 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="micro-label flex items-center gap-2 text-foreground/80">
          <Gavel className="size-3.5 text-muted-foreground" aria-hidden />
          {t('db.title')}
        </h2>
        <div className="flex items-center gap-3">
          <span className="micro-label flex items-center gap-1.5 text-bull">
            <TrendingUp className="size-3" aria-hidden /> {t('db.bullTag')}
            <span className="num text-xs text-bull/70">×{bullCount}</span>
          </span>
          <span className="num text-xs text-muted-foreground/60">VS</span>
          <span className="micro-label flex items-center gap-1.5 text-bear">
            <span className="num text-xs text-bear/70">×{bearCount}</span>
            {t('db.bearTag')} <TrendingDown className="size-3" aria-hidden />
          </span>
        </div>
      </div>

      {/* 三段辩论摘要（§5.3.3）：分歧 / 已达成共识 / 仍需补证，默认首屏 */}
      {debates.length > 0 && <DebateSummary debates={sorted} />}

      {/* 争议裁定总表：收入展开区（默认收起，§5.3.3）；旧会话全部无 structured → 矮卡提示 */}
      {debates.length > 0 && (ledgerRows.length > 0 ? <DisputeLedger rows={ledgerRows} /> : <LedgerLegacyNotice />)}

      {/* 辩论厅舞台 */}
      <div className="panel relative overflow-hidden px-4 py-5 sm:px-6">
        <div className="chamber-bull-side pointer-events-none absolute inset-y-0 left-0 w-1/2" aria-hidden />
        <div className="chamber-bear-side pointer-events-none absolute inset-y-0 right-0 w-1/2" aria-hidden />
        <div className="pointer-events-none absolute inset-y-4 left-1/2 hidden w-px bg-border/70 md:block" aria-hidden />

        {sorted.length === 0 ? (
          debating ? (
            <div className="relative mx-auto max-w-md">
              <TerminalWait label={t('db.preparing')} model={t('ag.modelSeat')} tone="gold" />
              <div className="mt-4 space-y-3" aria-hidden>
                <Skeleton className="h-16 rounded-lg" />
                <div className="ms-auto w-5/6">
                  <Skeleton className="h-14 rounded-lg" />
                </div>
              </div>
            </div>
          ) : (
            <p className="relative py-10 text-center text-sm text-muted-foreground">{t('db.empty')}</p>
          )
        ) : (
          <div className="relative space-y-5">
            {/* 回合折叠总开关：展开全部 ⇄ 收起至最新 */}
            <div className="relative flex justify-end">
              <button
                type="button"
                onClick={toggleAll}
                aria-label={hasCollapsed ? t('db.expandAllAria') : t('db.collapseLatestAria')}
                className="micro-label inline-flex min-h-11 cursor-pointer items-center border border-border/60 px-2.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60 motion-reduce:transition-none"
              >
                {hasCollapsed ? t('db.expandAll') : t('db.collapseToLatest')}
                <span className="num ms-1.5" aria-hidden>
                  {hasCollapsed ? '▾' : '◂'}
                </span>
              </button>
            </div>

            {roundGroups.map((group) => {
              const collapsed = fold.collapsed.has(group.round)
              const collapsible = group.pairSegments.length > 0
              return (
                <Fragment key={`round-${group.round}`}>
                  <RoundSeparator
                    round={group.round}
                    phase={group.phase}
                    count={group.count}
                    collapsible={collapsible}
                    collapsed={collapsed}
                    onToggle={() => toggleRound(group.round)}
                    controlsId={`debate-round-${group.round}`}
                  />
                  {/* 双栏对峙：grid-rows 折叠动画（reduced-motion 下直接跳变） */}
                  {collapsible && (
                    <div
                      id={`debate-round-${group.round}`}
                      className="grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none"
                      style={{ gridTemplateRows: collapsed ? '0fr' : '1fr' }}
                    >
                      <div className="min-h-0 overflow-hidden" aria-hidden={collapsed}>
                        <div className="space-y-5">
                          {group.pairSegments.map((seg) => (
                            <PairSegment key={seg.key} seg={seg} isLast={seg.key === lastSegmentKey} typingSide={typingSide} />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  {/* 仲裁警示带 + 居中窄卡：始终展开，不受折叠影响 */}
                  {(group.flowSegments.length > 0 || group.hasConflict) && (
                    <div className="space-y-5">
                      {group.hasConflict && <ConflictBanner />}
                      {group.flowSegments.map((seg) => (
                        <FlowSegment key={seg.key} seg={seg} />
                      ))}
                    </div>
                  )}
                </Fragment>
              )
            })}

            {/* 风控审查等待指示 */}
            {debating && typingSide == null && lastMsg && lastMsg.phase !== 'risk' && (
              <div className="flex items-center gap-2 border-t border-border/50 pt-3">
                <ShieldAlert className="size-3.5 text-risk" aria-hidden />
                <span className="num text-xs text-muted-foreground">RISK OFFICER REVIEWING…</span>
                <span className="flex gap-1 text-risk" aria-hidden>
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </span>
              </div>
            )}
          </div>
        )}

        {/* 冲突检测状态脚注 */}
        <div className="mt-4 flex items-center gap-2 border-t border-border/50 pt-2.5">
          <span className={cn('led', hasConflict ? 'text-pending' : debating ? 'text-pending' : 'text-muted-foreground/50')} aria-hidden />
          <span className="num text-xs text-muted-foreground/70">
            {hasConflict
              ? t('db.conflictDone')
              : debating
                ? t('db.conflictMonitoring')
                : t('db.conflictStandby')}
          </span>
          <span className="num ms-auto text-xs text-muted-foreground/50">{t('db.messageCount', { count: sorted.length })}</span>
        </div>
      </div>
    </div>
  )
}
