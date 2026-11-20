// ============================================================
// 猫猫fund · 资源聚合（多语言完整键集；缺失键回退 zh-Hans 完整句）
// - 键集 = 核心键（zh.ts）+ 领域键（domains/*.ts：home / shell / research-frame / research-tabs / workbench）
// - 各领域文件由对应改造任务独立维护，避免并行编辑冲突
// ============================================================

import { RESOLVED } from './resources'
import { LANGUAGES } from './catalog'
import { CORE_KEYS, ZH_HANS, type CoreKey, type CoreStrings } from './zh'
import { HOME_KEYS, ZH_HOME, type HomeKey } from './domains/home'
import { SHELL_KEYS, ZH_SHELL, type ShellKey } from './domains/shell'
import { RESEARCH_FRAME_KEYS, ZH_RESEARCH_FRAME, type ResearchFrameKey } from './domains/research-frame'
import { RESEARCH_TABS_KEYS, ZH_RESEARCH_TABS, type ResearchTabsKey } from './domains/research-tabs'
import { WORKBENCH_KEYS, ZH_WORKBENCH, type WorkbenchKey } from './domains/workbench'

export type { CoreKey, CoreStrings }
export { CORE_KEYS, ZH_HANS } from './zh'
export type {
  HomeKey,
  ShellKey,
  ResearchFrameKey,
  ResearchTabsKey,
  WorkbenchKey,
}

/** 全键集（核心 + 五领域） */
export type AllKey =
  | CoreKey
  | HomeKey
  | ShellKey
  | ResearchFrameKey
  | ResearchTabsKey
  | WorkbenchKey

export type AllStrings = Record<AllKey, string>

/** 简体中文全量基准（回退源） */
export const ZH_ALL: AllStrings = {
  ...ZH_HANS,
  ...ZH_HOME,
  ...ZH_SHELL,
  ...ZH_RESEARCH_FRAME,
  ...ZH_RESEARCH_TABS,
  ...ZH_WORKBENCH,
} as AllStrings

/** 全部键清单（审计用） */
export const ALL_KEYS: AllKey[] = [
  ...CORE_KEYS,
  ...HOME_KEYS,
  ...SHELL_KEYS,
  ...RESEARCH_FRAME_KEYS,
  ...RESEARCH_TABS_KEYS,
  ...WORKBENCH_KEYS,
] as AllKey[]

/** 全部语言资源：zh-Hans 为基准，其余语言由 resources/*.json 覆盖（脚本生成） */
export const STRINGS: Record<string, Partial<AllStrings> | undefined> = {
  ...RESOLVED,
  'zh-Hans': ZH_ALL,
}

/** 资源完整性自检（开发环境）：缺失键打印警告，不抛错（回退完整句） */
export function auditStrings(lang: string): string[] {
  const res = STRINGS[lang]
  if (!res) return ALL_KEYS.slice()
  const missing = ALL_KEYS.filter((k) => {
    const v = res[k]
    return typeof v !== 'string' || !v.trim()
  })
  if (missing.length > 0 && process.env.NODE_ENV !== 'production') {
    console.warn(`[i18n] 语言 ${lang} 缺失 ${missing.length} 个键（将回退简体中文完整句）:`, missing.slice(0, 12).join(', '), missing.length > 12 ? `…共 ${missing.length}` : '')
  }
  return missing
}

/** 校验语言代码是否在目录内 */
export function isKnownLang(code: string): boolean {
  return LANGUAGES.some((l) => l.code === code)
}
