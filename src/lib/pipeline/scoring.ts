import type {
  ConfidenceBasis,
  DecisionDTO,
  DecisionInstruction,
  DimensionBreakdownRow,
  PublicationGap,
  PublicationStatus,
  RatingType,
  RiskLevelType,
  RiskOverrideRecord,
  RiskPenaltyItem,
  ThesisNode,
  VoteLedgerRow,
  VoteRow,
  VoteType,
} from '@/lib/types'

/**
 * 投资评分系统（PRD 第 7/8/9 节）
 * 所有最终数字均由代码计算，CIO LLM 仅撰写叙述。
 *
 * 可解释性契约（P0-01 / P1-01 / P1-02）：
 * - 每一席位（含弃权/缺席）都进入表决账本，名义权重合计恒为 1.0，可对账至 100%
 * - 每一评分维度输出原始分、权重、有效权重、加权贡献与证据状态
 * - 风控覆盖（评级降级 cap）必须留下 RiskOverrideRecord 审计，不允许静默
 * - 最终评级 vs 表决方向出现背离时，由公式本身解释（65% 维度分 + 35% 表决分），不允许静默矛盾
 */

const DIM_WEIGHTS = {
  fundamental: 0.25,
  valuation: 0.2, // quant.details.valuation
  industry: 0.15,
  macro: 0.1,
  momentum: 0.1, // quant.details.momentum
  sentiment: 0.1,
  risk: 0.1, // risk agent score（风险调整后吸引力）
} as const

const DIM_LABELS: Record<string, string> = {
  fundamental: '基本面',
  valuation: '估值',
  industry: '行业景气',
  macro: '宏观环境',
  momentum: '动量技术面',
  sentiment: '舆情情绪',
  risk: '风险调整后吸引力',
}

const VOTE_WEIGHTS = {
  fundamental: 0.25,
  quant: 0.2,
  industry: 0.15,
  macro: 0.1,
  sentiment: 0.1,
  risk: 0.2,
} as const

export const VOTE_NUM: Record<VoteType, number> = { BUY: 1, HOLD: 0, SELL: -1 }

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}

export function ratingFromScore(score: number): RatingType {
  if (score >= 85) return 'STRONG BUY'
  if (score >= 70) return 'BUY'
  if (score >= 50) return 'HOLD'
  if (score >= 30) return 'SELL'
  return 'STRONG SELL'
}

/** 表决账本席位状态 */
export type SeatVote = VoteType | 'ABSTAIN' | 'ABSENT'

export interface VoteInputSeat {
  key: keyof typeof VOTE_WEIGHTS
  /** BUY/HOLD/SELL=有效票；ABSTAIN/ABSENT=不参与表决（须给 reason） */
  vote: SeatVote
  /** 弃权/缺席原因（已投票时留空） */
  reason?: string
  /** 该席位评分（供账本交叉参考） */
  score?: number | null
}

export interface DimensionMeta {
  label?: string
  source?: string
  evidenceStatus?: DimensionBreakdownRow['evidenceStatus']
}

export interface ScoreInput {
  fundamental: number | null
  valuation: number | null
  industry: number | null
  macro: number | null
  momentum: number | null
  sentiment: number | null
  risk: number | null
  votes: VoteInputSeat[]
  riskPenalty: number
  riskLevel: RiskLevelType
  /** 每个维度的证据状态元信息（用于评分拆解表） */
  dimensionMeta?: Partial<Record<keyof typeof DIM_WEIGHTS, DimensionMeta>>
}

export interface ScoreOutput {
  dimensionScores: Record<string, number | null>
  weightedDimensionScore: number
  voteScore: number
  initialScore: number
  riskPenalty: number
  finalScore: number
  rating: RatingType
  /** 模型评分建议：initialScore（风控覆盖前）对应的评级 */
  modelStance: RatingType
  /** 有效票加权多数方向 */
  voteStance: VoteType
  /** 已投票名义权重合计 0-1（缺席部分=未投/弃权） */
  voteWeightSum: number
  /** 仅有效票的摘要（向后兼容旧 UI） */
  voteSummary: VoteRow[]
  /** 全席位表决账本（含弃权/缺席，权重可对账至 100%） */
  voteLedger: VoteLedgerRow[]
  /** 评分拆解（原始分/权重/有效权重/加权贡献/证据状态） */
  dimensionBreakdown: DimensionBreakdownRow[]
  /** 风控覆盖审计（未触发时 triggered=false） */
  riskOverride: RiskOverrideRecord
}

const VOTE_NAMES: Record<string, string> = {
  fundamental: '基本面分析师',
  industry: '行业分析师',
  macro: '宏观策略分析师',
  quant: '量化分析师',
  sentiment: '舆情分析师',
  risk: '首席风险官',
}

