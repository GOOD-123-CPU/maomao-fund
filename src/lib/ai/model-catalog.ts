// ============================================================
// 生成模型目录（客户端/服务端共用纯数据，不依赖服务端模块）
// - Catlas 自研品牌档（flash/pro，面向用户的稳定入口）+ 七大供应商家族：
//   DeepSeek / GLM / Kimi / Qwen / GPT / Gemini / Grok
//   （全部经 api.866646.xyz /models 清单 + chat/completions 逐模型实测确认，2026-11 复测；
//    GLM-4.6 走沙盒 SDK 通道，不透传 model 参数）
// - Catlas Flash = DeepSeek-V4-Flash 同款快档；Catlas Pro = DeepSeek-V4-Pro 同款旗舰，
//   作为产品稳定入口与供应商型号解耦：底层更换/升级对用户无感
// - channel：llm.ts 三通道路由键（deepseek=主通道 / mimo=同端点备援 / zai=沙盒 GLM）；
//   全部新端点模型走 deepseek 主通道，GLM-4.6 保持 zai 容灾
// - apiModel：透传给供应商的 model 字符串（注意大小写敏感：Kimi/Qwen 必须用官方大小写）
// - thinking：该模型是否支持「思考模式」开关（disabled 态逐模型实测）
// - maxEffort：该模型 effort 上限铜制（grok-4.7 在 effort>low 时上游病态缓慢，实测>
//   200s 无响应，铜制 low 后 4-8s 稳定返回）
// - omitThinkingWhenOff：思考关时省略 thinking 字段（gpt-6.1-sol 对
//   thinking:{type:'disabled'}+effort 返回 400，省略后实测 200）
// ============================================================

export type ModelFamily = 'catlas' | 'deepseek' | 'glm' | 'kimi' | 'qwen' | 'gpt' | 'gemini' | 'grok'
export type GenChannel = 'deepseek' | 'zai' | 'mimo'

/** 模型强度（低 / 中 / 高 / 最高 / 极致） */
export type Strength = 'low' | 'medium' | 'high' | 'ultra' | 'max'

export interface ModelSpec {
  id: string
  label: string
  family: ModelFamily
  channel: GenChannel
  /** 透传给供应商 API 的 model 字符串；'' = SDK 默认（zai 通道） */
  apiModel: string
  /** i18n 键：一句话说明 */
  taglineKey:
    | 'gen.model.catlasFlash'
    | 'gen.model.catlasPro'
    | 'gen.model.deepseekFlash'
    | 'gen.model.deepseekPro'
    | 'gen.model.deepseekR1'
    | 'gen.model.glm53'
    | 'gen.model.glm53Flash'
    | 'gen.model.glm'
    | 'gen.model.kimiK31'
    | 'gen.model.kimiK3'
    | 'gen.model.qwen38'
    | 'gen.model.qwen235'
    | 'gen.model.gptSol'
    | 'gen.model.gptLuna'
    | 'gen.model.geminiHydrogen'
    | 'gen.model.geminiArgon'
    | 'gen.model.grok47'
    | 'gen.model.grokFast'
  /** 是否支持思考模式开关 */
  thinking: boolean
  /** effort 上限铜制：用户强度映射出的 effort 超过此档时按此档发送 */
  maxEffort?: 'low' | 'high' | 'max'
  /** 思考关时省略 thinking 字段（该模型对 thinking:{type:'disabled'} 返回 400/空内容） */
  omitThinkingWhenOff?: boolean
  /** 官方推荐模型（选择器中带「推荐」微章；Claude 式：默认项直接标出，减少用户选择成本） */
  recommended?: boolean
}

export const MODEL_FAMILIES: { id: ModelFamily; labelKey: 'gen.family.catlas' | 'gen.family.deepseek' | 'gen.family.glm' | 'gen.family.kimi' | 'gen.family.qwen' | 'gen.family.gpt' | 'gen.family.gemini' | 'gen.family.grok' }[] = [
  { id: 'catlas', labelKey: 'gen.family.catlas' },
  { id: 'deepseek', labelKey: 'gen.family.deepseek' },
  { id: 'glm', labelKey: 'gen.family.glm' },
  { id: 'kimi', labelKey: 'gen.family.kimi' },
  { id: 'qwen', labelKey: 'gen.family.qwen' },
  { id: 'gpt', labelKey: 'gen.family.gpt' },
  { id: 'gemini', labelKey: 'gen.family.gemini' },
  { id: 'grok', labelKey: 'gen.family.grok' },
]

