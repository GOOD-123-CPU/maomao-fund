// 模型目录（客户端/服务端共用；不含任何密钥）
// - 七大家族：DeepSeek（主力通道）/ GLM / Kimi / Qwen / GPT / Gemini / Grok
// - 实测可用模型（api.866646.xyz/models + chat/completions 逐模型验证、z-ai SDK）：
//     DeepSeek-V4-Flash / DeepSeek-V4-Pro / DeepSeek-R1-0528
//     GLM-5.3 / GLM-5.3-Flash（新端点）与 GLM-4.6（z-ai SDK 容灾通道）
//     moonshotai/Kimi-K3.1-Pro / moonshotai/Kimi-K3（大小写敏感）
//     Qwen/Qwen3.8-27B / Qwen/Qwen3-235B-A22B-Instruct-2507
//     gpt-6.1-sol / gpt-6-luna
//     gemini-4-hydrogen-xhigh / gemini-4-argon-high / grok-4.7（effort 铜制 low） / grok-chat-fast
// - 强度五档：低 / 中 / 高 / 最高 / 极致
//     新端点映射 API effort 参数（实测支持 low|high|max）+ max_tokens 梯度
//     GLM-4.6（zai）通道无 effort 参数 → 映射 max_tokens 梯度 + 提示词深度
// - 思考模式：端点全模型容忍 thinking:{type:'enabled'|'disabled'}（实测；
//   仅 gpt-6.1-sol 对 disabled+effort 返回 400 → omitThinkingWhenOff 省略字段）

export type Intensity = 'low' | 'mid' | 'high' | 'ultra' | 'max'
export type ModelFamily = 'catlas' | 'deepseek' | 'glm' | 'kimi' | 'qwen' | 'gpt' | 'gemini' | 'grok'
export type ChatChannel = 'deepseek' | 'mimo' | 'zai'

export interface ModelOption {
  /** 稳定选择键（入库 ResearchSession.modelKey） */
  id: string
  family: ModelFamily
  /** 展示名 */
  label: string
  /** 一句话定位 */
  tag: string
  /** 实际路由通道（llm.ts LLMProvider） */
  channel: ChatChannel
  /** API 模型名；null = 通道默认（GLM SDK 默认路由） */
  apiModel: string | null
  /** 通道是否支持 effort 参数 */
  effortSupported: boolean
  /** 通道是否支持 thinking 开关 */
  thinkingSupported: boolean
  /** effort 上限铜制（用户强度映射超过此档时按此档发送） */
  maxEffort?: 'low' | 'high' | 'max'
  /** 思考关时省略 thinking 字段（该模型对 disabled+effort 返回 400） */
  omitThinkingWhenOff?: boolean
}

