'use client'

// 全球指数监控墙：十一大市场 Tab（开闭 LED）× 91 指数实时网格 × 16 交易所时钟条 × 指数百科弹层
// - 数据：/api/indices（腾讯财经 + 雅虎双源；30 日 sparkline 渐进到达）
// - 交互：价格闪烁（对比上次拉取）、手动刷新、键盘左右键切 Tab、点击指数→实时走势详情、指数百科→全球指数目录
// - 布局：容器查询自适应列数（@5xl 4 列 / @3xl 3 列 / 其余 2 列），gap-px 发丝级网格线；
//   末行不满时末格以 wide 样式补足信息（日内高低/昨收）

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, DatabaseZap, LibraryBig, RefreshCw } from 'lucide-react'
import type { GroupKey } from '@/lib/data/quotes'
import type { IndexRow, IndicesPayload } from '@/hooks/use-indices'
import { formatPct } from '@/lib/client-utils'
import { fmtChange, fmtIdx } from '@/lib/terminal-ui'
import { cn } from '@/lib/utils'
import { useI18n } from '@/lib/i18n/provider'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'

import { IndexDetailDialog } from './index-detail-dialog'
import { IndexEncyclopediaDialog } from './index-encyclopedia-dialog'
import { UniverseBoardDialog } from './universe-board-dialog'
import { WorldClockBar } from './world-clock'

export type MarketKey = GroupKey

/** HomeView 持有 useIndices 的返回值并向下传递（全局唯一轮询实例） */
export interface IndicesState {
  data: IndicesPayload | null
  loading: boolean
  refresh: () => Promise<void>
}

/** 十一大市场元数据（唯一定义源：hero 顶部开闭 LED 行由 short 字段派生，避免两份人工同步的数组） */
export const MARKET_META: { key: MarketKey; label: string; short: string; en: string }[] = [
  { key: 'cn', label: 'A股', short: 'CN', en: 'China A-Share · 上交所/深交所/北交所' },
  { key: 'hk', label: '港股', short: 'HK', en: 'Hong Kong · 港交所' },
  { key: 'us', label: '美股', short: 'US', en: 'US Market · NYSE/NASDAQ' },
  { key: 'jp', label: '日本', short: 'JP', en: 'Japan · 东京证券交易所' },
  { key: 'kr', label: '韩国', short: 'KR', en: 'South Korea · 韩国交易所' },
  { key: 'tw', label: '台湾', short: 'TW', en: 'Taiwan · 台湾证券交易所' },
  { key: 'eu', label: '欧洲', short: 'EU', en: 'Europe · 法兰克福/巴黎/伦敦/米兰/马德里/苏黎世/阿姆斯特丹/北欧' },
  { key: 'emea', label: '中东', short: 'ME', en: 'EMEA · 伊斯坦布尔/特拉维夫/利雅得' },
  { key: 'asia', label: '亚太', short: 'AP', en: 'Asia-Pacific · 新加坡/印度/越南/印尼/马来西亚/泰国/澳洲/新西兰' },
  { key: 'americas', label: '美洲', short: 'AM', en: 'Americas · 多伦多/圣保罗/墨西哥城/圣地亚哥' },
  { key: 'global', label: '全球', short: 'GL', en: 'Global · MSCI/FTSE 全球型指数' },
]

// ---------- 格式化 ----------

// fmtIdx / fmtChange 已收敛到 @/lib/terminal-ui，直接 import。

/** 行情时间（2026-09-09 16:14:03 等）→ HH:MM（不取秒：监控墙单元格空间有限，与共享版 HH:mm:ss 行为不同，故保留本地实现） */
function fmtQuoteTime(t: string | null): string {
  if (!t) return '--:--'
  // ISO 格式（雅虎源 2026-09-08T20:00:15Z）→ 转 HH:mm
  if (t.includes('T')) {
    const d = new Date(t)
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
    }
  }
  const hm = t.includes(' ') ? (t.split(' ')[1] ?? '') : t
  return hm.slice(0, 5) || '--:--'
}

