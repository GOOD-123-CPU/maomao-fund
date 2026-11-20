// ============================================================
// Catlas — 共享类型定义（前后端契约）
// ============================================================

export type VoteType = 'BUY' | 'HOLD' | 'SELL'
export type RatingType = 'STRONG BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG SELL'
export type RiskLevelType = 'Low' | 'Medium' | 'High' | 'Very High'

export type PipelineStatus =
  | 'queued'
  | 'planning'
  | 'collecting'
  | 'analyzing'
  | 'debating'
  | 'risk_review'
  | 'voting'
  | 'decision'
  | 'report'
  | 'completed'
  | 'failed'

export const PIPELINE_STEPS: { key: PipelineStatus; label: string; desc: string }[] = [
  { key: 'planning', label: '研究规划', desc: 'Research Planner 拆解研究任务' },
  { key: 'collecting', label: '数据采集', desc: '财务快照 + 实时新闻检索与验证' },
  { key: 'analyzing', label: '并行分析', desc: '基本面/行业/宏观/量化/舆情 5 Agent 并行' },
  { key: 'debating', label: 'Bull vs Bear 辩论', desc: '多空对抗 + 观点冲突检测' },
  { key: 'risk_review', label: '风险审查', desc: 'Risk Officer 独立风控审查' },
  { key: 'voting', label: '投委投票', desc: 'Investment Committee 加权投票' },
  { key: 'decision', label: 'CIO 裁决', desc: '首席投资官综合裁决' },
  { key: 'report', label: '生成报告', desc: '可解释投资研究报告' },
]

export type EvidenceItem = import('./research-evidence/engine').Citation

export interface NewsItem {
  title: string
  source: string
  date?: string
  url?: string
  sentiment?: 'positive' | 'negative' | 'neutral'
  summary?: string
}

export interface PlanMeta {
  audit?: import('./research-evidence/engine').ResearchAudit
  /** 用户生成参数（模式/模型/思考/强度）——POST /api/research 写入，runPipeline 读取并全程保留 */
  params?: import('./ai/params').GenParams
  intent: 'single' | 'comparison'
  question: string
  focus?: string
  stocks: { code: string; name: string; market: string }[]
  plan: string[]
  dataNote?: string
  news?: NewsItem[]
  newsSearchStatus?: 'ok' | 'empty' | 'failed'
  groupId?: string
  quote?: QuoteSnapshot | null
  /** 市场热词解析（易中天/茅指数等组合昵称 → 具体标的成员） */
  hotTerm?: {
    term: string
    note: string
    members: { code: string; name: string; market: string }[]
  }
  /** 市场黑话注释（股票黑话大词典命中：用户提问中的行话 → 白话解释） */
  slangTerms?: { term: string; meaning: string }[]
  /** 用户附件元数据（Composer「+」上传；内容经视觉转写/文本抽取后注入 Agent 上下文） */
  attachments?: { id: string; name: string; mime: string; size: number }[]
}

/** 行情快照（研究完成时点的实时数据存证） */
export interface QuoteSnapshot {
  price: number
  change: number
  changePct: number
  high: number
  low: number
  open: number
  prevClose: number
  volume: number
  amount: number
  turnoverRate: number | null
  peTtm: number | null
  pb: number | null
  marketCap: number | null
  high52w: number | null
  low52w: number | null
  time: string
  currency: string
}

// ---------- Session / Agent / Debate / Decision DTO ----------

export interface SessionDTO {
  id: string
  query: string
  intent: string
  groupId: string | null
  stockCode: string | null
  stockName: string | null
  market: string | null
  status: PipelineStatus
  currentStepLabel: string | null
  progress: number
  error: string | null
  meta: PlanMeta | null
  createdAt: string
  updatedAt: string
}

export interface AgentDTO {
  id: string
  sessionId: string
  agentKey:
    | 'fundamental'
    | 'industry'
    | 'macro'
    | 'quant'
    | 'sentiment'
    | 'risk'
    | 'bull'
    | 'bear'
    | 'conflict'
    | 'cio'
    | 'planner'
  agentName: string
  score: number | null
  vote: VoteType | null
  confidence: number | null
  summary: string | null
  highlights: string[] | null
  concerns: string[] | null
  evidence: EvidenceItem[] | null
  details: Record<string, unknown> | null
  durationMs: number | null
  createdAt: string
}

export interface DebateDTO {
  id: string
  sessionId: string
  round: number
  phase: 'opening' | 'rebuttal' | 'crossexam' | 'closing' | 'conflict' | 'risk'
  speakerKey: string
  speakerName: string
  stance: 'bull' | 'bear' | 'neutral' | 'risk'
  content: string
  structured: DebateStructured | null
  createdAt: string
}

export interface ThesisNode {
  title: string
  points: string[]
}

export interface VoteRow {
  agentKey: string
  agentName: string
  vote: VoteType
  weight: number
}

// ---------- 决策可解释性（投票对账/门禁/评分拆解/置信度定义/指令分离） ----------