export const MODEL_CATALOG: ModelOption[] = [
  {
    id: 'catlas-flash',
    family: 'catlas',
    label: 'Catlas Flash',
    tag: '极速档 · 日常问答与快速研究首选',
    channel: 'deepseek',
    apiModel: 'deepseek-flash',
    effortSupported: true,
    thinkingSupported: false,
  },
  {
    id: 'catlas-pro',
    family: 'catlas',
    label: 'Catlas Pro',
    tag: '旗舰档 · 深度论证与复杂推理',
    channel: 'deepseek',
    apiModel: 'deepseek-v4-pro',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'deepseek-v4-flash',
    family: 'deepseek',
    label: 'DeepSeek V4 Flash',
    tag: '快速主力 · 日常研究首选',
    channel: 'deepseek',
    apiModel: 'deepseek-flash',
    effortSupported: true,
    thinkingSupported: false,
  },
  {
    id: 'deepseek-v4-pro',
    family: 'deepseek',
    label: 'DeepSeek V4 Pro',
    tag: '旗舰推理 · 复杂问题更强',
    channel: 'deepseek',
    apiModel: 'deepseek-v4-pro',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'deepseek-r1',
    family: 'deepseek',
    label: 'DeepSeek R1',
    tag: '经典 R1 · 长链路推演',
    channel: 'deepseek',
    apiModel: 'DeepSeek-R1-0528',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'glm-5.3',
    family: 'glm',
    label: 'GLM-5.3',
    tag: '新一代旗舰 · 全能均衡',
    channel: 'deepseek',
    apiModel: 'GLM-5.3',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'glm-5.3-flash',
    family: 'glm',
    label: 'GLM-5.3 Flash',
    tag: '高速响应 · 轻量分析',
    channel: 'deepseek',
    apiModel: 'GLM-5.3-Flash',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'glm-4.6',
    family: 'glm',
    label: 'GLM-4.6',
    tag: '容灾通道 · 限流时自动切换',
    channel: 'zai',
    apiModel: 'glm-4.6',
    effortSupported: false,
    thinkingSupported: true,
  },
  {
    id: 'kimi-k3.1-pro',
    family: 'kimi',
    label: 'Kimi K3.1 Pro',
    tag: '长文本研读 · 资料消化见长',
    channel: 'deepseek',
    apiModel: 'moonshotai/Kimi-K3.1-Pro',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'kimi-k3',
    family: 'kimi',
    label: 'Kimi K3',
    tag: '深度写作 · 长报告打磨',
    channel: 'deepseek',
    apiModel: 'moonshotai/Kimi-K3',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'qwen3.8-27b',
    family: 'qwen',
    label: 'Qwen3.8 27B',
    tag: '极速响应 · 轻量任务首选',
    channel: 'deepseek',
    apiModel: 'Qwen/Qwen3.8-27B',
    effortSupported: true,
    thinkingSupported: false,
  },
  {
    id: 'qwen3-235b',
    family: 'qwen',
    label: 'Qwen3-235B A22B',
    tag: '大杯 MoE · 深度分析',
    channel: 'deepseek',
    apiModel: 'Qwen/Qwen3-235B-A22B-Instruct-2507',
    effortSupported: true,
    thinkingSupported: false,
  },
  {
    id: 'gpt-6.1-sol',
    family: 'gpt',
    label: 'GPT-6.1 Sol',
    tag: '均衡旗舰 · 综合推理强',
    channel: 'deepseek',
    apiModel: 'gpt-6.1-sol',
    effortSupported: true,
    thinkingSupported: true,
    omitThinkingWhenOff: true,
  },
  {
    id: 'gpt-6-luna',
    family: 'gpt',
    label: 'GPT-6 Luna',
    tag: '快速轻量 · 日常问答',
    channel: 'deepseek',
    apiModel: 'gpt-6-luna',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'gemini-4-hydrogen',
    family: 'gemini',
    label: 'Gemini 4 Hydrogen',
    tag: '超深思考 · 高强度档',
    channel: 'deepseek',
    apiModel: 'gemini-4-hydrogen-xhigh',
    effortSupported: true,
    thinkingSupported: true,
  },
  {
    id: 'gemini-4-argon',
    family: 'gemini',
    label: 'Gemini 4 Argon',
    tag: '快速稳定 · 均衡之选',
    channel: 'deepseek',
    apiModel: 'gemini-4-argon-high',
    effortSupported: true,
    thinkingSupported: false,
  },
  {
    id: 'grok-4.7',
    family: 'grok',
    label: 'Grok 4.7',
    tag: '实时信息 · 广度检索见长',
    channel: 'deepseek',
    apiModel: 'grok-4.7',
    effortSupported: true,
    thinkingSupported: false,
    maxEffort: 'low',
  },
  {
    id: 'grok-chat-fast',
    family: 'grok',
    label: 'Grok Fast',
    tag: '极速问答 · 秒级响应',
    channel: 'deepseek',
    apiModel: 'grok-chat-fast',
    effortSupported: true,
    thinkingSupported: false,
  },
]

export const DEFAULT_MODEL_ID = 'catlas-flash'

export function resolveModel(id: string | null | undefined): ModelOption {
  return MODEL_CATALOG.find((m) => m.id === id) ?? MODEL_CATALOG[0]
}

export const FAMILY_LABEL: Record<ModelFamily, string> = {
  catlas: 'Catlas',
  deepseek: 'DeepSeek',
  glm: 'GLM',
  kimi: 'Kimi',
  qwen: 'Qwen',
  gpt: 'GPT',
  gemini: 'Gemini',
  grok: 'Grok',
}