/** 单市场默认展示的指数数量（两大行满排，避免长墙淹没页面；展开按钮一键看全部） */
const INITIAL_VISIBLE = 8

/**
 * 末行不满列数时最后一个单元格的跨列类（调用处仅以「返回值非空」判定该格是否以 wide 样式展示日内高低/昨收）。
 * 等价简化：奇数（%2≠0）必然 %4≠0，故判定收敛为 count%4；count%4===0 表示末行已满排，无需跨列。
 * 注意：跨列类用容器查询变体（@5xl = 容器≥64rem 才有 4 列），避免在 3 列档（@3xl）上跨 4 列生成隐式轨道破坏布局。
 */
function cellSpanCls(count: number, isLast: boolean): string {
  if (!isLast || count % 4 === 0) return ''
  return count % 4 === 1 ? '@5xl:col-span-4' : '@5xl:col-span-2'
}

// ---------- Sparkline（30 日收盘，内联 SVG 手绘） ----------

const SPARK_W = 88
const SPARK_H = 30

/**
 * 点位闪烁：在 effect 中与上一次拉取对比（不在 render 期访问 ref）
 * 返回 {code: 'flash-up' | 'flash-down'}；sparkline 到达 / 点位未变不触发
 */
export function usePriceFlash(data: IndicesPayload | null): Record<string, string> {
  const [flash, setFlash] = useState<Record<string, string>>({})
  const prevRef = useRef<Record<string, number | null>>({})

  useEffect(() => {
    if (!data) return
    const map: Record<string, string> = {}
    let changed = false
    for (const rows of Object.values(data.groups)) {
      for (const row of rows) {
        const prev = prevRef.current[row.code]
        if (prev != null && row.price != null && prev !== row.price) {
          map[row.code] = row.price > prev ? 'flash-up' : 'flash-down'
          changed = true
        }
        prevRef.current[row.code] = row.price ?? null
      }
    }
    if (!changed) return
    // 延迟一帧应用闪烁类：避免 effect 内同步 setState 级联渲染，且保证类加在已挂载的新节点上
    const raf = requestAnimationFrame(() => setFlash(map))
    return () => cancelAnimationFrame(raf)
  }, [data])

  return flash
}

function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || Math.abs(max) || 1
  const pad = 3
  const innerH = SPARK_H - pad * 2
  const step = values.length > 1 ? SPARK_W / (values.length - 1) : SPARK_W
  const pts = values.map((v, i) => {
    const x = (i * step).toFixed(2)
    const y = (pad + innerH - ((v - min) / range) * innerH).toFixed(2)
    return `${x},${y}`
  })
  const bull = values[values.length - 1] >= values[0]
  const color = bull ? 'var(--bull)' : 'var(--bear)'
  const lastY = pts[pts.length - 1]?.split(',')[1] ?? String(SPARK_H / 2)

  return (
    <svg
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      width={SPARK_W}
      height={SPARK_H}
      className="block"
      aria-hidden
      focusable="false"
    >
      <polygon
        points={`0,${SPARK_H} ${pts.join(' ')} ${SPARK_W},${SPARK_H}`}
        fill={color}
        fillOpacity="0.09"
        stroke="none"
      />
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={SPARK_W - 1.5} cy={lastY} r="1.8" fill={color} />
    </svg>
  )
}

// ---------- 指数单元格 ----------

