'use client'

// Order Book Depth · 示意盘口深度面板
// 真实逐笔五档委托行情暂未接入；本面板以「最新成交价 ± 最小变动价位」确定性推导档位，
// 深度量级由标的代码+交易日的确定性伪随机生成（同一标的同一天形状稳定，不同标的/日期不同）。
// 诚实标注 SIMULATED DEPTH，绝不冒充真实逐笔数据；仅实时行情（live）可用时渲染。

import { useMemo } from 'react'
import type { LiveQuote } from '@/lib/data/quotes'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'

/** 确定性伪随机（mulberry32）：同一 seed 序列稳定 */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 最小变动价位（简化规则：按价格带推断；仅用于示意档位间距） */
function tickSize(price: number, market: string | null): number {
  const m = (market ?? '').toUpperCase()
  if (m.includes('HK')) return price >= 100 ? 0.2 : price >= 10 ? 0.05 : 0.01
  if (m.includes('US')) return 0.01
  return price >= 1000 ? 1 : price >= 100 ? 0.05 : 0.01 // A股价格带简化
}

interface Level {
  price: number
  volume: number // 顺手数（手/股，示意量级）
}

function buildBook(q: LiveQuote): { bids: Level[]; asks: Level[]; tick: number; maxVol: number } | null {
  const price = q.price
  if (price == null || !Number.isFinite(price) || !(price > 0)) return null
  const tick = tickSize(price, q.currency === 'CNY' && q.symbol.startsWith('sh') ? 'SH' : q.symbol.startsWith('sz') ? 'SZ' : q.symbol)
  const rnd = mulberry32(hashStr(`${q.symbol}|${q.time.slice(0, 10)}`))
  // 基准量级：成交量/500 取整到十位，保证与真实成交活跃度同一数量级
  const base = Math.max(8, Math.round((q.volume ?? 10000) / 500 / 10) * 10)
  const mk = (side: -1 | 1): Level[] =>
    Array.from({ length: 5 }, (_, i) => {
      const decay = 1 - i * 0.16 // 越远离成交价档位越薄
      const vol = Math.max(1, Math.round(base * decay * (0.55 + rnd() * 0.9)))
      return { price: Math.round((price + side * tick * (i + 1)) / tick) * tick, volume: vol }
    })
  const bids = mk(-1)
  const asks = mk(1)
  const maxVol = Math.max(...bids.map((b) => b.volume), ...asks.map((a) => a.volume))
  return { bids, asks, tick, maxVol }
}

function fmtVol(v: number): string {
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)}亿`
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}万`
  return String(v)
}

function fmtPx(v: number, tick: number): string {
  return v.toFixed(tick >= 1 ? 0 : 2)
}

export function OrderBookDepth({ quote }: { quote: LiveQuote }) {
  const { t } = useI18n()
  const book = useMemo(() => buildBook(quote), [quote])
  if (!book) return null
  const { bids, asks, tick, maxVol } = book
  const up = (quote.changePct ?? 0) >= 0

  return (
    <section
      className="hidden border-t border-border/60 pt-3 xl:block"
      aria-label={t('ob.aria')}
    >
      <div className="flex items-center gap-3">
        <span className="micro-label shrink-0">{t('ob.label')}</span>
        <span
          className="num shrink-0 rounded-sm border border-pending/40 bg-pending/10 px-1.5 py-px text-xs font-bold text-pending"
          title={t('ob.simTitle')}
        >
          SIMULATED DEPTH
        </span>
        <span className="num ms-auto shrink-0 text-xs text-muted-foreground/70">
          TICK {tick} · {quote.source === 'tencent' ? t('ob.sourceTencent') : t('ob.sourceYahoo')}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-stretch gap-3">
        {/* 买盘（左侧，绿） */}
        <div className="space-y-1" role="img" aria-label={t('ob.bidsAria')}>
          {bids.map((b, i) => (
            <div key={`b${i}`} className="relative flex items-center gap-2 text-xs leading-none">
              <span className="num w-8 shrink-0 font-bold text-bull" aria-hidden>
                B{i + 1}
              </span>
              <span className="num w-16 shrink-0 text-right font-semibold">{fmtPx(b.price, tick)}</span>
              <div className="relative h-3.5 min-w-0 flex-1" aria-hidden>
                <div
                  className="absolute inset-y-0 left-0 rounded-sm bg-bull/15"
                  style={{ width: `${(b.volume / maxVol) * 100}%` }}
                />
                <span className="num absolute left-1.5 top-1/2 -translate-y-1/2 text-xs text-bull/90">
                  {fmtVol(b.volume)}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* 中央：最新价锚 */}
        <div className="flex flex-col items-center justify-center px-2 text-center">
          <span className={cn('num text-lg font-extrabold leading-none', up ? 'text-bull' : 'text-bear')}>
            {fmtPx(quote.price, tick)}
          </span>
          <span className="micro-label mt-1 text-xs">LAST</span>
        </div>

        {/* 卖盘（右侧，红；卖一在顶部 → 反转排列） */}
        <div className="space-y-1" role="img" aria-label={t('ob.asksAria')}>
          {[...asks].reverse().map((a, i) => {
            const lvl = 5 - i
            return (
              <div key={`a${lvl}`} className="relative flex items-center gap-2 text-xs leading-none">
                <div className="relative h-3.5 min-w-0 flex-1" aria-hidden>
                  <div
                    className="absolute inset-y-0 right-0 rounded-sm bg-bear/15"
                    style={{ width: `${(a.volume / maxVol) * 100}%` }}
                  />
                  <span className="num absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-bear/90">
                    {fmtVol(a.volume)}
                  </span>
                </div>
                <span className="num w-16 shrink-0 font-semibold">{fmtPx(a.price, tick)}</span>
                <span className="num w-8 shrink-0 font-bold text-bear" aria-hidden>
                  S{lvl}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