// ---------- 强度五档 ----------

export const INTENSITY_ORDER: Record<Intensity, number> = { low: 0, mid: 1, high: 2, ultra: 3, max: 4 }

export const INTENSITIES: { id: Intensity; label: string; desc: string }[] = [
  { id: 'low', label: '低', desc: '最快：简短直接，秒级回答' },
  { id: 'mid', label: '中', desc: '均衡：要点式作答，日常默认' },
  { id: 'high', label: '高', desc: '展开：逐点分析，覆盖主要逻辑' },
  { id: 'ultra', label: '最高', desc: '深入：完整论证链 + 反面视角' },
  { id: 'max', label: '极致', desc: '穷尽：最大思考预算与输出长度' },
]

export function resolveIntensity(v: string | null | undefined): Intensity {
  return (['low', 'mid', 'high', 'ultra', 'max'] as Intensity[]).includes(v as Intensity)
    ? (v as Intensity)
    : 'mid'
}

/** 强度 → API effort 参数（仅 effortSupported 通道使用） */
export const INTENSITY_EFFORT: Record<Intensity, 'low' | 'high' | 'max'> = {
  low: 'low',
  mid: 'high',
  high: 'high',
  ultra: 'max',
  max: 'max',
}

/** 强度 → max_tokens 梯度（三通道统一） */
export const INTENSITY_MAX_TOKENS: Record<Intensity, number> = {
  low: 2000,
  mid: 4000,
  high: 6000,
  ultra: 9000,
  max: 12000,
}

// ---------- 研究模式三档 ----------

export type ResearchMode = 'qa' | 'standard' | 'deep'

export const RESEARCH_MODES: {
  id: ResearchMode
  label: string
  desc: string
  detail: string
}[] = [
  {
    id: 'qa',
    label: '普通问答',
    desc: '对话直答，秒级响应',
    detail: '单轮/多轮对话直接回答，不启动投委会流水线、不产生研究档案。适合概念解释、快速观点、随口一问。',
  },
  {
    id: 'standard',
    label: '标准研究',
    desc: '8 阶段投委会流水线',
    detail: '规划 → 采集 → 5 位分析师并行 → 多空 4 轮辩论 → 风控 → 投票 → CIO 裁决 → 报告（900-1500 字）。登录后归档可回溯。',
  },
  {
    id: 'deep',
    label: '深度研究',
    desc: '加跑深度追问与长报告',
    detail: '标准流水线之上追加：R5 深度追问轮（多空各自补充最深论据与反面压力测试）+ 报告深挖扩写（2200-3500 字：竞争格局深拆 / 财务质量 / 情景与敏感性 / 跟踪清单）。耗时更长、产出更厚。',
  },
]

export function resolveMode(v: string | null | undefined): ResearchMode {
  return v === 'qa' || v === 'deep' ? v : 'standard'
}

/** 会话入库的模型参数包（/api/research 请求体与 DB 字段一一对应） */
export interface ComposerPrefs {
  mode: ResearchMode
  modelId: string
  thinking: boolean
  intensity: Intensity
}

export const DEFAULT_PREFS: ComposerPrefs = {
  mode: 'standard',
  modelId: DEFAULT_MODEL_ID,
  thinking: false,
  intensity: 'mid',
}

/** 校验并规范化前端传入的 prefs（服务端用；输入宽松，未知值一律回落默认） */
export function sanitizePrefs(
  input: Partial<{ mode: string; modelId: string; thinking: boolean; intensity: string }> | null | undefined,
): ComposerPrefs {
  const mode = input?.mode === 'qa' || input?.mode === 'deep' || input?.mode === 'standard' ? input.mode : 'standard'
  const model = MODEL_CATALOG.some((m) => m.id === input?.modelId) ? (input?.modelId as string) : DEFAULT_MODEL_ID
  const thinking = input?.thinking === true
  const intensity = resolveIntensity(input?.intensity)
  return { mode: mode as ResearchMode, modelId: model, thinking, intensity }
}