function IndexCell({
  row,
  spark,
  sparkLoaded,
  flash,
  wide,
  onOpen,
}: {
  row: IndexRow
  spark?: number[]
  /** spark 批次是否已到达（区分加载中与无历史源） */
  sparkLoaded: boolean
  flash: string
  wide?: boolean
  /** 点击打开实时走势详情弹层 */
  onOpen: (row: IndexRow) => void
}) {
  const pct = row.changePct
  const pctNull = pct == null
  const up = (pct ?? 0) >= 0
  const { t } = useI18n()
  // 数据源 / 代理角标口径说明：Popover 可见化（原 title 触屏不可达）。
  // 角标位于单元格 <button> 内部，故用受控 Popover + PopoverAnchor（span[role=button]），
  // 避免嵌套原生 button；点击/键盘事件 stopPropagation 防止误触发行单元格的详情弹层。
  const [proxyOpen, setProxyOpen] = useState(false)
  const [srcOpen, setSrcOpen] = useState(false)
  const stopAnd = (fn: () => void) => (e: React.SyntheticEvent) => {
    e.stopPropagation()
    fn()
  }
  // 闪烁动画重启句柄：事件 = （方向类，触发时点位），二者任一变化即视为新事件
  const priceRef = useRef<HTMLParagraphElement>(null)
  const lastFlashEvtRef = useRef('')
  useEffect(() => {
    const evt = flash ? `${flash}:${row.price ?? ''}` : ''
    if (!evt || evt === lastFlashEvtRef.current) return
    lastFlashEvtRef.current = evt
    const el = priceRef.current
    if (!el) return
    // 同类名复加不会重播 CSS 动画，需先置 none 并强制 reflow 再复位
    el.style.animation = 'none'
    void el.offsetWidth
    el.style.animation = ''
  }, [flash, row.price])

  return (
    <button
      type="button"
      onClick={() => onOpen(row)}
      aria-haspopup="dialog"
      title={t('monitor.cellAria', { name: row.name })}
      className="group relative flex min-w-0 cursor-pointer flex-col bg-[var(--panel)] p-3 text-left outline-none transition-colors duration-150 hover:bg-[var(--panel-2)] focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-inset sm:p-3.5"
    >
      {/* 名称行 + 数据源 / 代理角标 */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold leading-tight" title={row.desc}>
            {row.name}
          </p>
          <p className="micro-label mt-1 truncate text-xs">{row.shortName}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {row.proxyFor && (
            <Popover open={proxyOpen} onOpenChange={setProxyOpen}>
              <PopoverAnchor asChild>
                <span
                  role="button"
                  tabIndex={0}
                  aria-expanded={proxyOpen}
                  aria-label={t('monitor.proxyAria', { proxyFor: row.proxyFor, desc: row.desc })}
                  title={t('monitor.proxyAria', { proxyFor: row.proxyFor, desc: row.desc })}
                  onClick={stopAnd(() => setProxyOpen((v) => !v))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      setProxyOpen((v) => !v)
                    }
                  }}
                  className="cursor-help touch-manipulation whitespace-nowrap rounded-sm border border-hold/30 bg-hold/5 px-1 py-px text-xs font-medium leading-3 text-hold outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  ≈{row.proxyFor}
                </span>
              </PopoverAnchor>
              <PopoverContent side="top" align="end" className="w-64 p-3">
                <p className="micro-label mb-1.5 text-hold">≈ {row.proxyFor}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t('monitor.proxyBody', { proxyFor: row.proxyFor, desc: row.desc })}
                </p>
              </PopoverContent>
            </Popover>
          )}
          {row.source === 'yahoo' && (
            <Popover open={srcOpen} onOpenChange={setSrcOpen}>
              <PopoverAnchor asChild>
                <span
                  role="button"
                  tabIndex={0}
                  aria-expanded={srcOpen}
                  aria-label={t('monitor.yahooSource')}
                  title={t('monitor.yahooSource')}
                  onClick={stopAnd(() => setSrcOpen((v) => !v))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      setSrcOpen((v) => !v)
                    }
                  }}
                  className="cursor-help touch-manipulation rounded-sm border border-border/70 px-1 py-px text-xs font-semibold leading-3 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  YH
                </span>
              </PopoverAnchor>
              <PopoverContent side="top" align="end" className="w-56 p-3">
                <p className="micro-label mb-1.5">YH</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{t('monitor.yahooSource')}</p>
              </PopoverContent>
            </Popover>
          )}
        </div>
      </div>

      {/* 点位 + 涨跌胶囊 + sparkline */}
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {/*
           * 点位闪烁：usePriceFlash 对比上次拉取给出 flash-up/flash-down 类；
           * 稳定 key（无 key = 随父级 row.code 复用节点），新事件到达时通过下方 effect
           * 以「animation:none → 强制 reflow → 复位」重启动画，同向连续变化也能重触发。
           */}
          <p
            ref={priceRef}
            className={cn('num text-xl font-semibold leading-none tracking-tight sm:text-[1.4rem]', flash)}
          >
            {fmtIdx(row.price)}
          </p>
          <div className="mt-2 flex items-center gap-1.5">
            <span
              className={cn(
                'num inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold leading-4',
                pctNull ? 'bg-muted/70 text-muted-foreground' : up ? 'bg-bull/12 text-bull' : 'bg-bear/12 text-bear',
              )}
            >
              {!pctNull && (
                <span aria-hidden className="text-xs leading-none">
                  {up ? '▲' : '▼'}
                </span>
              )}
              {pct == null ? '—' : formatPct(pct)}
            </span>
            {pct != null && <span className="num text-xs font-medium text-muted-foreground/80">{fmtChange(row.change)}</span>}
          </div>
        </div>
        <div className="shrink-0 pb-0.5">
          {spark && spark.length > 1 ? (
            <Sparkline values={spark} />
          ) : sparkLoaded ? (
            // spark 批次已到达但该指数无历史源（如北证50）：静态占位，不做 shimmer
            <div className="flex h-[30px] w-[88px] items-center justify-center rounded-sm border border-dashed border-border/50" aria-hidden>
              <span className="text-xs leading-none tracking-widest text-muted-foreground/50">NO HIST</span>
            </div>
          ) : (
            <Skeleton className="h-[30px] w-[88px] rounded-sm" aria-hidden />
          )}
        </div>
      </div>

      {/* 底部 meta 行：行情时间 / 货币；跨列宽格附带 日内高低 + 昨收 */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/40 pt-2">
        <span className="num text-xs leading-3 text-muted-foreground/80">
          {fmtQuoteTime(row.time)}
          <span className="ml-1.5 font-medium text-muted-foreground/50">{row.currency}</span>
        </span>
        {wide ? (
          <span className="num truncate text-xs leading-3 text-muted-foreground/80">
            H {fmtIdx(row.high)} · L {fmtIdx(row.low)} · {t('monitor.prevClose')} {fmtIdx(row.prevClose)}
          </span>
        ) : (
          <span aria-hidden className="num text-xs leading-3 text-muted-foreground/40">
            30D
          </span>
        )}
      </div>
    </button>
  )
}