/** 表决账本行：全席位对账（含弃权/缺席），名义权重合计恒为 1.0 */
export interface VoteLedgerRow {
  agentKey: string
  agentName: string
  /** BUY|HOLD|SELL=已投票；ABSTAIN=设计性弃权（评分席位）；ABSENT=执行失败/未运行 */
  vote: VoteType | 'ABSTAIN' | 'ABSENT'
  /** 名义权重（设计权重） */
  nominalWeight: number
  /** 实际生效权重（按已投票席位重归一化；弃权/缺席为 0） */
  effectiveWeight: number | null
  /** 弃权/缺席原因（已投票时为空） */
  reason: string
  /** 该席位评分（供交叉参考；未产出为 null） */
  score: number | null
}

/** 评分拆解行：每个维度的原始分、权重、加权贡献与证据状态 */
export interface DimensionBreakdownRow {
  dimension: string
  label: string
  rawScore: number | null
  weight: number
  /** 重归一化后的有效权重（缺失维度为 0） */
  effectiveWeight: number | null
  /** 加权贡献 = rawScore × effectiveWeight（缺失为 null） */
  contribution: number | null
  /** 数据来源：agent:fundamental / engine:quant / agent:risk */
  source: string
  /** ok=证据充分 | limited=有限证据 | missing=缺失 | demo_derived=计算混入演示快照派生字段（显著标识，不静默） */
  evidenceStatus: 'ok' | 'limited' | 'missing' | 'demo_derived'
}

/** 风险扣分分项拆解（P1-01）：51→41 的每一分都可追溯到风险项与依据，分项合计对账至总扣分 */
export interface RiskPenaltyItem {
  /** 风险项名称（≤30字） */
  item: string
  /** 该项扣分（正整数，分项合计=实际采用的总扣分） */
  points: number
  /** 扣分依据：具体风险事实/证据描述（≤80字） */
  basis: string
}

/** 置信度定义与构成：程序化合成，不是历史准确率 */
export interface ConfidenceBasis {
  definition: string
  evidenceCoverage: { label: string; value: number | null; note: string }
  committeeConsistency: { label: string; value: number | null; note: string }
  calibration: { label: string; status: 'uncalibrated'; note: string }
  adjustments: { label: string; delta: number; note: string }[]
}

/** 结论发布缺口：证据不足时阻断「可执行正式评级」名义的具体原因 */
export interface PublicationGap {
  code: 'FINANCIAL_FILING_MISSING' | 'QUANT_INPUT_INCOMPLETE' | 'CLAIMS_UNVERIFIED'
    | 'AGENT_FAILED' | 'NEWS_UNAVAILABLE' | 'RISK_REVIEW_INCOMPLETE' | 'CITATION_CONFLICT'
  label: string
  detail: string
}

/** 风控覆盖记录：评级被风险规则降级时的完整审计 */
export interface RiskOverrideRecord {
  triggered: boolean
  rule: string
  fromRating: RatingType
  toRating: RatingType
  fromScore: number
  toScore: number
  reason: string
}

/** 观点与执行指令分离：看多/看空是观点，卖出/减持是动作，二者必须分开呈现 */
export interface DecisionInstruction {
  /** 12-24 个月研究观点：看多/看空/中性 */
  viewStance: string
  /** 交易动作：增持/持有/减持/卖出/观望 */
  action: string
  /** 适用范围：针对现有持仓还是新建仓、是否允许做空 */
  positionScope: string
  /** 触发/撤销条件 */
  triggers: string[]
  /** 短期技术信号与长期观点的区分说明 */
  shortTermNote: string
}

export type DecisionOrigin = 'MODEL' | 'RISK_OVERRIDE'
export type PublicationStatus = 'PUBLISHED' | 'REVIEW_REQUIRED'

/** 辩论结构化字段：主张→质证→补证→观点更新的增量记录（P1-03 去重） */
export interface DebateStructured {
  /** 本轮新增的证据/事实依据（避免重复堆叠同一组数据） */
  newEvidence: string[]
  /** 本轮被推翻的对方主张 */
  overturnedClaims: string[]
  /** 本轮认可/接受的对方主张 */
  acceptedClaims: string[]
  /** 本轮仍未解决的争议 */
  unresolved: string[]
  /** 观点是否更新及原因 */
  positionUpdate: string
}

export interface DecisionDTO {
  id: string
  sessionId: string
  initialScore: number
  riskPenalty: number
  finalScore: number
  rating: RatingType
  confidence: number
  positionMin: number
  positionMax: number
  horizon: string
  riskLevel: RiskLevelType
  voteSummary: VoteRow[] | null
  thesis: ThesisNode[] | null
  keyLogic: string[] | null
  keyRisks: string[] | null
  reportMd: string | null
  // ---- 可解释性扩展（旧会话可能为 null，前端须容错） ----
  modelStance: RatingType | null
  voteStance: VoteType | null
  voteWeightSum: number
  decisionOrigin: DecisionOrigin
  overrideReason: string | null
  riskOverride: RiskOverrideRecord | null
  publicationStatus: PublicationStatus
  publicationGaps: PublicationGap[]
  voteLedger: VoteLedgerRow[] | null
  dimensionBreakdown: DimensionBreakdownRow[] | null
  confidenceBasis: ConfidenceBasis | null
  instruction: DecisionInstruction | null
  /** 风险扣分分项拆解（P1-01）；旧会话为 null */
  riskPenaltyItems: RiskPenaltyItem[] | null
  /** research_as_of：研究时点（证据采集截止） */
  asOf: string | null
  /** snapshot_id：数据快照编号（=runId，可复现） */
  snapshotId: string | null
  /** 报告真实写入时间（FinalDecision 写入 reportMd 的时刻，区别于研究时点/决策落库时间） */
  reportGeneratedAt: string | null
  createdAt: string
}