export const MODELS: ModelSpec[] = [
  {
    id: 'catlas-flash',
    label: 'Catlas Flash',
    family: 'catlas',
    channel: 'deepseek',
    apiModel: 'deepseek-flash',
    taglineKey: 'gen.model.catlasFlash',
    thinking: false,
    recommended: true,
  },
  {
    id: 'catlas-pro',
    label: 'Catlas Pro',
    family: 'catlas',
    channel: 'deepseek',
    apiModel: 'deepseek-v4-pro',
    taglineKey: 'gen.model.catlasPro',
    thinking: true,
  },
  {
    id: 'deepseek-v4-flash',
    label: 'DeepSeek V4 Flash',
    family: 'deepseek',
    channel: 'deepseek',
    apiModel: 'deepseek-flash',
    taglineKey: 'gen.model.deepseekFlash',
    thinking: false,
  },
  {
    id: 'deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    family: 'deepseek',
    channel: 'deepseek',
    apiModel: 'deepseek-v4-pro',
    taglineKey: 'gen.model.deepseekPro',
    thinking: true,
  },
  {
    id: 'deepseek-r1',
    label: 'DeepSeek R1',
    family: 'deepseek',
    channel: 'deepseek',
    apiModel: 'DeepSeek-R1-0528',
    taglineKey: 'gen.model.deepseekR1',
    thinking: true,
  },
  {
    id: 'glm-5.3',
    label: 'GLM-5.3',
    family: 'glm',
    channel: 'deepseek',
    apiModel: 'GLM-5.3',
    taglineKey: 'gen.model.glm53',
    thinking: true,
  },
  {
    id: 'glm-5.3-flash',
    label: 'GLM-5.3 Flash',
    family: 'glm',
    channel: 'deepseek',
    apiModel: 'GLM-5.3-Flash',
    taglineKey: 'gen.model.glm53Flash',
    thinking: true,
  },
  {
    id: 'glm-4.6',
    label: 'GLM-4.6',
    family: 'glm',
    channel: 'zai',
    apiModel: '',
    taglineKey: 'gen.model.glm',
    thinking: true,
  },
  {
    id: 'kimi-k3.1-pro',
    label: 'Kimi K3.1 Pro',
    family: 'kimi',
    channel: 'deepseek',
    apiModel: 'moonshotai/Kimi-K3.1-Pro',
    taglineKey: 'gen.model.kimiK31',
    thinking: true,
  },
  {
    id: 'kimi-k3',
    label: 'Kimi K3',
    family: 'kimi',
    channel: 'deepseek',
    apiModel: 'moonshotai/Kimi-K3',
    taglineKey: 'gen.model.kimiK3',
    thinking: true,
  },
  {
    id: 'qwen3.8-27b',
    label: 'Qwen3.8 27B',
    family: 'qwen',
    channel: 'deepseek',
    apiModel: 'Qwen/Qwen3.8-27B',
    taglineKey: 'gen.model.qwen38',
    thinking: false,
  },
  {
    id: 'qwen3-235b',
    label: 'Qwen3-235B A22B',
    family: 'qwen',
    channel: 'deepseek',
    apiModel: 'Qwen/Qwen3-235B-A22B-Instruct-2507',
    taglineKey: 'gen.model.qwen235',
    thinking: false,
  },
  {
    id: 'gpt-6.1-sol',
    label: 'GPT-6.1 Sol',
    family: 'gpt',
    channel: 'deepseek',
    apiModel: 'gpt-6.1-sol',
    taglineKey: 'gen.model.gptSol',
    thinking: true,
    omitThinkingWhenOff: true,
  },
  {
    id: 'gpt-6-luna',
    label: 'GPT-6 Luna',
    family: 'gpt',
    channel: 'deepseek',
    apiModel: 'gpt-6-luna',
    taglineKey: 'gen.model.gptLuna',
    thinking: true,
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    family: 'gemini',
    channel: 'deepseek',
    apiModel: 'gemini-4-hydrogen-xhigh',
    taglineKey: 'gen.model.geminiHydrogen',
    thinking: true,
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Argon',
    family: 'gemini',
    channel: 'deepseek',
    apiModel: 'gemini-4-argon-high',
    taglineKey: 'gen.model.geminiArgon',
    thinking: false,
  },
  {
    id: 'grok-4.7',
    label: 'Grok 4.7',
    family: 'grok',
    channel: 'deepseek',
    apiModel: 'grok-4.7',
    taglineKey: 'gen.model.grok47',
    thinking: false,
    maxEffort: 'low',
  },
  {
    id: 'grok-chat-fast',
    label: 'Grok Fast',
    family: 'grok',
    channel: 'deepseek',
    apiModel: 'grok-chat-fast',
    taglineKey: 'gen.model.grokFast',
    thinking: false,
  },
]