function CellSkeleton() {
  return (
    <div className="flex flex-col bg-[var(--panel)] p-3 sm:p-3.5" aria-hidden>
      <Skeleton className="h-3.5 w-2/3 rounded-sm" />
      <Skeleton className="mt-2 h-2 w-1/2 rounded-sm" />
      <div className="mt-4 flex items-end justify-between gap-3">
        <Skeleton className="h-5 w-20 rounded-sm" />
        <Skeleton className="h-[30px] w-[88px] rounded-sm" />
      </div>
      <div className="mt-4 border-t border-border/40 pt-2">
        <Skeleton className="h-2 w-16 rounded-sm" />
      </div>
    </div>
  )
}

// ---------- 主组件 ----------

export function MarketMonitor({
  indices,
  onResearch,
}: {
  indices: IndicesState
  /** 由行内「研究」发起多智能体研究（HomeView.onSubmit） */
  onResearch?: (query: string) => void
}) {
  const { t } = useI18n()
  const { data, loading, refresh } = indices
  const [active, setActive] = useState<MarketKey>('cn')
  const [expanded, setExpanded] = useState(false)
  // 切换市场时回到精简视图：render 期状态调整模式（避免 effect 级联渲染）
  const [lastActive, setLastActive] = useState(active)
  if (lastActive !== active) {
    setLastActive(active)
    setExpanded(false)
  }
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  // 指数详情弹层：selected 与 open 分离，关闭动画期间保留 row 引用保证平滑退出
  const [selected, setSelected] = useState<IndexRow | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [encyOpen, setEncyOpen] = useState(false)
  const [boardOpen, setBoardOpen] = useState(false)
  const openIndex = (row: IndexRow) => {
    setSelected(row)
    setDetailOpen(true)
  }

  // 价格闪烁（effect 对比上次拉取）
  const flashMap = usePriceFlash(data)

  const rows = data?.groups[active] ?? []
  const sparks = data?.sparks ?? null
  const updated = data ? new Date(data.ts).toLocaleTimeString('zh-CN', { hour12: false }) : null
  const isFull = expanded || rows.length <= INITIAL_VISIBLE
  const visibleRows = isFull ? rows : rows.slice(0, INITIAL_VISIBLE)

  const onTablistKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const idx = MARKET_META.findIndex((m) => m.key === active)
    const delta = e.key === 'ArrowRight' ? 1 : MARKET_META.length - 1
    const next = MARKET_META[(idx + delta) % MARKET_META.length]
    setActive(next.key)
    tabRefs.current[next.key]?.focus()
  }

  return (
    <section id="markets" className="scroll-mt-[72px]" aria-label="全球指数监控">
      <div className="panel overflow-hidden">
        {/* 全球交易所时钟条：12 大交易所 当地年月日 + 时间 + 开/休市 LED */}
        <WorldClockBar />

        {/* 头部：单行紧凑条（标题由弹层顶栏承担，不再重复；弹层外使用时 section aria-label 保留语义） + 数据源 + 更新时间 + 手动刷新 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/60 px-4 py-2.5 sm:px-5">
          <p className="micro-label">Global Market Monitor</p>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <span className="micro-label hidden items-center gap-1.5 md:inline-flex">
              <span aria-hidden className="led text-success" />
              Tencent/Yahoo · Live
            </span>
            <span aria-hidden className="hidden h-4 w-px bg-border/60 md:block" />
            {/* key=ts：数据刷新时重挂载重触发金色微闪（数据是活的） */}
            <span
              key={data?.ts ?? 'na'}
              className="num flash-refresh text-xs text-muted-foreground/90"
              aria-label={t('monitor.updatedAria')}
            >
              {updated ?? '--:--:--'}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="min-h-10 gap-1.5 rounded-md px-2.5 text-xs"
              onClick={() => setBoardOpen(true)}
              aria-haspopup="dialog"
              aria-label={t('monitor.snapshotAria')}
            >
              <DatabaseZap className="size-3.5 text-primary" aria-hidden />
              <span className="hidden sm:inline">{t('monitor.snapshotBtn')}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-10 gap-1.5 rounded-md px-2.5 text-xs"
              onClick={() => setEncyOpen(true)}
              aria-haspopup="dialog"
              aria-label={t('monitor.encyAria')}
            >
              <LibraryBig className="size-3.5 text-primary" aria-hidden />
              <span className="hidden sm:inline">{t('monitor.encyBtn')}</span>
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="relative size-9 rounded-md after:absolute after:-inset-1.5 after:content-['']"
              onClick={() => void refresh()}
              disabled={loading}
              aria-label={t('monitor.refreshAria')}
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden />
            </Button>
          </div>
        </div>

        {/* 市场 Tabs：开闭 LED + 指数数量 + 活动市场当地时间（九大市场横向滚动） */}
        <div
          role="tablist"
          aria-label={t('monitor.tabsAria')}
          onKeyDown={onTablistKeyDown}
          className="flex items-stretch overflow-x-auto border-b border-border/60 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {MARKET_META.map((m) => {
            const isActive = m.key === active
            const status = data?.markets?.[m.key]
            const count = data?.groups[m.key]?.length ?? 0
            return (
              <button
                key={m.key}
                ref={(el) => {
                  tabRefs.current[m.key] = el
                }}
                type="button"
                role="tab"
                id={`tab-${m.key}`}
                title={m.en}
                aria-selected={isActive}
                aria-controls={`panel-${m.key}`}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setActive(m.key)}
                className={cn(
                  'relative flex min-h-12 shrink-0 items-center gap-2 px-4 outline-none transition-colors duration-150 sm:px-5',
                  isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'flex w-2.5 items-center justify-center',
                    status === 'open' ? 'text-success' : 'text-muted-foreground/50',
                  )}
                  aria-label={
                    status === 'open'
                      ? t('monitor.marketOpen')
                      : status === 'closed'
                        ? t('monitor.marketClosed')
                        : t('monitor.marketLoading')
                  }
                >
                  {status === 'open' ? (
                    <span aria-hidden className="led" />
                  ) : (
                    <span aria-hidden className="block size-1.5 rounded-full bg-current" />
                  )}
                </span>
                <span className="text-[13px] font-semibold">{m.label}</span>
                <span className="num rounded-sm border border-border/70 px-1 py-px text-xs font-medium text-muted-foreground">
                  {count > 0 ? count : '—'}
                </span>
                {isActive && <span aria-hidden className="absolute inset-x-2 bottom-0 h-[2px] bg-primary sm:inset-x-3" />}
              </button>
            )
          })}
        </div>

        {/* 指数网格：gap-px + 边框色底 → 发丝级单元格分隔；容器查询自适应列数（@3xl 3 列 / @5xl 4 列），
            弹层窄容器不再被视口断点强推 4 列挤碎；默认精简 8 个，展开看全部 */}
        <div
          role="tabpanel"
          id={`panel-${active}`}
          aria-labelledby={`tab-${active}`}
          className="grid grid-cols-2 gap-px bg-border/50 @3xl:grid-cols-3 @5xl:grid-cols-4"
        >
          {rows.length === 0
            ? Array.from({ length: 8 }).map((_, i) => <CellSkeleton key={i} />)
            : visibleRows.map((row, i) => (
                <IndexCell
                  key={row.code}
                  row={row}
                  spark={sparks?.[row.code]}
                  sparkLoaded={sparks !== null}
                  flash={flashMap[row.code] ?? ''}
                  wide={isFull && cellSpanCls(rows.length, i === rows.length - 1) !== ''}
                  onOpen={openIndex}
                />
              ))}
        </div>

        {/* 展开/收起：大市场默认只展示 8 个（INITIAL_VISIBLE），避免长墙淹没页面 */}
        {rows.length > INITIAL_VISIBLE && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="flex w-full items-center justify-center gap-1.5 border-t border-border/60 bg-muted/20 py-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
          >
            {expanded ? (
              <>{t('monitor.collapseAll')}<ChevronUp className="size-3.5" aria-hidden /></>
            ) : (
              <>{t('monitor.expandAll', { total: rows.length })}<ChevronDown className="size-3.5" aria-hidden /></>
            )}
          </button>
        )}
      </div>

      {/* 指数详情弹层：实时走势 + 分时/日K 双模式 + 配置 chips */}
      <IndexDetailDialog open={detailOpen} row={selected} onOpenChange={setDetailOpen} />

      {/* 指数百科弹层：《全球指数大全》目录 + 实时点位联动 */}
      <IndexEncyclopediaDialog open={encyOpen} onOpenChange={setEncyOpen} indices={indices} onOpenIndex={openIndex} />

      {/* 快照库实时行情板：全球 10000 只热门标的 15s 自动刷新 */}
      <UniverseBoardDialog
        open={boardOpen}
        onOpenChange={setBoardOpen}
        onResearch={(query) => {
          setBoardOpen(false)
          onResearch?.(query)
        }}
      />
    </section>
  )
}