export function computeScore(input: ScoreInput): ScoreOutput {
  // 1) 维度加权分（缺失维度重归一化，绝不按 50 分静默计入）
  const dimensionBreakdown: DimensionBreakdownRow[] = []
  let dim = 0
  let dimW = 0
  for (const [k, w] of Object.entries(DIM_WEIGHTS)) {
    const v = input[k as keyof ScoreInput] as number | null
    const meta = input.dimensionMeta?.[k as keyof typeof DIM_WEIGHTS]
    const present = typeof v === 'number' && Number.isFinite(v)
    if (present) {
      dim += w * v
      dimW += w
    }
    dimensionBreakdown.push({
      dimension: k,
      label: meta?.label ?? DIM_LABELS[k] ?? k,
      rawScore: present ? v : null,
      weight: w,
      effectiveWeight: present ? w : 0,
      contribution: present ? Math.round(w * (v as number) * 10) / 10 : null,
      source: meta?.source ?? (k === 'valuation' || k === 'momentum' ? 'engine:quant' : `agent:${k}`),
      evidenceStatus: present
        ? (meta?.evidenceStatus ?? 'ok')
        : 'missing',
    })
  }
  const dimScore = dimW > 0 ? dim / dimW : 50 // 缺失维度重归一化

  // 2) 投票分（全席位账本：弃权/缺席不入分母，重归一化）
  let voteSum = 0
  let voteW = 0
  const castW = voteSumInitial(input.votes)
  const voteSummary: VoteRow[] = []
  const voteLedger: VoteLedgerRow[] = []
  for (const seat of input.votes) {
    const w = VOTE_WEIGHTS[seat.key as keyof typeof VOTE_WEIGHTS] ?? 0
    if (w <= 0) continue // 未知席位防御性跳过，不污染账本权重对账
    const validVote: VoteType | null =
      seat.vote === 'BUY' || seat.vote === 'HOLD' || seat.vote === 'SELL' ? seat.vote : null
    if (validVote) {
      voteSum += w * VOTE_NUM[validVote]
      voteW += w
      voteSummary.push({ agentKey: seat.key, agentName: VOTE_NAMES[seat.key] ?? seat.key, vote: validVote, weight: w })
    }
    voteLedger.push({
      agentKey: seat.key,
      agentName: VOTE_NAMES[seat.key] ?? seat.key,
      vote: seat.vote,
      nominalWeight: w,
      effectiveWeight: validVote ? w / Math.max(castW, 1e-9) : 0,
      reason: validVote ? '' : (seat.reason ?? '本席未参与本轮表决'),
      score: seat.score ?? null,
    })
  }
  const voteScore = 50 + 28 * (voteW > 0 ? voteSum / voteW : 0)

  // 3) 合成
  const initial = Math.round(clamp(0.65 * dimScore + 0.35 * voteScore, 0, 100))

  // 4) 风险惩罚（Risk-first）
  const penalty = clamp(Math.round(input.riskPenalty), 0, 15)
  let finalScore = clamp(initial - penalty, 0, 100)

  const modelStance = ratingFromScore(initial)
  let rating = ratingFromScore(finalScore)

  // Risk Officer 否决/降级权 —— 必须留下审计记录（P0-01：覆盖不允许静默）
  const riskOverride: RiskOverrideRecord = {
    triggered: false,
    rule: '',
    fromRating: rating,
    toRating: rating,
    fromScore: finalScore,
    toScore: finalScore,
    reason: '未触发覆盖：评级由评分公式直接生成',
  }
  if (input.riskLevel === 'Very High' && (rating === 'BUY' || rating === 'STRONG BUY')) {
    const from = finalScore
    finalScore = Math.min(finalScore, 69)
    rating = 'HOLD'
    riskOverride.triggered = true
    riskOverride.rule = '风险等级 Very High 时，买入类评级强制封顶至 HOLD（最终分 ≤69）'
    riskOverride.fromRating = modelStance
    riskOverride.toRating = rating
    riskOverride.fromScore = from
    riskOverride.toScore = finalScore
    riskOverride.reason = `首席风险官评定风险等级为 Very High（风险惩罚 -${penalty} 分后仍为 ${ratingFromScore(from)}），按风控规则降级为 HOLD，防止高风险标的以买入评级发布。`
  } else if (input.riskLevel === 'High' && rating === 'STRONG BUY') {
    const from = finalScore
    finalScore = Math.min(finalScore, 84)
    rating = 'BUY'
    riskOverride.triggered = true
    riskOverride.rule = '风险等级 High 时，STRONG BUY 强制降级为 BUY（最终分 ≤84）'
    riskOverride.fromRating = modelStance
    riskOverride.toRating = rating
    riskOverride.fromScore = from
    riskOverride.toScore = finalScore
    riskOverride.reason = `首席风险官评定风险等级为 High，按风控规则将 STRONG BUY 降级为 BUY，约束极端乐观评级。`
  }

  return {
    dimensionScores: {
      fundamental: input.fundamental,
      valuation: input.valuation,
      industry: input.industry,
      macro: input.macro,
      momentum: input.momentum,
      sentiment: input.sentiment,
      risk: input.risk,
    },
    weightedDimensionScore: Math.round(dimScore),
    voteScore: Math.round(voteScore),
    initialScore: initial,
    riskPenalty: penalty,
    finalScore,
    rating,
    modelStance,
    voteStance: computeVoteStance(input.votes),
    voteWeightSum: round2(voteW),
    voteSummary,
    voteLedger: renormalizeLedger(voteLedger),
    dimensionBreakdown,
    riskOverride,
  }
}

