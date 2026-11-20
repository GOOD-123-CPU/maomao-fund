'use client'

// ============================================================
// 猫猫fund · i18n 偏好层与运行时（规格 §8.1/§8.2/§8.5）
// - 三项偏好：界面语言 mm.lang（含 mm.lang-tag/mm.dir 首帧镜像）、研究输出语言 mm.output-lang、
//   地区格式 mm.region（'' = 跟随界面语言）
// - 解析优先级：用户明确设置 ＞ 浏览器匹配（首次访问）＞ 产品默认 zh-Hans（账户同步待后端支持）
// - 首帧由 layout 内联脚本同步写入 <html lang dir>，避免闪烁；SSR 快照恒为 zh-Hans，
//   hydration 后 useSyncExternalStore 自动切到客户端快照（无 mismatch 报错）
// - 切换语言不刷新页面（保留输入草稿与当前对象，§8.2）；RTL 语言切换 <html dir>
// ============================================================

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from 'react'
import { DEFAULT_LANG, intlTag, isRtl, langByCode, matchBrowserLanguage } from './catalog'
import { createFormatter, type I18nFormatter } from './format'
import { STRINGS, ZH_ALL, type AllKey, type AllStrings } from './strings'

const LANG_KEY = 'mm.lang'
const LANG_TAG_KEY = 'mm.lang-tag'
const LANG_DIR_KEY = 'mm.dir'
const OUTPUT_KEY = 'mm.output-lang'
const REGION_KEY = 'mm.region'
const LANG_EVENT = 'mm:lang-change'

export interface I18nPrefs {
  /** 界面语言代码（catalog.code） */
  lang: string
  /** 研究输出语言（'' = 跟随界面语言） */
  outputLang: string
  /** 地区格式（'' = 跟随界面语言；值为 BCP47 tag） */
  region: string
}

function readStore(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function writeStore(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    /* 隐私模式忽略 */
  }
  window.dispatchEvent(new Event(LANG_EVENT))
}

/** 浏览器语言 → 目录内语言代码（仅首次访问无 mm.lang 时使用） */
function resolveInitialLang(): string {
  const stored = readStore(LANG_KEY)
  if (stored && langByCode(stored)) return stored
  const nav = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : []
  return matchBrowserLanguage(nav) ?? DEFAULT_LANG
}

function subscribe(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(LANG_EVENT, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(LANG_EVENT, callback)
  }
}

/** 客户端快照缓存（P0 修复）：useSyncExternalStore 的 getSnapshot 必须返回稳定引用，
 *  否则 React 每次检查都判定「快照已变化」→ forceStoreRerender 无限循环
 *  （Maximum update depth exceeded）。这里按值相等复用上一次对象引用；
 *  storage / mm:lang-change 事件触发重查时，值真正变化才会产生新引用 → 正常重渲染。 */
let prefsCache: I18nPrefs | null = null

/** 客户端快照：读 localStorage（首帧前由内联脚本同步过 DOM 属性） */
function getPrefs(): I18nPrefs {
  const lang = resolveInitialLang()
  const entry = langByCode(lang)
  const next: I18nPrefs = {
    lang,
    outputLang: readStore(OUTPUT_KEY),
    region: readStore(REGION_KEY),
    // entry 理论上必存在（resolveInitialLang 已归一），兜底走默认
    ...(entry ? {} : {}),
  }
  if (
    prefsCache &&
    prefsCache.lang === next.lang &&
    prefsCache.outputLang === next.outputLang &&
    prefsCache.region === next.region
  ) {
    return prefsCache
  }
  prefsCache = next
  return prefsCache
}

const SSR_PREFS: I18nPrefs = { lang: DEFAULT_LANG, outputLang: '', region: '' }

export function useI18nPrefs(): I18nPrefs {
  return useSyncExternalStore(subscribe, getPrefs, () => SSR_PREFS)
}

/** 写入界面语言：localStorage + <html lang dir> 立即生效（不刷新页面） */
export function setUiLang(code: string) {
  const entry = langByCode(code)
  if (!entry) return
  writeStore(LANG_KEY, entry.code)
  writeStore(LANG_TAG_KEY, entry.tag)
  writeStore(LANG_DIR_KEY, entry.dir)
  const root = document.documentElement
  root.lang = entry.tag
  root.dir = entry.dir
  root.dataset.lang = entry.code
  window.dispatchEvent(new Event(LANG_EVENT))
}

export function setOutputLang(code: string) {
  writeStore(OUTPUT_KEY, code)
}

export function setRegionFormat(tag: string) {
  writeStore(REGION_KEY, tag)
}

// ---------- 上下文 ----------

export interface I18nContextValue extends I18nPrefs {
  dir: 'ltr' | 'rtl'
  isRtl: boolean
  /** 翻译函数：缺失键回退 zh-Hans 完整句；{x} 参数替换 */
  t: (key: AllKey, params?: Record<string, string | number>) => string
  /** 地区格式化器（region 独立选择优先，否则跟随界面语言） */
  fmt: I18nFormatter
  /** 解析后的输出语言代码（'' → 界面语言） */
  resolvedOutputLang: string
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const prefs = useI18nPrefs()
  // 语言 → DOM 属性同步（水合后兜底）：镜像键 mm.lang-tag/mm.dir 缺失或跨标签页
  // 部分写入时，首帧内联脚本拿不到正确值；此处按当前偏好幂等修正 <html lang dir>（§8.5）
  useEffect(() => {
    const entry = langByCode(prefs.lang)
    if (!entry) return
    const root = document.documentElement
    if (root.lang !== entry.tag) root.lang = entry.tag
    if (root.dir !== entry.dir) root.dir = entry.dir
    if (root.dataset.lang !== entry.code) root.dataset.lang = entry.code
  }, [prefs.lang])
  const value = useMemo<I18nContextValue>(() => {
    const dir = isRtl(prefs.lang) ? 'rtl' : 'ltr'
    const res: Partial<AllStrings> | undefined = STRINGS[prefs.lang]
    const t: I18nContextValue['t'] = (key, params) => {
      // 回退链：当前语言 → zh-Hans 完整句（§8.6，不展示键名）
      let s = res?.[key] ?? ZH_ALL[key] ?? key
      if (params) {
        for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
      }
      return s
    }
    const localeTag = prefs.region || prefs.lang
    const resolvedOutputLang = prefs.outputLang || prefs.lang
    return {
      ...prefs,
      dir,
      isRtl: dir === 'rtl',
      t,
      fmt: createFormatter(localeTag),
      resolvedOutputLang,
    }
  }, [prefs])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('[i18n] useI18n 必须在 <I18nProvider> 内使用')
  return ctx
}

/** 无 Provider 兜底（极少数工具函数场景）：直接返回 zh-Hans 文案 */
export function safeT(key: AllKey, params?: Record<string, string | number>): string {
  let s = ZH_ALL[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
  }
  return s
}

export { intlTag }
