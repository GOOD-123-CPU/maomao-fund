'use client'

// 行情指挥条 — 专业终端行情表头：
// 顶部状态带（LIVE LED / 市场状态 LED / 行情时间戳 / 手动刷新）
// 指挥区（大号等宽最新价 + 闪烁动画 + 涨跌额/幅彩色三角 + 日内区间与 52 周位置条）
// 底部 12 项统计网格（移动端横滚）
// 实时行情（/api/quote 15s 轮询）优先，降级 meta.quote 存证时点快照
// 紧凑摘要模式（P2-01）：compact=true 时渲染单行 6 格摘要条（标的/价格/时间/评分/结论/数据质量），
// 默认收起，「展开详情」切换到完整网格视图；非 compact 行为与现状完全一致
// 结论状态统一走 PublishStatusBadge（发布轴徽章，STATUS-01 四轴收编）；文案全部 i18n
// 涨跌方向色保留 data-updown 红涨绿跌自动翻转（含 compact 短标签修复，不回退）

import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-react'
import type { QuoteSnapshot } from '@/lib/types'
import type { LiveQuote } from '@/lib/data/quotes'
import { useQuotes } from '@/hooks/use-quotes'
import { currencySymbol, formatPct } from '@/lib/client-utils'
import { fmtDateTime, fmtNum, scoreTone } from '@/components/research/bits'
import { OrderBookDepth } from '@/components/research/order-book'
import { PublishStatusBadge, type PublishState } from '@/components/ui/status-badge'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'

interface QuoteStripProps {
  stockName: string | null
  stockCode: string | null
  market: string | null
  snapshot: QuoteSnapshot | null
  /** 紧凑摘要条模式：单行 6 格 + 展开详情切换（研究完成/失败态由 research-view 传入） */
  compact?: boolean
  /** 综合评分（detail.decision.finalScore；旧会话无决策为 null → 「—」） */
  score?: number | null
  /** 结论发布状态（decision.publicationStatus；旧会话可能缺失 → 「—」） */
  conclusionStatus?: string | null
}

type QuoteSource = 'live' | 'snapshot' | 'none'
/** 市场时段判定结果：状态与港股标记分离，展示文案由 t() 按语言解析 */
type MarketState = { state: 'open' | 'break' | 'closed' | 'weekend'; hk: boolean }

/** 沪深 / 港股交易时段判定（Asia/Shanghai；周末休市） */
function marketSession(market: string | null): MarketState {
  const hk = (market ?? '').toUpperCase().includes('HK')
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date())
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    const wd = get('weekday')
    if (wd === 'Sat' || wd === 'Sun') return { state: 'weekend', hk }
    const mins = parseInt(get('hour'), 10) * 60 + parseInt(get('minute'), 10)
    const sessions: [number, number][] = hk
      ? [
          [570, 720],
          [780, 960],
        ]
      : [
          [570, 690],
          [780, 900],
        ]
    if (sessions.some(([a, b]) => mins >= a && mins < b)) return { state: 'open', hk }
    if (mins >= sessions[0][1] && mins < sessions[1][0]) return { state: 'break', hk }
    return { state: 'closed', hk }
  } catch {
    return { state: 'closed', hk }
  }
}

/** 方向三角（几何 SVG，非 emoji） */
function Tri({ up }: { up: boolean }) {
  return (
    <svg viewBox="0 0 8 8" className="size-2 shrink-0 fill-current" aria-hidden>
      <path d={up ? 'M4 0.8 L7.6 7.2 H0.4 Z' : 'M4 7.2 L0.4 0.8 H7.6 Z'} />
    </svg>
  )
}

function StatCell({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="stat-cell flex shrink-0 flex-col gap-0.5 sm:shrink sm:min-w-0">
      <span className="stat-cell__label micro-label whitespace-nowrap">{label}</span>
      <span className={cn('num whitespace-nowrap text-[13px] font-semibold', tone)}>{value}</span>
    </div>
  )
}