export const DEFAULT_MODEL_ID = 'catlas-flash'

export function getModelSpec(id: string | null | undefined): ModelSpec {
  return MODELS.find((m) => m.id === id) ?? MODELS[0]
}

export const STRENGTHS: { id: Strength; labelKey: 'gen.strength.low' | 'gen.strength.medium' | 'gen.strength.high' | 'gen.strength.ultra' | 'gen.strength.max' }[] = [
  { id: 'low', labelKey: 'gen.strength.low' },
  { id: 'medium', labelKey: 'gen.strength.medium' },
  { id: 'high', labelKey: 'gen.strength.high' },
  { id: 'ultra', labelKey: 'gen.strength.ultra' },
  { id: 'max', labelKey: 'gen.strength.max' },
]

export const STRENGTH_IDS = STRENGTHS.map((s) => s.id)

export function isStrength(v: unknown): v is Strength {
  return typeof v === 'string' && STRENGTH_IDS.includes(v as Strength)
}

/** 研究模式（三模式显著差异化） */
export type ResearchMode = 'qa' | 'standard' | 'deep'

export const RESEARCH_MODES: {
  id: ResearchMode
  labelKey: 'gen.mode.qa' | 'gen.mode.standard' | 'gen.mode.deep'
  descKey: 'gen.mode.qaDesc' | 'gen.mode.standardDesc' | 'gen.mode.deepDesc'
}[] = [
  { id: 'qa', labelKey: 'gen.mode.qa', descKey: 'gen.mode.qaDesc' },
  { id: 'standard', labelKey: 'gen.mode.standard', descKey: 'gen.mode.standardDesc' },
  { id: 'deep', labelKey: 'gen.mode.deep', descKey: 'gen.mode.deepDesc' },
]

export function isResearchMode(v: unknown): v is ResearchMode {
  return v === 'qa' || v === 'standard' || v === 'deep'
}

/** effort 档位序（用于模型级铜制） */
export const EFFORT_ORDER: Record<'low' | 'high' | 'max', number> = { low: 0, high: 1, max: 2 }

/** 按模型上限铜制 effort（grok-4.7 等慢模型防超时） */
export function clampEffort(effort: 'low' | 'high' | 'max', maxEffort?: 'low' | 'high' | 'max'): 'low' | 'high' | 'max' {
  if (!maxEffort) return effort
  return EFFORT_ORDER[effort] > EFFORT_ORDER[maxEffort] ? maxEffort : effort
}

/**
 * 强度 → 生成参数映射（深度实测）：
 * - api.866646.xyz 端点容忍 effort 参数（low/high/max），温度与 max_tokens 分档
 * - JSON 输出（流水线 Agent）max_tokens 下限 6000，防止低强度截断结构化输出
 * - zai 通道仅使用 thinking；HTTP 通道使用 temperature/max_tokens/effort
 */
export function strengthParams(s: Strength): { effort: 'low' | 'high' | 'max'; temperature: number; maxTokens: number } {
  switch (s) {
    case 'low':
      return { effort: 'low', temperature: 0.5, maxTokens: 3500 }
    case 'medium':
      return { effort: 'low', temperature: 0.55, maxTokens: 5000 }
    case 'ultra':
      return { effort: 'max', temperature: 0.6, maxTokens: 8000 }
    case 'max':
      return { effort: 'max', temperature: 0.65, maxTokens: 12000 }
    case 'high':
    default:
      return { effort: 'high', temperature: 0.6, maxTokens: 6000 }
  }
}