/** 名义权重合计（恒为 1.0，除非配置变动） */
function voteSumInitial(votes: VoteInputSeat[]): number {
  let total = 0
  for (const seat of votes) {
    const w = VOTE_WEIGHTS[seat.key]
    if (seat.vote === 'BUY' || seat.vote === 'HOLD' || seat.vote === 'SELL') total += w
  }
  return total
}

/** 有效权重重归一化（保证账本可对账至 100%） */
function renormalizeLedger(ledger: VoteLedgerRow[]): VoteLedgerRow[] {
  const total = ledger.reduce((acc, r) => acc + (r.effectiveWeight ?? 0), 0)
  if (total <= 0) return ledger
  return ledger.map((r) => ({
    ...r,
    effectiveWeight: r.effectiveWeight ? Math.round((r.effectiveWeight / total) * 1000) / 1000 : 0,
  }))
}

/** 有效票加权多数方向：加权平均票数 >0.2 → BUY，<-0.2 → SELL，否则 HOLD */
function computeVoteStance(votes: VoteInputSeat[]): VoteType {
  let sum = 0
  let w = 0
  for (const seat of votes) {
    if (seat.vote === 'BUY' || seat.vote === 'HOLD' || seat.vote === 'SELL') {
      sum += VOTE_WEIGHTS[seat.key] * VOTE_NUM[seat.vote]
      w += VOTE_WEIGHTS[seat.key]
    }
  }
  if (w <= 0) return 'HOLD'
  const avg = sum / w
  if (avg > 0.2) return 'BUY'
  if (avg < -0.2) return 'SELL'
  return 'HOLD'
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

/** 仓位建议（PRD 第 9 节）：Confidence × Risk Factor × Rating Base */
export function computePosition(
  rating: RatingType,
  confidence: number,
  riskLevel: RiskLevelType,
): { min: number; max: number } {
  const base: Record<RatingType, [number, number]> = {
    'STRONG BUY': [6, 10],
    BUY: [4, 7],
    HOLD: [1, 3],
    SELL: [0.5, 1.5],
    'STRONG SELL': [0, 0.5],
  }
  const rf: Record<RiskLevelType, number> = { Low: 1, Medium: 0.85, High: 0.6, 'Very High': 0.4 }
  const cf = clamp(confidence, 20, 95) / 100
  const [bmin, bmax] = base[rating]
  const round05 = (x: number) => Math.round(x * 2) / 2
  const min = Math.min(12, Math.max(0, round05(bmin * rf[riskLevel] * cf)))
  const max = Math.min(12, Math.max(min, round05(bmax * rf[riskLevel] * cf)))
  return { min, max }
}

/** 投票一致性 → 置信度调整 */
export function voteUnanimity(votes: VoteType[]): number {
  if (votes.length === 0) return 0.5
  const counts: Record<string, number> = {}
  for (const v of votes) counts[v] = (counts[v] ?? 0) + 1
  const maxShare = Math.max(...Object.values(counts)) / votes.length
  return maxShare
}

export function adjustConfidence(cioConfidence: number, votes: VoteType[]): { value: number; delta: number; unanimity: number } {
  const u = voteUnanimity(votes)
  const delta = u >= 0.8 ? 5 : u >= 0.6 ? 2 : u <= 0.4 ? -6 : 0
  return { value: clamp(Math.round(cioConfidence + delta), 20, 96), delta, unanimity: u }
}

export interface DecisionBuildInput {
  score: ScoreOutput
  confidence: number
  horizon: string
  keyLogic: string[]
  keyRisks: string[]
  thesis: ThesisNode[]
  riskLevel: RiskLevelType
  /** 结论发布状态与缺口（数据门禁 P0-02） */
  publicationStatus?: PublicationStatus
  publicationGaps?: PublicationGap[]
  /** 观点与执行指令分离（P1-04） */
  instruction?: DecisionInstruction | null
  /** 置信度定义与构成（P1-02） */
  confidenceBasis?: ConfidenceBasis | null
  /** 风险扣分分项拆解（P1-01，已对账至总扣分） */
  riskPenaltyItems?: RiskPenaltyItem[] | null
  /** research_as_of / snapshot_id（P0-04） */
  asOf?: string | null
  snapshotId?: string | null
  /** 覆盖理由（decisionOrigin 非 MODEL 时必填） */
  overrideReason?: string | null
}

export function buildDecision(input: DecisionBuildInput): Omit<DecisionDTO, 'id' | 'sessionId' | 'createdAt'> {
  const { min, max } = computePosition(input.score.rating, input.confidence, input.riskLevel)
  const origin: DecisionDTO['decisionOrigin'] = input.score.riskOverride.triggered ? 'RISK_OVERRIDE' : 'MODEL'
  return {
    initialScore: input.score.initialScore,
    riskPenalty: input.score.riskPenalty,
    finalScore: input.score.finalScore,
    rating: input.score.rating,
    confidence: input.confidence,
    positionMin: min,
    positionMax: max,
    horizon: input.horizon,
    riskLevel: input.riskLevel,
    voteSummary: input.score.voteSummary,
    thesis: input.thesis,
    keyLogic: input.keyLogic,
    keyRisks: input.keyRisks,
    reportMd: null,
    reportGeneratedAt: null,
    modelStance: input.score.modelStance,
    voteStance: input.score.voteStance,
    voteWeightSum: input.score.voteWeightSum,
    decisionOrigin: origin,
    overrideReason: origin === 'RISK_OVERRIDE' ? (input.overrideReason ?? input.score.riskOverride.reason) : null,
    riskOverride: input.score.riskOverride,
    publicationStatus: input.publicationStatus ?? 'PUBLISHED',
    publicationGaps: input.publicationGaps ?? [],
    voteLedger: input.score.voteLedger,
    dimensionBreakdown: input.score.dimensionBreakdown,
    confidenceBasis: input.confidenceBasis ?? null,
    instruction: input.instruction ?? null,
    riskPenaltyItems: input.riskPenaltyItems ?? null,
    asOf: input.asOf ?? null,
    snapshotId: input.snapshotId ?? null,
  }
}

/**
 * 风险扣分分项对账（P1-01）：分项合计必须等于实际采用的总扣分（clamp 后）。
 * - 分项合计 > 总扣分：按比例缩减至总额（保留相对量级）
 * - 分项合计 < 总扣分：差额归并为「其他风险项」
 * - 未提供分项但总扣分 > 0：以总扣分生成单条归并记录（绝不静默）
 */
export function reconcilePenaltyItems(
  items: { item: string; points: number; basis: string }[],
  appliedPenalty: number,
): RiskPenaltyItem[] {
  const clean = items
    .map((x) => ({
      item: (x.item || '未命名风险项').slice(0, 30),
      points: Math.max(0, Math.round(x.points)),
      basis: (x.basis || '').slice(0, 80),
    }))
    .filter((x) => x.points > 0)
    .slice(0, 6)
  if (appliedPenalty <= 0) return []
  const rawSum = clean.reduce((s, x) => s + x.points, 0)
  if (clean.length === 0 || rawSum <= 0) {
    return [{ item: '综合风险惩罚', points: appliedPenalty, basis: '风控官未提供分项拆解，按总扣分记录；分项明细不可追溯，已按整笔登记。' }]
  }
  if (rawSum === appliedPenalty) return clean
  if (rawSum > appliedPenalty) {
    // 按比例缩减，保留相对量级；每项至少 1 分，残差补到最大项
    const scale = appliedPenalty / rawSum
    const scaled = clean.map((x) => ({ ...x, points: Math.max(1, Math.floor(x.points * scale)) }))
    let diff = appliedPenalty - scaled.reduce((s, x) => s + x.points, 0)
    if (diff !== 0) {
      const target = scaled.reduce((a, b) => (b.points > a.points ? b : a), scaled[0])
      target.points = Math.max(1, target.points + diff)
    }
    return scaled
  }
  // rawSum < appliedPenalty：差额归并
  const residual = appliedPenalty - rawSum
  return [...clean, { item: '其他风险项（差额归并）', points: residual, basis: `分项合计 ${rawSum} 分与实际扣分 ${appliedPenalty} 分的差额，风控官未逐项说明。` }]
}