/** 紧凑摘要条单元格：micro-label + 内容（子元素自带语义与字号） */
function CompactCell({ label, short, children }: { label: string; /** 移动端短标签（<md）：避免双语微标签在窄格内溢出叠印 */ short?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="micro-label whitespace-nowrap text-xs">
        {short ? (
          <>
            <span className="md:hidden">{short}</span>
            <span className="hidden md:inline">{label}</span>
          </>
        ) : (
          label
        )}
      </span>
      {children}
    </div>
  )
}

/** 行情时间短格式 HH:mm：基于 fmtDateTime（YYYY-MM-DD HH:mm）取尾段；非标准口径原样展示（不虚构） */
function quoteTimeShort(t: string | null | undefined): string {
  const full = fmtDateTime(t)
  if (full === '—') return '—'
  const m = /(\d{2}:\d{2})(:\d{2})?$/.exec(full)
  if (m) return m[1]
  return full.length > 8 ? full.slice(0, 8) : full
}

/** 位置条：low —(昨收刻度)— high + 当前价游标 */
function RangeBar({
  label,
  low,
  high,
  pos,
  marker,
  markerTitle,
  note,
  posTone = 'bull',
}: {
  label: string
  low: number | null
  high: number | null
  pos: number | null
  marker?: number | null
  markerTitle?: string | null
  note?: string | null
  posTone?: 'bull' | 'bear'
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="micro-label">{label}</span>
        {note != null && <span className="num text-xs text-muted-foreground/80">{note}</span>}
      </div>
      <div className="flex items-center gap-2">
        <span className="num shrink-0 text-xs text-muted-foreground/70">{low != null ? fmtNum(low) : '—'}</span>
        <div
          className="relative h-[3px] min-w-0 flex-1 rounded-full bg-gradient-to-r from-bear/50 via-muted-foreground/25 to-bull/50"
          aria-hidden
        >
          {marker != null && (
            <span
              className="absolute top-1/2 h-[7px] w-px -translate-y-1/2 bg-foreground/50"
              style={{ left: `${marker}%` }}
              title={markerTitle ?? undefined}
            />
          )}
          {pos != null && (
            <span
              className={cn(
                'absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background ring-1 ring-border',
                posTone === 'bull' ? 'bg-bull' : 'bg-bear',
              )}
              style={{ left: `${pos}%` }}
            />
          )}
        </div>
        <span className="num shrink-0 text-xs text-muted-foreground/70">{high != null ? fmtNum(high) : '—'}</span>
      </div>
    </div>
  )
}

