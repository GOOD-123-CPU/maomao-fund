'use client'

// 总览 Tab — 旗舰布局（12 栏网格）：
// Row 0: REPORT-01 研究摘要卡（复核状态 → 本轮回答 → 关键证据 → 反证和缺口 → 下一步，缺项标注「未提供」）
// Row A: 日K 线终端图（lightweight-charts v5，数据流勿动）+ AI 决策摘要卡
// Row B: 研究计划 / 实时新闻时间轴 / 量化读数（指标网格 + 一句话解读）
// Row C: DATA PROVENANCE 数据溯源条（实时行情 / 快照 / 新闻来源标记）
// 深层数据（技术指标、完整新闻、来源登记）保留在展开/滚动区域，默认视图为摘要层级。

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, BrainCircuit, Clock, ClipboardList, Database, Newspaper, Radar, RefreshCw, ShieldAlert, Sigma } from 'lucide-react'
import { createChart, CandlestickSeries, HistogramSeries, LineSeries, CrosshairMode, ColorType } from 'lightweight-charts'
import type { IChartApi, ISeriesApi, Time } from 'lightweight-charts'
import { useTheme } from 'next-themes'
import { useUpdownMode } from '@/hooks/use-updown'
import type { KlineBar } from '@/lib/data/quotes'
import type { AgentDTO, DecisionDTO, NewsItem, ResearchDetailDTO } from '@/lib/types'
import { detailNum, ratingTone, scoreBarClass } from '@/lib/client-utils'
import { ConfidenceBar, DataUnavailable, EvidenceTrailChips, RadialGauge, fmtDateTime, fmtNum } from '@/components/research/bits'
import { useI18n } from '@/lib/i18n/provider'
import { PublishStatusBadge } from '@/components/ui/status-badge'
import { cn } from '@/lib/utils'
import type { ResearchConclusion } from '@/lib/research/discussion'
import { ResearchDecision } from '@/components/research/research-decision'
import { Skeleton } from '@/components/ui/skeleton'

// ---------- 日K 线终端图 ----------

const RANGES = [60, 120, 250] as const
type Range = (typeof RANGES)[number]

/** 计算简单移动平均序列 */
function computeMA(closes: number[], windowSize: number): (number | null)[] {
  const out: (number | null)[] = []
  let sum = 0
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i]
    if (i >= windowSize) sum -= closes[i - windowSize]
    out.push(i >= windowSize - 1 ? sum / windowSize : null)
  }
  return out
}