export interface ResearchDetailDTO {
  session: SessionDTO
  agents: AgentDTO[]
  debates: DebateDTO[]
  decision: DecisionDTO | null
  /** 同一标的上一次已完成研究的决策摘要（用于本次 vs 上次差异） */
  prevDecision: { sessionId: string; finalScore: number; rating: string; createdAt: string } | null
}

export type SessionListMode = 'standard' | 'deep'

export interface SessionListItem {
  id: string
  query: string
  stockCode: string | null
  stockName: string | null
  market: string | null
  status: PipelineStatus
  intent: string
  groupId: string | null
  finalScore: number | null
  rating: string | null
  riskLevel: string | null
  createdAt: string
  /** 研究模式（V2 设计包对话历史分组用；meta.params.mode 提取，旧数据缺省 standard） */
  mode: SessionListMode
  /** 流水线进度 0-100（投委会研究页进度条） */
  progress: number
  /** 结论是否待复核（决策门禁 REVIEW_REQUIRED；投委会研究页「待复核」指标） */
  reviewRequired: boolean
  /** 是否已生成正式研究报告（研究档案页只收录有报告的已完成研究） */
  hasReport: boolean
}

// ---------- 对比模式 ----------

export interface StockVerdictRow {
  stockName: string
  stockCode: string
  finalScore: number
  rating: string
  confidence: number
  strongest: string
  weakest: string
}

export interface ComparisonVerdict {
  winner: string
  summary: string
  dimensions: { name: string; better: string; reason: string }[]
  allocationSuggestion: string
  rows: StockVerdictRow[]
}

// ---------- 组合诊断 ----------

export interface HoldingInput {
  name: string
  weight: number
}

export interface PortfolioResult {
  riskLevel: RiskLevelType
  concentrationHHI: number
  concentrationLabel: string
  /** 多样化得分 0-100：HHI 10000→0 分（单票全仓），HHI ≤1000→100 分（近似等权 ≥10 只）；代码计算，口径透明 */
  diversificationScore: number
  sectorExposure: { sector: string; weight: number; names: string[] }[]
  metrics: { name: string; value: string; level: 'good' | 'warn' | 'bad'; note: string }[]
  suggestions: { action: 'reduce' | 'increase' | 'hold' | 'watch'; name: string; reason: string }[]
  summary: string
}

// ---------- 股票数据（演示快照库） ----------

export interface StockProfile {
  code: string
  name: string
  /** 主体市场：SH/SZ/HK/US 为主；指数研究模式可扩展为 JP/EU/KR/TW 等全球市场标签 */
  market: 'SH' | 'SZ' | 'HK' | 'US' | (string & {})
  alias: string[]
  industry: string
  sector: string
  description: string
  currency: 'CNY' | 'HKD' | 'USD' | (string & {})
  price: number
  changePct: number
  marketCap: number // 亿（CNY口径）
  valuation: {
    pe: number | null
    pePercentile: number | null // 近5年分位 0-100
    pb: number
    dividendYield: number
    peerAvgPe: number
  }
  financials: {
    revenue: number // 亿元
    revenueGrowth: number // %
    netProfit: number // 亿元
    profitGrowth: number // %
    grossMargin: number // %
    netMargin: number // %
    roe: number // %
    debtRatio: number // %
    ocf: number // 经营现金流 亿元
  }
  history: {
    year: string
    revenue: number
    profit: number
    roe: number
  }[]
  technicals: {
    change1m: number
    change3m: number
    change6m: number
    change1y: number
    high52w: number
    low52w: number
    maTrend: 'above_all' | 'above_mid' | 'below_all'
    rsi14: number
    volatility: 'low' | 'medium' | 'high'
  }
  industryContext: {
    size: string
    growth: string
    stage: '导入期' | '成长期' | '成熟期' | '衰退期'
    concentration: string
    outlook: string
  }
  competitive: {
    rank: string
    marketShare: string
    moat: string[]
    competitors: { name: string; code: string }[]
  }
  risks: string[]
  catalysts: string[]
}

export interface MacroSnapshot {
  asOf: string
  gdpGrowth: string
  cpi: string
  ppi: string
  pmi: string
  lpr1y: string
  lpr5y: string
  socialFinancing: string
  retailSales: string
  exports: string
  policyTone: string
  marketEnv: string
  liquidity: string
  keyThemes: string[]
}
