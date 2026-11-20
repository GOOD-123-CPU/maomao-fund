// ============================================================
// 猫猫fund · 地区格式化层（规格 §8.5）
// - 数字只做展示格式化；公式运算继续使用原始精度（不解析本地化字符串）
// - 金融语境固定公历 + 拉丁数字（-u-ca-gregory-nu-latn）
// - 区域格式变化不兑换币种、不改变亿元/元口径、不改报告期
// ============================================================

import { intlTag } from './catalog'

export type I18nFormatter = {
  /** locale tag（如 en-US-u-ca-gregory-nu-latn） */
  locale: string
  /** 普通数字（自动分组；最多 2 位小数，不补零） */
  num: (v: number, opts?: Intl.NumberFormatOptions) => string
  /** 固定小数位数字（表格对齐用） */
  numFixed: (v: number, digits?: number) => string
  /** 百分比：输入 12.3 表示 12.3% */
  pct: (v: number, digits?: number) => string
  /** 日期（2026-11-13） */
  date: (d: Date | string | number) => string
  /** 日期 + 时分 */
  dateTime: (d: Date | string | number) => string
  /** 相对时间（3 分钟前 / in 2 hours…） */
  relTime: (d: Date | string | number) => string
}

function toDate(d: Date | string | number): Date {
  return d instanceof Date ? d : new Date(d)
}

/** 有效相对秒数（负数=过去） */
function relSeconds(d: Date): number {
  return Math.round((d.getTime() - Date.now()) / 1000)
}

const REL_DIVS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
]

export function createFormatter(localeTag: string): I18nFormatter {
  const locale = intlTag(localeTag)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  return {
    locale,
    num: (v, opts = {}) => {
      try {
        return new Intl.NumberFormat(locale, { maximumFractionDigits: 2, ...opts }).format(v)
      } catch {
        return String(v)
      }
    },
    numFixed: (v, digits = 2) => {
      try {
        return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)
      } catch {
        return v.toFixed(digits)
      }
    },
    pct: (v, digits = 1) => `${new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)}%`,
    date: (d) => {
      try {
        return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }).format(toDate(d))
      } catch {
        return toDate(d).toISOString().slice(0, 10)
      }
    },
    dateTime: (d) => {
      try {
        return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(toDate(d))
      } catch {
        return toDate(d).toISOString().slice(0, 16).replace('T', ' ')
      }
    },
    relTime: (d) => {
      const secs = relSeconds(toDate(d))
      const abs = Math.abs(secs)
      if (abs < 45) return rtf.format(secs, 'second')
      for (const [unit, div] of REL_DIVS) {
        if (abs >= div) return rtf.format(Math.round(secs / div), unit)
      }
      return rtf.format(Math.round(secs / 60), 'minute')
    },
  }
}
