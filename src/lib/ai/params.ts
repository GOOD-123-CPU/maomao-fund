// ============================================================
// 生成参数上下文（服务端 AsyncLocalStorage）
// - 由 API 层（/api/research、/api/qa）把用户选择的 模型/思考/强度/模式
//   注入异步上下文；llm.ts generate() 自动读取并应用到每一次 LLM 调用
// - 好处：无需改动 20+ 个既有 chatJSON/chatText 调用点的签名，
//   流水线（含 Promise.all 并行 Agent、降级讨论路径）全部自动继承
// ============================================================

import { AsyncLocalStorage } from 'node:async_hooks'
import type { ResearchMode, Strength } from './model-catalog'

export interface GenParams {
  /** 模型目录 id（model-catalog.MODELS） */
  modelId?: string
  /** 思考模式开关 */
  thinking?: boolean
  /** 模型强度（低/中/高/最高/极致） */
  strength?: Strength
  /** 研究模式（qa/standard/deep；runner 读取 depth 旋钮） */
  mode?: ResearchMode
  /** 实时资讯开关：false 时流水线跳过新闻采集，QA 不注入检索结果（默认 true，兼容旧会话） */
  webNews?: boolean
}

const als = new AsyncLocalStorage<GenParams>()

export function runWithGenParams<T>(params: GenParams, fn: () => Promise<T>): Promise<T> {
  return als.run(params, fn)
}

export function currentGenParams(): GenParams | undefined {
  return als.getStore()
}
