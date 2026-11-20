// ============================================================
// 猫猫fund · 语言目录（只收录完整翻译、保证可用的语言）
// - 联合国五常语言全部入库：中文（zh-Hans 基准 + zh-Hant 地区变体）、英语（en）、
//   法语（fr）、俄语（ru）；另含联合国官方语言西班牙语（es）
// - 每种语言的资源文件均为全键集完整覆盖（运行时不回退、不漏句）
// - code：产品语言标识（内部 key，唯一）；tag：BCP47（Intl 格式化用）
// - native：语言自称（选择器第一行展示）；name：简中名称（检索字段）
// ============================================================

export type LangDirection = 'ltr' | 'rtl'

export interface LangEntry {
  /** 规格语言标识（唯一 key） */
  code: string
  /** BCP47 标签（Intl 格式化用；force gregory + latn 由格式化层统一附加） */
  tag: string
  /** 语言自称 */
  native: string
  /** 简中名称（产品默认界面下的显示名） */
  name: string
  /** 书写方向 */
  dir: LangDirection
  /** 是否地区变体（选择器中明确标识） */
  regional?: boolean
}

export const LANGUAGES: LangEntry[] = [
  { code: 'zh-Hans', tag: 'zh-Hans', native: '简体中文', name: '简体中文', dir: 'ltr' },
  { code: 'zh-Hant-HK', tag: 'zh-Hant-HK', native: '繁體中文（香港）', name: '繁体中文（香港）', dir: 'ltr', regional: true },
  { code: 'zh-Hant-TW', tag: 'zh-Hant-TW', native: '繁體中文（台灣）', name: '繁体中文（台湾）', dir: 'ltr', regional: true },
  { code: 'en', tag: 'en', native: 'English', name: '英语', dir: 'ltr' },
  { code: 'fr', tag: 'fr', native: 'Français', name: '法语', dir: 'ltr' },
  { code: 'ru', tag: 'ru', native: 'Русский', name: '俄语', dir: 'ltr' },
  { code: 'es', tag: 'es', native: 'Español', name: '西班牙语', dir: 'ltr' },
]

/** 目录项数（开发校验：与实际数组一致、代码唯一，缺失/重复即抛错） */
export const LANGUAGE_COUNT = 7

function assertCatalog() {
  if (process.env.NODE_ENV !== 'production') {
    const codes = new Set<string>()
    if (LANGUAGES.length !== LANGUAGE_COUNT) {
      throw new Error(`[i18n] 语言目录必须恰好 ${LANGUAGE_COUNT} 项，当前 ${LANGUAGES.length}`)
    }
    for (const l of LANGUAGES) {
      if (codes.has(l.code)) throw new Error(`[i18n] 语言代码重复：${l.code}`)
      codes.add(l.code)
    }
  }
}
assertCatalog()

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]))

export function langByCode(code: string): LangEntry | undefined {
  return BY_CODE.get(code)
}

/** 产品默认语言（回退链终点）：简体中文 */
export const DEFAULT_LANG = 'zh-Hans'

/** RTL 语言集合（当前目录无 RTL 语言；保留接口以防后续扩充） */
export function isRtl(code: string): boolean {
  return langByCode(code)?.dir === 'rtl'
}

/**
 * 浏览器语言匹配（规格 §8.1 优先级：用户明确设置 > 账户偏好 > 浏览器匹配 > 产品默认）
 * 匹配规则：BCP47 精确匹配 → 去地区基础语言匹配（变体优先同文字）→ null
 */
export function matchBrowserLanguage(candidates: readonly string[]): string | null {
  for (const raw of candidates) {
    const c = raw.trim()
    if (!c) continue
    const exact = LANGUAGES.find((l) => l.tag.toLowerCase() === c.toLowerCase())
    if (exact) return exact.code
  }
  for (const raw of candidates) {
    const base = raw.trim().toLowerCase().split('-')[0]
    if (!base) continue
    // 同基础语言：优先非地区基础项（如 zh → zh-Hans），其次非地区变体，最后第一个地区变体
    const sameBase = LANGUAGES.filter((l) => l.tag.toLowerCase().split('-')[0] === base)
    if (sameBase.length === 0) continue
    const plain = sameBase.find((l) => !l.regional && l.tag.toLowerCase() === base)
    if (plain) return plain.code
    const variant = sameBase.find((l) => !l.regional) ?? sameBase[0]
    if (variant) return variant.code
  }
  return null
}

/**
 * 地区格式候选：跟随界面语言，或用户独立选择。
 * 返回 Intl locale tag（追加 -u-ca-gregory-nu-latn：金融语境固定公历 + 拉丁数字，
 * 区域格式变化不兑换币种、不改变亿元/元口径、不改报告期（规格 §8.5））。
 */
export function intlTag(code: string): string {
  const entry = langByCode(code)
  const tag = entry?.tag ?? 'zh-Hans'
  return `${tag}-u-ca-gregory-nu-latn`
}
