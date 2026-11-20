/**
 * 服务端时间口径统一（P0-04）：全链路统一以「北京时间 UTC+8」呈现给模型与报告。
 *
 * 数据契约中存在两类时间戳：
 * - ISO 带时区（capturedAt / createdAt 等内部时间）→ 转换为北京墙钟呈现
 * - 腾讯/新浪行情时间（"2026-11-12 16:14:58"，无时区后缀）→ 语义即北京时间，原样呈现
 * 这样报告正文里的「研究时点」与行情「行情时间」直接可比，消除 UTC 原文造成的伪未来观感。
 */

/** 北京墙钟格式化：ISO/Date → "YYYY-MM-DD HH:mm（北京时间）"；无效值返回 null */
export function fmtBeijing(input: string | Date | null | undefined): string | null {
  if (input == null || input === '') return null
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return null
  const p = (n: number): string => String(n).padStart(2, '0')
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d)
    const get = (t: string) => parts.find((x) => x.type === t)?.value ?? ''
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
  } catch {
    return null
  }
}

/** 面向模型/报告的一行式时间戳：无效时回退原字符串（绝不虚构） */
export function beijingStamp(input: string | Date | null | undefined): string {
  const formatted = fmtBeijing(input)
  if (formatted) return `${formatted}（北京时间 UTC+8）`
  if (typeof input === 'string' && input.trim()) return input.trim()
  return '时间未登记'
}