function KlineCard({ code }: { code: string }) {
  const { t } = useI18n()
  const [range, setRange] = useState<Range>(120)
  const [data, setData] = useState<{ range: Range; bars: KlineBar[] } | null>(null)
  const [failed, setFailed] = useState(false)
  // 手动重试：bump 后重新拉取（失败不再只能靠切周期绕过）
  const [refreshKey, setRefreshKey] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)

  // 数据获取：range / code 变化时重新拉取（setState 仅在异步回调中调用）
  useEffect(() => {
    if (!code) return
    let cancelled = false
    fetch(`/api/kline?code=${encodeURIComponent(code)}&days=${range}`, { cache: 'no-store' })
      .then((r) => r.json() as Promise<{ kline?: KlineBar[] }>)
      .then((d) => {
        if (cancelled) return
        const bars = Array.isArray(d.kline) ? d.kline : []
        setData({ range, bars })
        setFailed(false)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [code, range, refreshKey])

  // range 切换期旧数据视为过期，展示 shimmer
  const bars = data && data.range === range ? data.bars : null
  const phase: 'loading' | 'ok' | 'empty' | 'error' = failed
    ? 'error'
    : bars == null
      ? 'loading'
      : bars.length > 0
        ? 'ok'
        : 'empty'

  // 图表架构：创建一次 + 增量 setData（切换周期不再销毁重建，保留十字线/缩放状态）+ 主题切换 applyOptions 重上色
  const seriesRef = useRef<{
    candle: ISeriesApi<'Candlestick'>
    volume: ISeriesApi<'Histogram'>
    ma20: ISeriesApi<'Line'>
    ma60: ISeriesApi<'Line'>
  } | null>(null)
  const { resolvedTheme } = useTheme()
  const [updown] = useUpdownMode()
  // 终端色板：首帧从主题推导（dark-first），切换明暗 / 涨跌配色时重算并由下方 effect 同步
  const chartColors = useMemo(() => {
    const dark = resolvedTheme !== 'light'
    const flip = updown === 'intl'
    return {
      // V3 平静市场色：跟随涨跌偏好翻转（dark cn 上=#E0928A / 下=#82C7A7；light cn 上=#C25B50 / 下=#2E7D5B）
      bull: dark ? (flip ? '#82C7A7' : '#E0928A') : flip ? '#2E7D5B' : '#C25B50',
      bear: dark ? (flip ? '#E0928A' : '#82C7A7') : flip ? '#C25B50' : '#2E7D5B',
      hold: dark ? '#ddb67b' : '#9a7428',
      risk: dark ? '#da9580' : '#ad5a45',
      mutedText: dark ? 'rgba(238,240,242,0.55)' : 'rgba(40,42,46,0.6)',
      hairline: dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)',
      grid: dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)',
      volUp: dark ? (flip ? 'rgba(130,199,167,0.45)' : 'rgba(224,146,138,0.45)') : flip ? 'rgba(46,125,91,0.4)' : 'rgba(194,91,80,0.4)',
      volDown: dark ? (flip ? 'rgba(224,146,138,0.45)' : 'rgba(130,199,167,0.45)') : flip ? 'rgba(194,91,80,0.4)' : 'rgba(46,125,91,0.4)',
    }
  }, [resolvedTheme, updown])
  // 创建期读色板用（effect 空依赖且不因主题重建图表）；每次提交后同步最新色板，不在渲染期写 ref
  const chartColorsRef = useRef(chartColors)
  useEffect(() => {
    chartColorsRef.current = chartColors
  })
  const barsRef = useRef<KlineBar[] | null>(null)

  // 创建阶段：仅挂载时执行一次；卸载时 remove 释放画布
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const c = chartColorsRef.current
    const chart = createChart(el, {
      autoSize: false,
      width: el.clientWidth,
      height: el.clientHeight || 340,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: c.mutedText,
        fontSize: 11,
      },
      grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
      rightPriceScale: { borderColor: c.hairline, scaleMargins: { top: 0.06, bottom: 0.24 } },
      timeScale: { borderColor: c.hairline, rightOffset: 4 },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { locale: 'zh-CN' },
    })
    chartRef.current = chart
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: c.bull,
      downColor: c.bear,
      wickUpColor: c.bull,
      wickDownColor: c.bear,
      borderVisible: false,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    })
    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: 'vol',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    })
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    const ma20 = chart.addSeries(LineSeries, {
      color: c.hold,
      lineWidth: 1,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    })
    const ma60 = chart.addSeries(LineSeries, {
      color: c.risk,
      lineWidth: 1,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    })
    seriesRef.current = { candle, volume, ma20, ma60 }

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect) return
      chart.applyOptions({ width: Math.max(80, Math.floor(rect.width)), height: Math.max(160, Math.floor(rect.height)) })
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      chartRef.current = null
      seriesRef.current = null
      chart.remove()
    }
  }, [])

  // 数据阶段：bars 变化时只做 setData 增量更新 + fitContent（交叉线与缩放不丢失）
  useEffect(() => {
    const s = seriesRef.current
    if (!s || !bars || bars.length === 0) return
    barsRef.current = bars
    const c = chartColorsRef.current
    s.candle.setData(
      bars.map((k) => ({ time: k.date as Time, open: k.open, high: k.high, low: k.low, close: k.close })),
    )
    s.volume.setData(
      bars.map((k) => ({
        time: k.date as Time,
        value: k.volume,
        color: k.close >= k.open ? c.volUp : c.volDown,
      })),
    )
    const closes = bars.map((k) => k.close)
    s.ma20.setData(
      computeMA(closes, 20)
        .map((v, i) => ({ time: bars[i].date as Time, value: v }))
        .filter((p): p is { time: Time; value: number } => p.value != null),
    )
    s.ma60.setData(
      computeMA(closes, 60)
        .map((v, i) => ({ time: bars[i].date as Time, value: v }))
        .filter((p): p is { time: Time; value: number } => p.value != null),
    )
    chartRef.current?.timeScale().fitContent()
  }, [bars])

  // 主题阶段：明暗切换时 applyOptions 重上色（不重建、不重置用户视窗），成交量按新色板重刷
  useEffect(() => {
    const chart = chartRef.current
    const s = seriesRef.current
    if (!chart || !s) return
    const c = chartColors
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: c.mutedText,
        fontSize: 11,
      },
      grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
      rightPriceScale: { borderColor: c.hairline },
      timeScale: { borderColor: c.hairline },
    })
    s.candle.applyOptions({ upColor: c.bull, downColor: c.bear, wickUpColor: c.bull, wickDownColor: c.bear })
    s.ma20.applyOptions({ color: c.hold })
    s.ma60.applyOptions({ color: c.risk })
    const currentBars = barsRef.current
    if (currentBars && currentBars.length > 0) {
      s.volume.setData(
        currentBars.map((k) => ({
          time: k.date as Time,
          value: k.volume,
          color: k.close >= k.open ? c.volUp : c.volDown,
        })),
      )
    }
  }, [chartColors])

  const last = bars && bars.length > 0 ? bars[bars.length - 1] : null
  const dayUp = last ? last.close >= last.open : true
  // MA 尾值：useMemo 依赖 bars，避免每次 render 重复计算 computeMA
  const { ma20Last, ma60Last } = useMemo(() => {
    const closes = bars && bars.length > 0 ? bars.map((k) => k.close) : []
    return {
      ma20Last: closes.length >= 20 ? (computeMA(closes, 20).at(-1) ?? null) : null,
      ma60Last: closes.length >= 60 ? (computeMA(closes, 60).at(-1) ?? null) : null,
    }
  }, [bars])

  return (
    <section className="panel flex h-full flex-col p-5" aria-label={t('ov.klineAria')}>
      {/* 头部：终端标签 + 周期分段切换 + OHLC 读数 */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border/50 pb-2.5">
        <div className="flex items-center gap-2.5">
          <span className="micro-label">{t('ov.klineLabel')}</span>
          <div className="flex overflow-hidden rounded-md border border-border/70" role="group" aria-label={t('ov.klineRangeGroup')}>
            {RANGES.map((r, i) => (
              <button
                key={r}
                type="button"
                aria-pressed={r === range}
                onClick={() => setRange(r)}
                className={cn(
                  'num min-h-8 px-2.5 py-0.5 text-xs transition-colors',
                  i > 0 && 'border-s border-border/70',
                  r === range
                    ? 'bg-primary/15 text-primary'
                    : 'bg-muted/40 text-muted-foreground hover:text-foreground',
                )}
              >
                {t('ov.klineDays', { days: r })}
              </button>
            ))}
          </div>
        </div>
        {last && (
          <div className="num flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {(['O', 'H', 'L', 'C'] as const).map((tag) => {
              const v = tag === 'O' ? last.open : tag === 'H' ? last.high : tag === 'L' ? last.low : last.close
              return (
                <span key={tag} className={cn('flex items-center gap-1', dayUp ? 'text-bull' : 'text-bear')}>
                  <span className="text-muted-foreground">{tag}</span>
                  {fmtNum(v)}
                </span>
              )
            })}
            <span className="text-muted-foreground">{last.date}</span>
          </div>
        )}
      </div>

      {/* 图表容器 */}
      <div className="relative min-h-[300px] flex-1 sm:min-h-[340px]">
        <div ref={containerRef} className="absolute inset-0" />
        {phase === 'loading' && (
          <div className="shimmer absolute inset-0 rounded-lg border border-border/50 bg-muted/20" aria-label={t('ov.klineLoading')} />
        )}
        {(phase === 'empty' || phase === 'error') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/10 px-6 text-center">
            <Database className="size-5 text-muted-foreground/40" aria-hidden />
            <p className="text-sm font-medium text-foreground/80">
              {phase === 'error' ? t('ov.klineFetchFail') : t('ov.klineNoHistory')}
            </p>
            <p className="num text-xs leading-4 text-muted-foreground/70">
              {phase === 'error' ? t('ov.klineErrorTag') : t('ov.klineEmptyTag')}
            </p>
            {phase === 'error' && (
              <button
                type="button"
                onClick={() => {
                  setFailed(false)
                  setRefreshKey((k) => k + 1)
                }}
                className="num mt-1 flex min-h-11 items-center gap-1.5 rounded border border-border/70 bg-muted/40 px-3 text-xs text-foreground/80 transition-colors hover:border-foreground/30 hover:text-foreground"
              >
                <RefreshCw className="size-3" aria-hidden />
                {t('common.retry')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* MA 图例 */}
      <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-border/50 pt-2">
        <span className="num flex items-center gap-1.5 text-xs text-pending">
          <span className="h-px w-4 bg-pending" aria-hidden />
          MA20 {ma20Last != null ? fmtNum(ma20Last) : '—'}
        </span>
        <span className="num flex items-center gap-1.5 text-xs text-risk">
          <span className="h-px w-4 bg-risk" aria-hidden />
          MA60 {ma60Last != null ? fmtNum(ma60Last) : '—'}
        </span>
        <span className="micro-label ms-auto hidden sm:inline">Source: 腾讯财经 · 10min 缓存</span>
      </div>
    </section>
  )
}

// ---------- 主题研究情报面板（未绑定单一可交易标的时替换日K终端图） ----------

function ThematicOverviewCard({
  query,
  stockName,
  focus,
  plan,
  news,
  agents,
}: {
  query: string
  stockName: string | null
  focus: string | null | undefined
  plan: string[]
  news: NewsItem[]
  agents: AgentDTO[]
}) {
  const { t } = useI18n()
  // 情绪分布
  const senti = { positive: 0, negative: 0, neutral: 0 }
  for (const n of news) {
    if (n.sentiment === 'positive') senti.positive += 1
    else if (n.sentiment === 'negative') senti.negative += 1
    else senti.neutral += 1
  }
  const sentiTotal = news.length
  // Agent 观点与投票共识
  const scored = agents.filter((a) => a.score != null)
  const avgScore = scored.length > 0 ? Math.round(scored.reduce((s, a) => s + (a.score ?? 0), 0) / scored.length) : null
  const votes = { BUY: 0, HOLD: 0, SELL: 0 }
  for (const a of agents) {
    if (a.vote === 'BUY' || a.vote === 'HOLD' || a.vote === 'SELL') votes[a.vote] += 1
  }
  const voteTotal = votes.BUY + votes.HOLD + votes.SELL
  // 新闻来源分布 TOP3
  const srcCount = new Map<string, number>()
  for (const n of news) {
    let host = n.source
    try {
      if (n.url) host = new URL(n.url).hostname.replace(/^www\./, '')
    } catch {
      /* 保留 source */
    }
    srcCount.set(host, (srcCount.get(host) ?? 0) + 1)
  }
  const topSources = [...srcCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const srcMax = topSources[0]?.[1] ?? 1

  const stats: { label: string; value: string; sub: React.ReactNode }[] = [
    {
      label: t('ov.themeStatNews'),
      value: String(news.length),
      sub: (
        <span className="num text-xs">
          <span className="text-bull">POS {senti.positive}</span>
          <span className="mx-1 text-muted-foreground/50">/</span>
          <span className="text-bear">NEG {senti.negative}</span>
        </span>
      ),
    },
    {
      label: t('ov.themeStatPlan'),
      value: String(plan.length || '—'),
      sub: <span className="num text-xs text-muted-foreground">{t('ov.themeStatPlanSub')}</span>,
    },
    {
      label: t('ov.themeStatViews'),
      value: scored.length > 0 ? String(scored.length) : '—',
      sub:
        avgScore != null ? (
          <span className="num text-xs text-muted-foreground">
            {t('ov.themeStatViewsAvg', { score: avgScore })}
          </span>
        ) : (
          <span className="num text-xs text-muted-foreground">{t('ov.themeStatViewsPending')}</span>
        ),
    },
    {
      label: t('ov.themeStatVotes'),
      value: voteTotal > 0 ? String(voteTotal) : '—',
      sub: (
        <span className="num text-xs">
          <span className="text-bull">B {votes.BUY}</span>
          <span className="mx-1 text-muted-foreground/50">·</span>
          <span className="text-hold">H {votes.HOLD}</span>
          <span className="mx-1 text-muted-foreground/50">·</span>
          <span className="text-bear">S {votes.SELL}</span>
        </span>
      ),
    },
  ]

  return (
    <section
      className="panel flex h-full min-h-[300px] flex-col p-5"
      aria-label={t('ov.themeAria')}
    >
      {/* 头部：模式标识 + 数据源状态 */}
      <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-border/50 pb-2.5">
        <Radar className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="micro-label">{t('ov.themeLabel')}</span>
        <span className="num ms-auto rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 text-xs font-semibold tracking-[0.14em] text-muted-foreground">
          THEME MODE
        </span>
        <span
          title={news.length > 0 ? t('ov.themeNewsLive') : t('ov.themeNewsMissing')}
          className={cn(
            'num rounded border px-1.5 py-0.5 text-xs tracking-[0.14em]',
            news.length > 0
              ? 'border-primary/30 bg-primary/5 text-primary'
              : 'border-dashed border-border/80 text-muted-foreground/60',
          )}
        >
          NEWS {news.length > 0 ? 'LIVE' : 'N/A'}
        </span>
      </div>

      {/* 研究指令回显（终端 prompt 质感） */}
      <div className="rounded-md border border-border/70 bg-[var(--panel-2)] px-3.5 py-3">
        <p className="micro-label mb-1.5 text-xs">{t('ov.themeQuery')}</p>
        <p className="num break-words text-[13px] leading-6 text-foreground/95">
          <span className="me-2 font-bold text-muted-foreground">&gt;</span>
          {query}
          <span aria-hidden className="caret-blink ms-1 text-muted-foreground/60">
            ▍
          </span>
        </p>
        {focus && <p className="mt-1.5 truncate text-xs text-muted-foreground" title={focus}>FOCUS · {focus}</p>}
      </div>

      {/* 四格情报统计（发丝网格） */}
      <div className="mt-3 grid flex-1 grid-cols-2 gap-px overflow-hidden rounded-md border border-border/50 bg-border/50 content-stretch sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="flex min-h-[86px] flex-col justify-between gap-2 bg-[var(--panel)] p-3">
            <p className="micro-label text-xs">{s.label}</p>
            <div>
              <p className="num text-2xl font-bold leading-none tracking-tight">{s.value}</p>
              <div className="mt-1.5">{s.sub}</div>
            </div>
          </div>
        ))}
      </div>

      {/* 情绪分布条 + 来源分布 */}
      {sentiTotal > 0 && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2.5">
            <span className="micro-label w-24 shrink-0 text-xs">Sentiment</span>
            <div className="flex h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-bull/80" style={{ width: `${(senti.positive / sentiTotal) * 100}%` }} />
              <div className="h-full bg-muted-foreground/35" style={{ width: `${(senti.neutral / sentiTotal) * 100}%` }} />
              <div className="h-full bg-bear/80" style={{ width: `${(senti.negative / sentiTotal) * 100}%` }} />
            </div>
            <span className="num shrink-0 text-xs text-muted-foreground">
              {t('ov.newsCount', { count: sentiTotal })}
            </span>
          </div>
          {topSources.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="micro-label text-xs">Top Sources</span>
              {topSources.map(([host, count]) => (
                <span key={host} className="num flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={`${host} · ${count}`}>
                  <span className="max-w-36 truncate">{host}</span>
                  <span className="h-1 w-10 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span className="block h-full rounded-full bg-muted-foreground/40" style={{ width: `${(count / srcMax) * 100}%` }} />
                  </span>
                  <span className="font-semibold text-foreground/80">{count}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 底注：模式说明（可解释性） */}
      <p className="mt-3 border-t border-border/50 pt-2.5 text-xs leading-5 text-muted-foreground">
        <span className="micro-label me-2 text-xs">Theme Mode</span>
        {stockName
          ? t('ov.themeModeNoteNamed', { name: stockName })
          : t('ov.themeModeNote')}
      </p>
    </section>
  )
}

// ---------- REPORT-01 研究摘要卡（复核状态 → 本轮回答 → 关键证据 → 反证和缺口 → 下一步） ----------

function ResearchSummaryCard({
  detail,
  onOpenDecision,
}: {
  detail: ResearchDetailDTO
  onOpenDecision?: () => void
}) {
  const { t } = useI18n()
  const { session, agents, decision } = detail
  const conclusion = session.meta?.audit?.researchConclusion ?? null
  const gaps = decision ? (Array.isArray(decision.publicationGaps) ? decision.publicationGaps : []) : []

  // 关键证据：全部席位引用中的已核验条目（证据文字保持原样渲染，不翻译插值）
  const allEvidence = agents.flatMap((a) => a.evidence ?? [])
  const matchedEvidence = allEvidence.filter((e) => e.verification === 'matched')
  const topEvidence = matchedEvidence.slice(0, 2)

  // 反证与缺口：席位反证（concerns）+ 发布缺口
  const concerns = agents.flatMap((a) => a.concerns ?? []).slice(0, 2)

  // 下一步：执行触发条件；缺省时给出查看完整决策入口
  const triggers = decision?.instruction && Array.isArray(decision.instruction.triggers) ? decision.instruction.triggers.slice(0, 2) : []

  const notProvided = (
    <span className="text-xs text-subtle" title={t('ov.notProvided')}>
      — {t('ov.notProvided')}
    </span>
  )

  const rows: { key: string; label: string; node: React.ReactNode }[] = [
    {
      key: 'review',
      label: t('ov.summaryRowReview'),
      node: decision ? (
        <span className="flex flex-wrap items-center gap-2">
          <PublishStatusBadge state={decision.publicationStatus} />
          {gaps.length > 0 && (
            <span className="text-xs text-pending">{t('ov.reviewGaps', { count: gaps.length })}</span>
          )}
        </span>
      ) : (
        notProvided
      ),
    },
    {
      key: 'answer',
      label: t('ov.summaryRowAnswer'),
      node: decision ? (
        <span className="flex flex-wrap items-baseline gap-2">
          <span className="num text-sm font-bold text-foreground">{decision.rating}</span>
          <span className="num text-xs text-muted-foreground">
            {t('ov.answerRating', { rating: decision.rating, score: decision.finalScore })}
          </span>
        </span>
      ) : conclusion?.summary ? (
        <span className="line-clamp-2 text-[13px] leading-5 text-foreground/90">{conclusion.summary}</span>
      ) : (
        notProvided
      ),
    },
    {
      key: 'evidence',
      label: t('ov.summaryRowEvidence'),
      node:
        topEvidence.length > 0 ? (
          <span className="space-y-1.5">
            {topEvidence.map((e, i) => (
              <span key={i} className="flex items-start gap-1.5 text-[13px] leading-5 text-foreground/85">
                <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-verified" aria-hidden />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {e.claim}
                  {e.evidenceId && <span className="num ms-1.5 text-xs text-muted-foreground">[{e.evidenceId}]</span>}
                </span>
              </span>
            ))}
            <span className="num block text-xs text-muted-foreground">
              {t('ov.evidenceVerified', { matched: matchedEvidence.length, total: allEvidence.length })}
            </span>
          </span>
        ) : (
          notProvided
        ),
    },
    {
      key: 'counter',
      label: t('ov.summaryRowCounter'),
      node:
        concerns.length > 0 || gaps.length > 0 ? (
          <span className="space-y-1.5">
            {concerns.map((c, i) => (
              <span key={i} className="flex items-start gap-1.5 text-[13px] leading-5 text-foreground/85">
                <ShieldAlert className="mt-0.5 size-3 shrink-0 text-bear" aria-hidden />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{c}</span>
              </span>
            ))}
            {concerns.length > 0 && (
              <span className="num block text-xs text-bear">{t('ov.counterConcerns', { count: concerns.length })}</span>
            )}
            {gaps.length > 0 && (
              <span className="num block text-xs text-pending">{t('ov.counterGaps', { count: gaps.length })}</span>
            )}
          </span>
        ) : (
          notProvided
        ),
    },
    {
      key: 'next',
      label: t('ov.summaryRowNext'),
      node:
        triggers.length > 0 ? (
          <span className="space-y-1">
            <span className="micro-label block text-xs">{t('ov.nextTriggers')}</span>
            {triggers.map((tr, i) => (
              <span key={i} className="block text-[13px] leading-5 text-foreground/85 [overflow-wrap:anywhere]">
                {tr}
              </span>
            ))}
          </span>
        ) : decision && onOpenDecision ? (
          <button
            type="button"
            onClick={onOpenDecision}
            className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary transition-colors hover:text-foreground"
          >
            {t('ov.nextOpenDecision')}
            <ArrowRight className="size-3" aria-hidden />
          </button>
        ) : (
          notProvided
        ),
    },
  ]

  return (
    <section className="panel p-5" aria-label={t('ov.summaryTitle')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
        <span className="micro-label text-foreground/80">{t('ov.summaryTitle')}</span>
        <span className="text-xs leading-4 text-subtle">{t('ov.summaryNote')}</span>
      </div>
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-5">
        {rows.map((r) => (
          <div key={r.key} className="min-w-0 border-s-2 border-border/50 ps-3">
            <dt className="micro-label mb-1.5 text-xs">{r.label}</dt>
            <dd className="min-w-0">{r.node}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

// ---------- AI 决策摘要卡 ----------

function DecisionSummaryCard({ decision, conclusion, onOpen, ended=false, gate, quoteTime=null, capturedAt=null }: { decision: DecisionDTO | null; conclusion?: ResearchConclusion; onOpen?: () => void; ended?:boolean; gate?: { status: string; canPublishDecision: boolean } | null; quoteTime?: string | null; capturedAt?: string | null }) {
  const { t } = useI18n()
  if (!decision && conclusion) return <ResearchDecision conclusion={conclusion} compact onOpen={onOpen} pendingReview={gate ? !gate.canPublishDecision : false} />
  if (!decision && ended) return (
    <section className="panel p-5">
      <h3 className="font-semibold">{t('ov.endedNoDecision')}</h3>
      <p className="mt-3 text-sm text-muted-foreground">{t('ov.endedNoDecisionNote')}</p>
    </section>
  )
  if (!decision) {
    return (
      <section className="panel flex h-full flex-col p-5" aria-label={t('ov.decisionAria')}>
        <span className="micro-label">{t('ov.decisionLabel')}</span>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
          <BrainCircuit className="size-8 live-dot text-primary" aria-hidden />
          <p className="text-sm font-medium">{t('ov.committeeRunning')}</p>
          <div className="w-full space-y-2">
            <Skeleton className="h-2.5 w-full rounded" />
            <Skeleton className="mx-auto h-2.5 w-4/5 rounded" />
            <Skeleton className="mx-auto h-2.5 w-3/5 rounded" />
          </div>
          <p className="num text-xs text-muted-foreground/70">{t('ov.pipelineRunning')}</p>
        </div>
      </section>
    )
  }

  const d = decision
  const tone = ratingTone(d.rating)
  // 时间口径（P0-04）：行情时间早于研究时点 → 该报价为存证的「最近有效报价」。
  // 行情时间是北京时间墙钟字符串（无时区后缀），需按 +08:00 语义解析后再与 ISO 时间比较，
  // 否则非 +08 时区浏览器会产生 ±8h 漂移，把正常序列误判为「存证」或「未来数据」。
  const parseTs = (v: string | null): number => {
    if (!v) return Number.NaN
    if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) && v.includes(' ') && !v.includes('T')) return new Date(v.replace(' ', 'T') + '+08:00').getTime()
    const ts = new Date(v).getTime()
    return Number.isFinite(ts) ? ts : Number.NaN
  }
  const quoteTs = parseTs(quoteTime)
  const auditTs = parseTs(capturedAt)
  const quoteIsStale = Number.isFinite(quoteTs) && Number.isFinite(auditTs) && quoteTs < auditTs

  return (
    <section
      className={cn(
        'panel relative flex h-full flex-col p-5',
        d.rating.includes('BUY') && 'border-bull/30',
        !d.rating.includes('BUY') && !d.rating.includes('SELL') && 'border-pending/30',
        d.rating.includes('SELL') && 'border-bear/30',
      )}
      aria-label={t('ov.decisionAria')}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="micro-label">{t('ov.decisionLabel')}</span>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="micro-label flex min-h-11 items-center gap-1 text-primary transition-colors hover:text-foreground"
          >
            {t('ov.viewFullDecision')} <ArrowRight className="size-3" aria-hidden />
          </button>
        )}
      </div>

      <div className="mt-4 flex items-center gap-5">
        <RadialGauge value={d.finalScore} size={110} stroke={9} />
        <div className="min-w-0 space-y-2">
          <p className={cn('num text-5xl font-extrabold leading-none tracking-tight', tone.text)}>{d.finalScore}</p>
          <span className={cn('inline-flex rounded border px-2 py-0.5 text-xs font-bold tracking-wide', tone.badge)}>
            {d.rating}
          </span>
          {d.publicationStatus === 'PUBLISHED' && (
            <span className="inline-flex items-center rounded border border-success/40 bg-success/10 px-2 py-0.5 text-xs font-semibold tracking-wide text-success">
              {t('ov.published')}
            </span>
          )}
          {d.publicationStatus === 'REVIEW_REQUIRED' && (
            <span className="inline-flex items-center rounded border border-pending/40 bg-pending/10 px-2 py-0.5 text-xs font-semibold tracking-wide text-pending">
              {t('ov.reviewRequired')}
            </span>
          )}
          {gate?.canPublishDecision && gate.status === 'limited' && (
            <span
              className="inline-flex items-center gap-1 rounded border border-pending/40 bg-pending/10 px-2 py-0.5 text-xs font-semibold tracking-wide text-pending"
              title={t('ov.limitedAnalysisHint')}
            >
              {t('ov.limitedAnalysis')}
            </span>
          )}
        </div>
      </div>

      <div className="mt-5 space-y-3 border-t border-border/50 pt-4">
        <div>
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="micro-label">{t('ov.confidenceLabel')}</span>
            <span className="num text-xs font-bold">{d.confidence}%</span>
          </div>
          <ConfidenceBar value={d.confidence} />
          <p className="mt-1 text-xs leading-4 text-subtle">{t('ov.confidenceNote')}</p>
        </div>
        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <span className="micro-label">{t('ov.positionLabel')}</span>
            <span className="num text-xs font-bold">
              {d.positionMin}–{d.positionMax}%
            </span>
          </div>
          <div className="relative h-1 w-full rounded-full bg-muted" aria-hidden>
            <div
              className="absolute inset-y-0 rounded-full bg-primary/70"
              style={{ insetInlineStart: `${d.positionMin}%`, width: `${Math.max(2, d.positionMax - d.positionMin)}%` }}
            />
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span className="micro-label">{t('ov.horizonLabel')}</span>
          <span className="num flex items-center gap-1 text-xs font-bold">
            <Clock className="size-3 text-muted-foreground" aria-hidden />
            {d.horizon}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="micro-label">{t('ov.initialToFinal')}</span>
          <span className="num text-xs font-bold text-muted-foreground">
            {d.initialScore} − {d.riskPenalty} → <span className={tone.text}>{d.finalScore}</span>
          </span>
        </div>
      </div>

      {/* 时间口径（P0-04）：数字的可信度依赖时间口径；各自缺省「—」，不虚构 */}
      <div className="mt-4 space-y-1 border-t border-border/50 pt-3" aria-label={t('ov.timeBasis')}>
        <p className="micro-label text-xs">{t('ov.timeBasis')}</p>
        <p className="flex items-center justify-between gap-2 text-xs leading-4 text-muted-foreground">
          <span>{t('ov.quoteUntil')}</span>
          <span
            className="num flex items-center gap-1.5"
            title={quoteIsStale ? t('ov.quoteArchivedHint') : undefined}
          >
            {quoteIsStale && (
              <span className="rounded border border-pending/40 bg-pending/10 px-1 font-semibold text-pending">{t('ov.quoteArchived')}</span>
            )}
            {fmtDateTime(quoteTime ?? null)}
          </span>
        </p>
        <p className="flex items-center justify-between gap-2 text-xs leading-4 text-muted-foreground">
          <span>{t('ov.researchAt')}</span>
          <span className="num">{fmtDateTime(capturedAt ?? null)}</span>
        </p>
        <p className="flex items-center justify-between gap-2 text-xs leading-4 text-muted-foreground">
          <span>{t('ov.reportAt')}</span>
          <span className="num">{fmtDateTime(d.reportGeneratedAt ?? d.createdAt)}</span>
        </p>
      </div>
    </section>
  )
}

// ---------- 研究计划卡 ----------

function PlanCard({ plan }: { plan: string[] | null | undefined }) {
  const { t } = useI18n()
  if (!plan || plan.length === 0) {
    return (
      <section className="panel flex h-full flex-col p-5" aria-label={t('ov.planAria')}>
        <div className="mb-3 flex items-center gap-2">
          <ClipboardList className="size-3.5 text-primary" aria-hidden />
          <span className="micro-label">{t('ov.planLabel')}</span>
        </div>
        <DataUnavailable what="PLAN" reason={t('ov.planPending')} className="flex-1" />
      </section>
    )
  }
  return (
    <section className="panel flex h-full flex-col p-5" aria-label={t('ov.planAria')}>
      <div className="mb-3 flex items-center gap-2 border-b border-border/50 pb-2.5">
        <ClipboardList className="size-3.5 text-primary" aria-hidden />
        <span className="micro-label">{t('ov.planLabel')}</span>
        <span className="num ms-auto text-xs text-muted-foreground">{t('ov.planCount', { count: String(plan.length).padStart(2, '0') })}</span>
      </div>
      <ol className="grid flex-1 content-start gap-x-5 gap-y-2.5 sm:grid-cols-2">
        {plan.slice(0, 8).map((p, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span className="num mt-px shrink-0 text-xs font-bold text-primary">{String(i + 1).padStart(2, '0')}</span>
            <span className="text-[13px] leading-5 text-foreground/90">{p}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

// ---------- 实时新闻时间轴 ----------

function NewsCard({ news: savedNews, status: savedStatus, sessionId }: { news: NewsItem[]; status?: string; sessionId: string }) {
  const { t } = useI18n()
  const [feed, setFeed] = useState({ news: savedNews, status: savedStatus, fetchedAt: '', error: '' })
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/research/${encodeURIComponent(sessionId)}/news`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json().catch(() => null)
        if (!response.ok || !Array.isArray(data?.news)) throw new Error(data?.error || '新闻服务未返回有效数据，请刷新重试。')
        if (!controller.signal.aborted) setFeed({ news: data.news, status: data.status, fetchedAt: data.fetchedAt, error: '' })
      })
      .catch(error => { if (!controller.signal.aborted) setFeed(previous => ({ ...previous, status: 'failed', error: error.message })) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [sessionId, refreshKey])
  const { news, status } = feed
  return (
    <section className="panel flex h-full flex-col p-5" aria-label={t('ov.newsAria')}>
      <div className="mb-3 flex items-center gap-2 border-b border-border/50 pb-2.5">
        <Newspaper className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="micro-label">{t('ov.newsLabel')}</span>
        <span className="num ms-auto text-xs text-muted-foreground">{t('ov.newsCount', { count: news.length })}</span>
        <button
          type="button"
          aria-label={t('ov.newsRefreshAria')}
          disabled={loading}
          className="flex min-h-11 items-center gap-1 px-1 text-xs text-primary disabled:opacity-50"
          onClick={() => { setLoading(true); setRefreshKey(value => value + 1) }}
        >
          <RefreshCw className={cn('size-3', loading && 'animate-spin')} aria-hidden />{loading ? t('ov.newsFetching') : t('ov.newsRefresh')}
        </button>
      </div>
      {news.length === 0 ? (
        loading ? <p className="py-6 text-sm text-muted-foreground" role="status">{t('ov.newsFetchingLong')}</p> : <DataUnavailable
          what="NEWS FEED"
          reason={status === 'failed' ? feed.error : t('ov.newsEmpty')}
          className="flex-1"
        />
      ) : (
        <div className="relative min-w-0 flex-1">
          {/* 时间轴纵向 hairline 轨道 */}
          <span className="chamber-rail absolute bottom-1 start-[3px] top-1 w-px" aria-hidden />
          <ul className="nice-scroll max-h-64 overflow-y-auto pe-1">
            {news.map((n, i) => {
              const dot =
                n.sentiment === 'positive'
                  ? 'bg-bull'
                  : n.sentiment === 'negative'
                    ? 'bg-bear'
                    : 'bg-muted-foreground/50'
              let host = n.source
              try {
                if (n.url) host = new URL(n.url).hostname.replace(/^www\./, '')
              } catch {
                /* 保留 source */
              }
              const timeText = fmtDateTime(n.date)
              const inner = (
                <>
                  <p className="text-[13px] leading-5 text-foreground/90">{n.title}</p>
                  <p className="num mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground/80">
                    <span className="max-w-40 truncate">{host}</span>
                    {n.date && <span>· {timeText}</span>}
                    {n.sentiment && (
                      <span
                        className={cn(
                          'rounded px-1 py-px text-xs font-semibold uppercase tracking-wider',
                          n.sentiment === 'positive' && 'bg-bull/10 text-bull',
                          n.sentiment === 'negative' && 'bg-bear/10 text-bear',
                          n.sentiment === 'neutral' && 'bg-muted text-muted-foreground',
                        )}
                      >
                        {n.sentiment === 'positive' ? 'POS' : n.sentiment === 'negative' ? 'NEG' : 'NEU'}
                      </span>
                    )}
                  </p>
                </>
              )
              return (
                <li key={`${n.url ?? 'no-url'}-${i}`} className="relative py-2 ps-5">
                  <span
                    className={cn(
                      'absolute start-0 top-[13px] size-[7px] rounded-full ring-2 ring-background',
                      dot,
                    )}
                    aria-hidden
                  />
                  {n.url ? (
                    <a
                      href={n.url}
                      target="_blank"
                      rel="noreferrer"
                      className="group block rounded-md border border-transparent p-1 transition-colors hover:border-border hover:bg-accent/40"
                    >
                      <span className="transition-colors group-hover:text-foreground">{inner}</span>
                    </a>
                  ) : (
                    <div className="p-1">{inner}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {feed.error && news.length > 0 && <p role="status" className="mt-2 text-xs text-pending">{t('ov.newsRefreshFailed')}</p>}
      {feed.fetchedAt && <p className="mt-2 text-xs text-muted-foreground">{t('ov.newsFetchedAt', { time: fmtDateTime(feed.fetchedAt) })}</p>}
      <p className="mt-2 border-t border-border/50 pt-2 text-xs leading-5 text-muted-foreground">{t('ov.newsSnapshotNote')}</p>
      {news.some(item => item.sentiment) && <p className="mt-2 text-xs text-muted-foreground">{t('ov.newsSentimentAi')}</p>}
    </section>
  )
}

// ---------- 量化读数卡 ----------

function detailStr(details: Record<string, unknown> | null, key: string): string | null {
  if (!details) return null
  const v = details[key]
  return typeof v === 'string' && v ? v : null
}

function detailChanges(details: Record<string, unknown> | null): { m1: number | null; y1: number | null } | null {
  if (!details) return null
  const c = details.changes
  if (!c || typeof c !== 'object') return null
  const obj = c as Record<string, unknown>
  const pick = (k: string) => (typeof obj[k] === 'number' && Number.isFinite(obj[k]) ? (obj[k] as number) : null)
  return { m1: pick('m1'), y1: pick('y1') }
}

interface QuantMetric {
  label: string
  value: string
  tone?: string
  note: string
}

function QuantReadoutCard({ agent, price, ended = false }: { agent: AgentDTO | null | undefined; price: number | null; ended?: boolean }) {
  const { t } = useI18n()
  // 终态空态：流程已结束且量化 Agent 未产出 → 不再渲染「Pending…」假等待（与 DataUnavailable 同风格）
  if (!agent && ended) {
    return (
      <section className="panel flex h-full flex-col p-5" aria-label={t('ov.quantAria')}>
        <div className="mb-3 flex items-center gap-2 border-b border-border/50 pb-2.5">
          <Sigma className="size-3.5 text-primary" aria-hidden />
          <span className="micro-label">{t('ov.quantLabel')}</span>
        </div>
        <DataUnavailable what="QUANT N/A" reason={t('ov.quantUnavailable')} className="flex-1" />
      </section>
    )
  }
  if (!agent) {
    return (
      <section className="panel flex h-full flex-col p-5" aria-label={t('ov.quantAria')}>
        <div className="mb-3 flex items-center gap-2 border-b border-border/50 pb-2.5">
          <Sigma className="size-3.5 text-primary" aria-hidden />
          <span className="micro-label">{t('ov.quantLabel')}</span>
        </div>
        <div className="flex flex-1 flex-col justify-center gap-2.5">
          <p className="num text-xs uppercase tracking-[0.14em] text-muted-foreground/70">
            {t('ov.quantPending')}
          </p>
          <Skeleton className="h-2 w-full rounded" aria-hidden />
          <Skeleton className="h-2 w-2/3 rounded" aria-hidden />
        </div>
      </section>
    )
  }

  const dt = agent.details
  const valuation = detailNum(dt, 'valuation')
  const momentum = detailNum(dt, 'momentum')
  const rsi14 = detailNum(dt, 'rsi14')
  const pos52w = detailNum(dt, 'pos52w')
  const volAnnual = detailNum(dt, 'volatilityAnnualPct')
  const pe = detailNum(dt, 'pe')
  const peg = detailNum(dt, 'peg')
  const dataSource = detailStr(dt, 'dataSource')
  const changes = detailChanges(dt)
  const maTrend = detailStr(dt, 'maTrendLabel') ?? detailStr(dt, 'trend') ?? detailStr(dt, 'trendVerdict')

  const maRow = (label: string, v: number | null): QuantMetric => {
    if (v == null) return { label, value: '—', note: t('ov.quantInsufficient') }
    if (price == null) return { label, value: fmtNum(v), note: t('ov.quantMaNoPrice') }
    return price >= v
      ? { label, value: fmtNum(v), tone: 'text-bull', note: t('ov.quantAboveMa', { ma: label }) }
      : { label, value: fmtNum(v), tone: 'text-bear', note: t('ov.quantBelowMa', { ma: label }) }
  }

  const metrics: QuantMetric[] = [
    (() => {
      if (rsi14 == null) return { label: 'RSI 14', value: '—', note: t('ov.quantInsufficient') }
      if (rsi14 >= 70) return { label: 'RSI 14', value: String(rsi14), tone: 'text-bear', note: t('ov.quantRsiOverbought') }
      if (rsi14 <= 30) return { label: 'RSI 14', value: String(rsi14), tone: 'text-bull', note: t('ov.quantRsiOversold') }
      return { label: 'RSI 14', value: String(rsi14), note: t('ov.quantRsiNeutral') }
    })(),
    maRow('MA20', detailNum(dt, 'ma20')),
    maRow('MA60', detailNum(dt, 'ma60')),
    maRow('MA120', detailNum(dt, 'ma120')),
    (() => {
      if (volAnnual == null) return { label: t('ov.quantVolLabel'), value: '—', note: t('ov.quantInsufficient') }
      if (volAnnual >= 35) return { label: t('ov.quantVolLabel'), value: `${volAnnual}%`, tone: 'text-bear', note: t('ov.quantVolHigh') }
      if (volAnnual >= 22)
        return { label: t('ov.quantVolLabel'), value: `${volAnnual}%`, tone: 'text-pending', note: t('ov.quantVolMid') }
      return { label: t('ov.quantVolLabel'), value: `${volAnnual}%`, tone: 'text-bull', note: t('ov.quantVolLow') }
    })(),
    (() => {
      const y1 = changes?.y1 ?? null
      if (y1 == null)
        return { label: t('ov.quantReturn'), value: '—', note: pos52w != null ? t('ov.quantPos52w', { pos: pos52w }) : t('ov.quantInsufficient') }
      return y1 >= 0
        ? { label: t('ov.quantReturn'), value: `+${y1}%`, tone: 'text-bull', note: t('ov.quantMomentumUp') }
        : { label: t('ov.quantReturn'), value: `${y1}%`, tone: 'text-bear', note: t('ov.quantMomentumDown') }
    })(),
  ]

  const bars: { label: string; value: number | null }[] = [
    { label: t('ov.quantValuation'), value: valuation },
    { label: t('ov.quantMomentum'), value: momentum },
  ]

  return (
    <section className="panel flex h-full flex-col p-5" aria-label={t('ov.quantAria')}>
      <div className="mb-3 flex items-center gap-2 border-b border-border/50 pb-2.5">
        <Sigma className="size-3.5 text-primary" aria-hidden />
        <span className="micro-label">{t('ov.quantLabel')}</span>
        {dataSource && (
          <span className="num ms-auto rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 text-xs uppercase tracking-widest text-muted-foreground">
            {dataSource}
          </span>
        )}
      </div>

      {/* 量化评分条 */}
      <div className="space-y-2.5">
        {bars.map((b) => (
          <div key={b.label} className="flex items-center gap-3">
            <span className="w-16 shrink-0 text-xs text-muted-foreground">{b.label}</span>
            <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
              {b.value != null ? (
                <div className={cn('h-full rounded-full', scoreBarClass(b.value))} style={{ width: `${b.value}%` }} />
              ) : (
                <div className="h-full w-full animate-pulse rounded-full bg-muted-foreground/10" />
              )}
            </div>
            <span className={cn('num w-8 shrink-0 text-end text-xs font-bold', b.value == null && 'text-muted-foreground/50')}>
              {b.value != null ? Math.round(b.value) : '—'}
            </span>
          </div>
        ))}
      </div>

      {/* 指标网格：状态色 + 一句话解读 */}
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border/50 pt-3 sm:grid-cols-3">
        {metrics.map((m) => (
          <div key={m.label} className="min-w-0">
            <span className="micro-label">{m.label}</span>
            <p className={cn('num truncate text-[13px] font-semibold', m.tone)}>{m.value}</p>
            <p className="truncate text-xs leading-4 text-muted-foreground/70" title={m.note}>
              {m.note}
            </p>
          </div>
        ))}
      </div>

      {maTrend && (
        <p className="mt-3 truncate border-t border-border/50 pt-2.5 text-xs leading-5 text-muted-foreground" title={maTrend}>
          <span className="micro-label me-2">{t('ov.quantMaTrend')}</span>
          {maTrend}
          {pe != null && (
            <span className="num ms-2 text-muted-foreground/70">
              · PE {pe}x{peg != null ? ` · PEG ${peg}` : ''}
            </span>
          )}
        </p>
      )}
    </section>
  )
}

// ---------- 主组件 ----------

interface OverviewTabProps {
  detail: ResearchDetailDTO
  onOpenDecision?: () => void
}

export function OverviewTab({ detail, onOpenDecision }: OverviewTabProps) {
  const { t } = useI18n()
  const { session, agents, decision } = detail
  const meta = session.meta
  const quantAgent = agents.find((a) => a.agentKey === 'quant') ?? null
  const news = Array.isArray(meta?.news) ? meta.news : []
  const livePrice = meta?.quote?.price ?? null
  const plan = Array.isArray(meta?.plan) ? (meta?.plan ?? []) : []

  // 数据溯源三源状态
  const hasLive = meta?.quote != null
  const hasNews = meta?.newsSearchStatus === 'ok'

  const sourceChips: { key: string; label: string; on: boolean; hint: string }[] = [
    { key: 'LIVE QUOTE', label: t('ov.srcLive'), on: hasLive, hint: t('ov.srcLiveHint') },
    { key: 'SNAPSHOT', label: t('ov.srcSnapshot'), on: !!session.stockCode, hint: t('ov.srcSnapshotHint') },
    { key: 'NEWS', label: t('ov.srcNews'), on: hasNews, hint: t('ov.srcNewsHint') },
  ]

  return (
    <div className="grid grid-cols-12 gap-4">
      {/* Row 0：REPORT-01 研究摘要（复核状态 → 本轮回答 → 关键证据 → 反证和缺口 → 下一步） */}
      <div className="col-span-12">
        <ResearchSummaryCard detail={detail} onOpenDecision={onOpenDecision} />
      </div>

      {/* Row A */}
      <div className="col-span-12 xl:col-span-8">
        {session.stockCode ? (
          <KlineCard code={session.stockCode} />
        ) : (
          <ThematicOverviewCard
            query={session.query}
            stockName={session.stockName}
            focus={meta?.focus}
            plan={plan}
            news={news}
            agents={agents}
          />
        )}
      </div>
      <div className="col-span-12 xl:col-span-4">
        <DecisionSummaryCard decision={decision} conclusion={meta?.audit?.researchConclusion} onOpen={onOpenDecision} ended={detail.session.status==='completed' || detail.session.status==='failed'} gate={meta?.audit?.decisionGate ?? null} quoteTime={meta?.quote?.time ?? null} capturedAt={meta?.audit?.capturedAt ?? null} />
      </div>

      {/* Row B */}
      <div className="col-span-12 lg:col-span-4">
        <PlanCard plan={plan.length > 0 ? plan : null} />
      </div>
      <div className="col-span-12 lg:col-span-4">
        <NewsCard key={`${session.id}:${session.stockCode}`} sessionId={session.id} news={news} status={meta?.newsSearchStatus} />
      </div>
      <div className="col-span-12 lg:col-span-4">
        <QuantReadoutCard agent={quantAgent} price={livePrice} ended={session.status === 'completed' || session.status === 'failed'} />
      </div>

      {/* Row C：DATA PROVENANCE 数据溯源 */}
      <div className="col-span-12">
        <section className="panel-flat flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-5" aria-label={t('ov.provenanceTitle')}>
          <div className="flex items-center gap-2.5 sm:w-56 sm:shrink-0">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Database className="size-4" aria-hidden />
            </span>
            <span className="micro-label leading-tight">
              Data Provenance
              <br />
              {t('ov.provenanceTitle')}
            </span>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="min-w-0 text-[13px] leading-6 text-muted-foreground">
              {meta?.dataNote ?? t('ov.provenanceDefault')}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {sourceChips.map((c) => (
                <span
                  key={c.key}
                  title={c.hint}
                  className={cn(
                    'micro-label flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs',
                    c.on
                      ? 'border-primary/30 bg-primary/5 text-primary'
                      : 'border-dashed border-border/80 bg-muted/30 text-muted-foreground/60',
                  )}
                >
                  <span
                    className={cn('size-1.5 rounded-full', c.on ? 'bg-primary' : 'border border-current bg-transparent')}
                    aria-hidden
                  />
                  {c.key} · {c.label}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            {session.market && <span className="num text-xs text-muted-foreground/70">{t('ov.marketLabel', { market: session.market })}</span>}
            <EvidenceTrailChips />
          </div>
        </section>
      </div>
    </div>
  )
}