export function QuoteStrip({ stockName, stockCode, market, snapshot, compact = false, score = null, conclusionStatus = null }: QuoteStripProps) {
  const { t } = useI18n()
  const { quotes, flash, loading, refresh } = useQuotes(stockCode ? [stockCode] : [], 15_000)
  const [refreshing, setRefreshing] = useState(false)
  const [mkt, setMkt] = useState<MarketState | null>(null)
  // 紧凑摘要条展开态：默认收起（P2-01）；仅 compact=true 时生效
  const [expanded, setExpanded] = useState(false)

  // 市场状态：定时器回调中更新（避免 effect 体内同步 setState）
  useEffect(() => {
    let alive = true
    const update = () => {
      if (alive) setMkt(marketSession(market))
    }
    const t0 = setTimeout(update, 0)
    const t = setInterval(update, 30_000)
    return () => {
      alive = false
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [market])

  const handleRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await refresh()
    } finally {
      setRefreshing(false)
    }
  }, [refresh])

  const live: LiveQuote | undefined = stockCode ? quotes[stockCode] : undefined

  const source: QuoteSource = live ? 'live' : snapshot ? 'snapshot' : 'none'
  // P0-04：收盘后行情源仍返回最后快照，「轮询成功」≠「交易中」。
  // LIVE 徽标必须同时满足 数据可用 && 市场开盘中，否则降级为「收盘快照」，不再与「已收盘」状态同屏矛盾。
  const marketOpen = mkt?.state === 'open'
  // 市场状态展示文案（状态判定与文案解析分离，随界面语言切换）
  const mktLabel = !mkt
    ? 'MARKET —'
    : mkt.state === 'weekend'
      ? t('quote.mktWeekend')
      : mkt.state === 'open'
        ? (mkt.hk ? t('quote.mktHkOpen') : t('quote.mktOpen'))
        : mkt.state === 'break'
          ? t('quote.mktBreak')
          : t('quote.mktClosed')
  const price = live?.price ?? snapshot?.price ?? null
  const change = live?.change ?? snapshot?.change ?? null
  const changePct = live?.changePct ?? snapshot?.changePct ?? null
  const currency = live?.currency ?? snapshot?.currency ?? 'CNY'
  const sym = currencySymbol(currency)
  // 平盘不显示涨色：cp>0 涨 / cp<0 跌 / 0 平盘（muted，三角不渲染）
  const cp = changePct ?? 0
  const up = cp > 0
  const down = cp < 0
  const flashCls = stockCode ? (flash[stockCode] ?? '') : ''

  const low = live?.low ?? snapshot?.low ?? null
  const high = live?.high ?? snapshot?.high ?? null
  const prevClose = live?.prevClose ?? snapshot?.prevClose ?? null
  const rangePos =
    price != null && low != null && high != null && high > low
      ? Math.min(100, Math.max(0, ((price - low) / (high - low)) * 100))
      : null
  const prevPos =
    prevClose != null && low != null && high != null && high > low
      ? Math.min(100, Math.max(0, ((prevClose - low) / (high - low)) * 100))
      : null

  const low52w = live?.low52w ?? snapshot?.low52w ?? null
  const high52w = live?.high52w ?? snapshot?.high52w ?? null
  const pos52w =
    price != null && low52w != null && high52w != null && high52w > low52w
      ? Math.min(100, Math.max(0, ((price - low52w) / (high52w - low52w)) * 100))
      : null

  const volumeWan = live?.volume ?? snapshot?.volume ?? null // 手（A股/港股）或 股（美股）
  // LiveQuote.amount 实际单位 = 万元（A股）或货币原值（美股，恒为 0）：下方换算 /1e4→亿、/1e8→万亿 与「万」口径自洽，
  // 原变量名 amountYi（亿）为命名漂移，按实际单位更名 amountWan
  const amountWan = live?.amount ?? snapshot?.amount ?? null

  const stats: { label: string; value: string; tone?: string }[] = [
    { label: t('quote.statOpen'), value: price != null ? fmtNum(live?.open ?? snapshot?.open) : '—' },
    { label: t('quote.statPrevClose'), value: price != null ? fmtNum(prevClose) : '—' },
    {
      label: t('quote.statHigh'),
      value: price != null ? fmtNum(high) : '—',
      tone: high != null && prevClose != null && high >= prevClose ? 'text-bull' : undefined,
    },
    {
      label: t('quote.statLow'),
      value: price != null ? fmtNum(low) : '—',
      tone: low != null && prevClose != null && low < prevClose ? 'text-bear' : undefined,
    },
    {
      label: t('quote.statVolume'),
      value: volumeWan == null ? '—' : volumeWan >= 1e8 ? `${fmtNum(volumeWan / 1e8)}亿手` : `${fmtNum(volumeWan / 1e4)}万手`,
    },
    {
      label: t('quote.statAmount'),
      value: amountWan == null ? '—' : amountWan >= 1e8 ? `${fmtNum(amountWan / 1e8)}万亿` : `${fmtNum(amountWan / 1e4)}亿`,
    },
    {
      label: t('quote.statTurnover'),
      value: (() => {
        const t = live?.turnoverRate ?? snapshot?.turnoverRate ?? null
        return t == null ? '—' : `${fmtNum(t)}%`
      })(),
    },
    { label: t('quote.statPe'), value: fmtNum(live?.peTtm ?? snapshot?.peTtm) },
    { label: t('quote.statPb'), value: fmtNum(live?.pb ?? snapshot?.pb) },
    {
      label: t('quote.statMcap'),
      value: (live?.marketCap ?? snapshot?.marketCap) != null ? fmtNum(live?.marketCap ?? snapshot?.marketCap, 0) + '亿' : '—',
    },
    {
      label: t('quote.statHigh52'),
      value: fmtNum(high52w),
      tone: 'text-bull/80',
    },
    {
      label: t('quote.statLow52'),
      value: fmtNum(low52w),
      tone: 'text-bear/80',
    },
  ]

  const timeText = live?.time ?? snapshot?.time ?? null

  // ---------- 紧凑摘要条（P2-01）：单行 6 格 + 展开详情 ----------
  if (compact && !expanded) {
    if (!stockCode && !snapshot) {
      return (
        <section className="panel-flat px-4 py-2.5" aria-label={t('quote.aria')}>
          <div className="flex items-center gap-3">
            <span className="led shrink-0 text-pending" aria-hidden />
            <span className="micro-label shrink-0">{t('quote.waitingTarget')}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {t('quote.waitingBody')}
            </span>
          </div>
        </section>
      )
    }
    // 发布轴徽章：'已发布'/'待复核' 三元硬编码收编为 PublishStatusBadge（STATUS-01）
    const pub: PublishState | null =
      conclusionStatus === 'PUBLISHED' ? 'PUBLISHED' : conclusionStatus === 'REVIEW_REQUIRED' ? 'REVIEW_REQUIRED' : null
    return (
      <section className="panel-flat px-4 py-2.5" aria-label={t('quote.compactAria')}>
        <div className="flex items-center gap-3">
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-3 text-xs md:grid-cols-6">
            {/* 1 标的 */}
            <CompactCell label={t('quote.targetLabel')} short={t('quote.targetShort')}>
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate text-[13px] font-bold leading-tight">{stockName ?? '—'}</span>
                {stockCode && <span className="num shrink-0 text-xs text-muted-foreground"><bdi>{stockCode}</bdi></span>}
              </span>
            </CompactCell>
            {/* 2 价格：实时优先，降级存证价；涨跌方向色随用户涨跌偏好（▲▼ + text-bull/bear） */}
            <CompactCell label={t('quote.priceLabel')} short={t('quote.priceShort')}>
              <span className={cn('num flex min-w-0 items-baseline gap-1.5 text-[13px] font-bold leading-tight', flashCls)}>
                <span className="truncate"><bdi>{price != null ? `${sym}${fmtNum(price)}` : '—'}</bdi></span>
                {changePct != null && (
                  <span
                    className={cn('shrink-0 text-xs font-semibold', up ? 'text-bull' : down ? 'text-bear' : 'text-muted-foreground')}
                  >
                    {up ? '▲' : down ? '▼' : ''}
                    {formatPct(changePct)}
                  </span>
                )}
              </span>
            </CompactCell>
            {/* 3 时间 + 数据新鲜度 LED：交易中=LIVE（绿）· 已收盘=收盘快照（琥珀）· 降级=存证（琥珀） */}
            <CompactCell label={t('quote.timeLabel')} short={t('quote.timeShort')}>
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className={cn(
                    'shrink-0',
                    source === 'live' && marketOpen && 'led text-success',
                    (source === 'snapshot' || (source === 'live' && !marketOpen)) && 'led text-pending',
                    source === 'none' && 'size-1.5 rounded-full bg-muted-foreground/60',
                  )}
                  aria-hidden
                />
                <span className="num truncate text-xs leading-tight">{quoteTimeShort(timeText)}</span>
              </span>
            </CompactCell>
            {/* 4 评分：num 大一号；语义色与全站分数口径一致 */}
            <CompactCell label={t('quote.scoreLabel')} short={t('quote.scoreShort')}>
              <span
                className={cn(
                  'num text-[15px] font-extrabold leading-none',
                  score != null ? scoreTone(score).text : 'text-muted-foreground/50',
                )}
              >
                {score != null ? Math.round(score) : '—'}
              </span>
            </CompactCell>
            {/* 5 结论状态：发布轴徽章（无结论数据时仅显示 —，不虚构状态） */}
            <CompactCell label={t('quote.statusLabel')} short={t('quote.statusShort')}>
              {pub ? (
                <PublishStatusBadge state={pub} className="max-w-full" />
              ) : (
                <span className="truncate text-xs font-semibold leading-tight text-muted-foreground/50">—</span>
              )}
            </CompactCell>
            {/* 6 数据质量：交易中=实时行情 · 已收盘=收盘快照（P0-04：LIVE 与「已收盘」不再同时出现） */}
            <CompactCell label={t('quote.dataLabel')} short={t('quote.dataShort')}>
              <span
                className={cn(
                  'truncate text-xs font-medium leading-tight',
                  source === 'live' && marketOpen && 'text-success',
                  source === 'snapshot' && 'text-pending',
                  source === 'live' && !marketOpen && 'text-pending',
                  source === 'none' && 'text-muted-foreground/50',
                )}
              >
                {source === 'live' ? (marketOpen ? t('quote.dqLive') : t('quote.srcClosed')) : source === 'snapshot' ? t('quote.dqSnapshot') : '—'}
              </span>
            </CompactCell>
          </div>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md border border-border/70 px-2 text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            aria-expanded={false}
            aria-label={t('quote.expandAria')}
          >
            <ChevronDown className="size-3.5" aria-hidden />
            <span className="micro-label whitespace-nowrap text-xs">{t('quote.expand')}</span>
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="panel relative overflow-hidden px-5 py-4" aria-label={t('quote.aria')}>
      {!stockCode && !snapshot ? (
        /* 等待标的确认占位 */
        <div className="flex items-center gap-3 py-2">
          <span className="led text-pending" aria-hidden />
          <span className="micro-label">{t('quote.waitingTarget')}</span>
          <span className="text-sm text-muted-foreground">{t('quote.waitingBody')}</span>
        </div>
      ) : (
        <>
          {/* 顶部状态带：数据新鲜度与市场时段分开展示 */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/60 pb-2.5">
            <span
              className={cn(
                'flex items-center gap-1.5 rounded border px-1.5 py-0.5',
                source === 'live' && marketOpen && 'border-success/30 bg-success/10 text-success',
                (source === 'snapshot' || (source === 'live' && !marketOpen)) && 'border-pending/40 bg-pending/10 text-pending',
                source === 'none' && 'border-border bg-muted text-muted-foreground',
              )}
              aria-label={
                source === 'live'
                  ? (marketOpen ? t('quote.srcLiveAria') : t('quote.srcClosedAria'))
                  : source === 'snapshot' ? t('quote.srcSnapshotAria') : t('quote.srcNoneAria')
              }
            >
              <span
                className={cn(
                  source === 'live' && marketOpen && 'led text-success',
                  (source === 'snapshot' || (source === 'live' && !marketOpen)) && 'led text-pending',
                  source === 'none' && 'size-1.5 rounded-full bg-muted-foreground/60',
                )}
                aria-hidden
              />
              <span className="micro-label text-xs">
                {source === 'live'
                  ? (marketOpen ? 'LIVE' : t('quote.srcClosed'))
                  : source === 'snapshot' ? t('quote.srcCaptured') : 'OFF'}
              </span>
            </span>

            {/* 市场状态 LED */}
            <span
              className="micro-label flex items-center gap-1.5"
              aria-label={t('quote.mktAria', { state: mkt ? mktLabel : t('quote.detecting') })}
            >
              {mkt ? (
                <span
                  className={cn(
                    'led',
                    mkt.state === 'open' && 'text-success',
                    mkt.state === 'break' && 'text-pending',
                    (mkt.state === 'closed' || mkt.state === 'weekend') && 'text-muted-foreground/60',
                  )}
                  aria-hidden
                />
              ) : (
                <span className="size-1.5 rounded-full bg-muted-foreground/40" aria-hidden />
              )}
              {mktLabel}
            </span>

            {market && (
              <span className="micro-label hidden md:inline">
                {market} · {currency}
              </span>
            )}

            <div className="ms-auto flex items-center gap-2.5">
              {/* 紧凑模式展开后提供收起入口（回到单行摘要条；非 compact 时不存在） */}
              {compact && (
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="flex min-h-11 shrink-0 items-center gap-1 rounded border border-border/70 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                  aria-expanded={true}
                  aria-label={t('quote.collapseAria')}
                >
                  <ChevronUp className="size-3" aria-hidden />
                  {t('quote.collapse')}
                </button>
              )}
              <span className="num text-xs text-muted-foreground/70">
                {timeText ? t('quote.quoteTime', { time: timeText }) : 'QUOTE —'} · {source === 'snapshot' ? t('quote.srcEvidence') : t('quote.srcTencent')}
              </span>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing || !stockCode}
                className="flex size-6 items-center justify-center rounded border border-border/70 text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:opacity-50"
                aria-label={t('quote.refreshAria')}
                title={t('quote.refreshAria')}
              >
                <RefreshCw className={cn('size-3', refreshing && 'animate-spin')} aria-hidden />
              </button>
            </div>
          </div>

          {/* 指挥区：标的 + 大价格 + 区间位置 */}
          <div className="flex min-w-0 flex-col gap-4 pt-3.5 xl:flex-row xl:items-center">
            <div className="flex min-w-0 flex-wrap items-end gap-x-5 gap-y-3 xl:w-[24rem] xl:shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-lg font-bold tracking-tight sm:text-xl">{stockName ?? t('quote.researching')}</h2>
                  {stockCode && <span className="num text-xs text-muted-foreground">{stockCode}</span>}
                  {market && (
                    <span className="micro-label rounded border border-border/80 bg-muted/50 px-1.5 py-0.5">{market}</span>
                  )}
                </div>
                <span className="micro-label mt-1.5 block">{t('quote.realtimeLabel')}</span>
              </div>

              {/* aria-live 不包住 15s 轮询的大价格（读屏用户会被周期性打断）；
                  价格语义由下方 sr-only 摘要承担，仅随结构变化（价格从无到有/标的切换）播报 */}
              <div className="flex items-end gap-2.5">
                {loading && price == null ? (
                  <Skeleton className="h-10 w-36" />
                ) : (
                  <span
                    key={price ?? 'na'}
                    className={cn(
                      'num text-4xl font-extrabold leading-none tracking-tight sm:text-[2.75rem]',
                      flashCls,
                    )}
                  >
                    {price != null ? `${sym}${fmtNum(price)}` : '—'}
                  </span>
                )}
                {change != null && (
                  <span
                    className={cn(
                      'num flex items-center gap-1.5 pb-0.5 text-sm font-bold',
                      up ? 'text-bull' : down ? 'text-bear' : 'text-muted-foreground',
                    )}
                  >
                    {up || down ? <Tri up={up} /> : null}
                    <span>
                      {up ? '+' : ''}
                      {fmtNum(change)}
                    </span>
                    <span className="text-xs font-semibold">{changePct != null ? formatPct(changePct) : '—'}</span>
                  </span>
                )}
              </div>
            </div>

            {/* 日内区间 + 52 周位置 */}
            <div className="grid min-w-0 flex-1 gap-x-8 gap-y-3.5 border-border/60 sm:grid-cols-2 xl:border-s xl:ps-6">
              <RangeBar
                label={t('quote.dayRange')}
                low={low}
                high={high}
                pos={rangePos}
                marker={prevPos}
                markerTitle={t('quote.statPrevClose')}
                note={rangePos != null ? `${Math.round(rangePos)}%` : null}
                posTone={up ? 'bull' : down ? 'bear' : 'bull'}
              />
              <RangeBar
                label={t('quote.w52Range')}
                low={low52w}
                high={high52w}
                pos={pos52w}
                note={pos52w != null ? `${Math.round(pos52w)}%` : null}
              />
            </div>
          </div>

          {/* 统计网格（移动端横滚） */}
          <div className="mt-4 border-t border-border/60 pt-3">
            <div className="nice-scroll -mx-1 flex gap-x-5 gap-y-2.5 overflow-x-auto px-1 py-0.5 sm:grid sm:grid-cols-3 sm:overflow-visible md:grid-cols-4 lg:grid-cols-6">
              {stats.map((s) => (
                <StatCell key={s.label} label={s.label} value={s.value} tone={s.tone} />
              ))}
            </div>
          </div>

          {/* 盘口深度：仅交易中的实时行情渲染（示意档位，诚实标注）；收盘后不基于最后价制造伪盘口 */}
          {source === 'live' && live && marketOpen && <OrderBookDepth quote={live} />}
        </>
      )}
    </section>
  )
}
