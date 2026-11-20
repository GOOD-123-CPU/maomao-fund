// 终端 UI 共享常量与格式化工具
// 收敛此前散落在 market-pulse / market-monitor / index-detail-dialog / recent-sessions /
// index-encyclopedia-dialog / universe-board-dialog / slang-dialog 中的重复实现。

/** 指数点位：千分位 + 固定 2 位小数，空值安全 */
export function fmtIdx(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 涨跌额：带符号 2 位小数，空值安全 */
export function fmtChange(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return ''
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`
}

/** 成交量：中文单位（亿/万），空值与非正数安全 */
export function fmtVolume(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return '—'
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`
  if (v >= 1e4) return `${(v / 1e4).toFixed(2)}万`
  return v.toLocaleString('zh-CN')
}

/** 行情时间：腾讯 'yyyy-MM-dd HH:mm:ss' / 雅虎 ISO → HH:mm:ss */
export function fmtQuoteTime(t: string | null | undefined): string {
  if (!t) return '--:--'
  if (t.includes('T')) {
    const d = new Date(t)
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
    }
  }
  const hm = t.includes(' ') ? (t.split(' ')[1] ?? '') : t
  return hm.slice(0, 8) || '--:--'
}

/**
 * micro chip 字形（全站统一的终端小徽章）。
 * 注意：.micro-label 为 unlayered CSS，颜色会被 utilities 层覆写，
 * 故此处用显式 utility 组合复刻其字形，颜色由调用方以 text-* 指定。
 */
export const CHIP_CLS =
  'num inline-flex shrink-0 items-center whitespace-nowrap rounded-sm px-1 py-px text-xs font-semibold uppercase tracking-[0.14em]'
