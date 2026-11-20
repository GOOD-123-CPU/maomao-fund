'use client'

// 生成偏好（研究模式 / 模型 / 思考 / 强度 / 实时资讯）——localStorage 持久化 + 跨组件同步
// 模式与 ChatGPT 一致：主页 composer 与设置弹窗读写同一份偏好；
// key: mm.gen-prefs；变更广播 mm:gen-prefs 事件（useSyncExternalStore 驱动）。

import { useCallback, useSyncExternalStore } from 'react'
import {
  DEFAULT_MODEL_ID,
  isResearchMode,
  isStrength,
  MODELS,
  type ResearchMode,
  type Strength,
} from '@/lib/ai/model-catalog'

export interface GenPrefs {
  mode: ResearchMode
  modelId: string
  thinking: boolean
  strength: Strength
  /** 实时资讯：开启后研究/问答先联网检索最新资讯注入上下文（web_search 原样透传） */
  webNews: boolean
}

const KEY = 'mm.gen-prefs'
export const GEN_PREFS_EVENT = 'mm:gen-prefs'

export const DEFAULT_GEN_PREFS: GenPrefs = {
  mode: 'standard',
  modelId: DEFAULT_MODEL_ID,
  thinking: false,
  strength: 'high',
  webNews: true,
}

function readPrefs(): GenPrefs {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return DEFAULT_GEN_PREFS
    const p = JSON.parse(raw) as Partial<GenPrefs>
    return {
      mode: isResearchMode(p.mode) ? p.mode : DEFAULT_GEN_PREFS.mode,
      modelId: typeof p.modelId === 'string' && MODELS.some((m) => m.id === p.modelId) ? p.modelId : DEFAULT_GEN_PREFS.modelId,
      thinking: p.thinking === true,
      strength: isStrength(p.strength) ? p.strength : DEFAULT_GEN_PREFS.strength,
      // 旧存档无 webNews 字段时默认开启（与历史流水线行为一致）
      webNews: p.webNews !== false,
    }
  } catch {
    return DEFAULT_GEN_PREFS
  }
}

let cached: GenPrefs | null = null

function store(): GenPrefs {
  if (cached) return cached
  cached = readPrefs()
  return cached
}

const listeners = new Set<() => void>()

function writePrefs(next: GenPrefs) {
  cached = next
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式等场景 localStorage 不可用：仅内存生效 */
  }
  listeners.forEach((l) => l())
  window.dispatchEvent(new Event(GEN_PREFS_EVENT))
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 读写生成偏好（SSR 返回默认值，水合后读 localStorage） */
export function useGenPrefs(): [GenPrefs, (patch: Partial<GenPrefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, store, () => DEFAULT_GEN_PREFS)
  const update = useCallback((patch: Partial<GenPrefs>) => {
    writePrefs({ ...store(), ...patch })
  }, [])
  return [prefs, update]
}

/** 非组件上下文读取当前偏好（提交时取最新值，避免闭包过期） */
export function getGenPrefs(): GenPrefs {
  return store()
}
