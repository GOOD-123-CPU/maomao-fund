// ============================================================
// 本文件由 scripts/gen-i18n.mjs 生成 — 请勿手工编辑
// 多语言界面资源（zh-Hans 为 strings.ts 基准，此处为其余语言覆盖）
// ============================================================

import { ZH_HANS, type CoreStrings } from './zh'

import ren from './resources/en.json'
import res from './resources/es.json'
import rfr from './resources/fr.json'
import rru from './resources/ru.json'
import rzh_Hant_HK from './resources/zh-Hant-HK.json'
import rzh_Hant_TW from './resources/zh-Hant-TW.json'

/** 各语言覆盖资源（缺失键运行时回退 zh-Hans 完整句，§8.6） */
const RESOURCES: Record<string, Partial<CoreStrings>> = {
  'en': ren as Partial<CoreStrings>,
  'es': res as Partial<CoreStrings>,
  'fr': rfr as Partial<CoreStrings>,
  'ru': rru as Partial<CoreStrings>,
  'zh-Hant-HK': rzh_Hant_HK as Partial<CoreStrings>,
  'zh-Hant-TW': rzh_Hant_TW as Partial<CoreStrings>,
}

/** 合并基准：每种语言拿到完整键集（完整句回退，不显示键名） */
export const RESOLVED: Record<string, CoreStrings> = {
  'zh-Hans': ZH_HANS,
  'en': { ...ZH_HANS, ...RESOURCES['en'] },
  'es': { ...ZH_HANS, ...RESOURCES['es'] },
  'fr': { ...ZH_HANS, ...RESOURCES['fr'] },
  'ru': { ...ZH_HANS, ...RESOURCES['ru'] },
  'zh-Hant-HK': { ...ZH_HANS, ...RESOURCES['zh-Hant-HK'] },
  'zh-Hant-TW': { ...ZH_HANS, ...RESOURCES['zh-Hant-TW'] },
}
