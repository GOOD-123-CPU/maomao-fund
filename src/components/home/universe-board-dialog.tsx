'use client'

// 热门标的快照库 · 实时行情板
// - 数据底座：全球 10000 只热门标的（A+港+美，行情源验证零幻觉），实时价格 15s 自动轮询
// - 两种模式：热门榜（rank 分页 + 加载更多）/ 实时扫描榜（涨幅/跌幅/成交额/换手，服务端全市场扫描 90s 缓存）
// - 交互：市场 Tab、行内排序、搜索过滤（已加载行）、价格闪烁、整行点击查阅详情（分时/日K/指标）
//   一键发起研究

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ChevronDown, DatabaseZap, Layers, Search, X, Zap } from 'lucide-react'
import { formatPct } from '@/lib/client-utils'
import { CHIP_CLS } from '@/lib/terminal-ui'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { StockDetailDialog, type StockDetailRow } from './stock-detail-dialog'
import { Skeleton } from '@/components/ui/skeleton'

// ---------- 类型 ----------

interface BoardRow {
  code: string
  name: string
  market: 'SH' | 'SZ' | 'BJ' | 'HK' | 'US'
  industry: string | null
  rank: number
  price: number
  change: number
  changePct: number
  amount: number
  turnoverRate: number | null
  peTtm: number | null
  marketCap: number | null
  currency: string
  time: string
}

interface BoardPayload {
  rows: BoardRow[]
  mode: 'rank' | 'scan'
  scan?: { cached: boolean; scannedAt: number; total: number }
  ts: number
  hasMore: boolean
  error?: string
}

type MarketTab = 'ALL' | 'SH' | 'SZ' | 'BJ' | 'HK' | 'US'
type SortKey = 'rank' | 'gain' | 'loss' | 'amount' | 'turnover'

// CHIP_CLS 已收敛至 @/lib/terminal-ui（与黑话词典/指数百科/最近研究共享同一定义）

const MARKET_TABS: { key: MarketTab; label: string; en: string }[] = [
  { key: 'ALL', label: '全部', en: '全球热门 10000' },
  { key: 'SH', label: '沪市', en: '上交所' },
  { key: 'SZ', label: '深市', en: '深交所' },
  { key: 'BJ', label: '北交所', en: '北交所' },
  { key: 'HK', label: '港股', en: '港交所' },
  { key: 'US', label: '美股', en: 'NYSE / NASDAQ' },
]

const SORT_TABS: { key: SortKey; label: string; scan: boolean }[] = [
  { key: 'rank', label: '热门榜', scan: false },
  { key: 'gain', label: '涨幅榜', scan: true },
  { key: 'loss', label: '跌幅榜', scan: true },
  { key: 'amount', label: '成交额榜', scan: true },
  { key: 'turnover', label: '换手榜', scan: true },
]

const PAGE = 60
/** 单次渲染上限：热门榜累计加载行数达此值后不再追加「加载更多」，引导用搜索/筛选缩小范围 */
const RENDER_CAP = 360
const REFRESH_MS = 15_000

/**
 * 表头 / 数据行 / 骨架行 三处共用的逐轨网格（修复移动端表头与行错位）：
 * - <md：4 轨（序号 / 名称 / 涨跌幅 / 操作），最新价·成交额·换手PE·市值隐藏
 * - md 起：7 轨（+ 最新价 / 成交额 / 换手PE），市值隐藏
 * - lg 起：8 轨（+ 市值），全部单元格逐轨对应
 */
const ROW_GRID =
  'grid grid-cols-[2rem_minmax(0,1fr)_5.2rem_4.6rem] md:grid-cols-[2rem_minmax(0,1.5fr)_minmax(0,1fr)_5.2rem_4.6rem_4.4rem_3.6rem] lg:grid-cols-[2rem_minmax(0,1.5fr)_minmax(0,1fr)_5.2rem_4.6rem_4.4rem_3.6rem_4.4rem]'

// ---------- 格式化 ----------

function fmtPrice(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '—'
  return v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 成交额（腾讯源统一「万」为单位）→ 自适应 亿/万 */
function fmtAmount(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '—'
  if (v >= 1e4) return `${(v / 1e4).toFixed(2)}亿`
  if (v >= 1) return `${v.toFixed(0)}万`
  return '—'
}

function fmtCap(v: number | null): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return '—'
  if (v >= 1e4) return `${(v / 1e4).toFixed(2)}万亿`
  return `${v.toFixed(0)}亿`
}

const MARKET_TONE: Record<BoardRow['market'], string> = {
  SH: 'border-primary/35 bg-primary/10 text-primary',
  SZ: 'border-success/35 bg-success/10 text-success',
  BJ: 'border-hold/35 bg-hold/10 text-hold',
  HK: 'border-border bg-muted/40 text-tsec',
  US: 'border-risk/35 bg-risk/10 text-risk',
}

// ---------- 行组件 ----------

function BoardRowItem({
  row,
  flash,
  onResearch,
  onOpenDetail,
}: {
  row: BoardRow
  flash: string
  onResearch: (q: string) => void
  onOpenDetail: (row: BoardRow) => void
}) {
  const up = row.changePct >= 0
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpenDetail(row)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpenDetail(row)
        }
      }}
      aria-label={`查看 ${row.name} 实时详情`}
      className={cn(
        ROW_GRID,
        'group cursor-pointer items-center gap-2 border-b border-border/30 px-3 py-2 transition-colors last:border-b-0 hover:bg-muted/25 focus-visible:bg-muted/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/50 sm:px-4',
      )}
    >
      <span className="num text-right text-xs leading-none text-muted-foreground/55">{row.rank}</span>
      <div className="min-w-0">
        <p className="truncate text-[12.5px] font-semibold leading-tight group-hover:text-foreground" title={row.name}>{row.name}</p>
        <p className="num mt-0.5 flex items-center gap-1.5 text-xs leading-none text-muted-foreground/65">
          <span className={cn('rounded-sm border px-1 py-px font-semibold', MARKET_TONE[row.market])}>{row.market}</span>
          {row.code}
          {row.industry && <span className="hidden truncate text-xs opacity-70 md:inline">· {row.industry}</span>}
        </p>
      </div>
      <span key={row.price} className={cn('num hidden text-right text-[13px] font-semibold leading-none md:block', flash)} title={row.time}>
        {fmtPrice(row.price)}
        <span className="ml-1 text-xs font-normal text-muted-foreground/55">{row.currency}</span>
      </span>
      <span className={cn('num rounded-sm px-1.5 py-1 text-right text-[11.5px] font-semibold leading-none', up ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear')}>
        {formatPct(row.changePct)}
      </span>
      <span className="num hidden text-right text-xs leading-none text-muted-foreground/80 md:block" title="成交额">{fmtAmount(row.amount)}</span>
      <span className="num hidden text-right text-xs leading-none text-muted-foreground/80 md:block" title="换手率 / 市盈率TTM">
        {row.turnoverRate != null ? `${row.turnoverRate.toFixed(2)}%` : '—'}
        <span className="ml-1 opacity-60">/ {row.peTtm != null && row.peTtm > 0 ? row.peTtm.toFixed(1) : '—'}</span>
      </span>
      <span className="num hidden text-right text-xs leading-none text-muted-foreground/70 lg:block" title="总市值">{fmtCap(row.marketCap)}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onResearch(`${row.name} 是否值得投资`)
        }}
        onKeyDown={(e) => e.stopPropagation()}
        title={`对 ${row.name} 发起多智能体研究`}
        className="relative flex h-9 cursor-pointer items-center justify-center gap-1 rounded-sm border border-border/60 bg-muted/20 text-[10.5px] font-semibold text-muted-foreground transition-all duration-150 after:absolute after:-inset-1.5 after:rounded-sm after:content-[''] hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <Zap className="size-3" aria-hidden />
        研究
      </button>
    </div>
  )
}

function RowSkeleton() {
  return (
    <div
      className={cn(ROW_GRID, 'items-center gap-2 border-b border-border/30 px-3 py-2 sm:px-4')}
      aria-hidden
    >
      <Skeleton className="h-2.5 w-6 rounded-sm" />
      <div className="min-w-0 space-y-1">
        <Skeleton className="h-2.5 w-24 rounded-sm" />
        <Skeleton className="h-2 w-16 rounded-sm" />
      </div>
      <Skeleton className="hidden h-2.5 w-14 rounded-sm md:block" />
      <Skeleton className="h-2.5 w-12 rounded-sm" />
      <Skeleton className="hidden h-2.5 w-10 rounded-sm md:block" />
      <Skeleton className="hidden h-2.5 w-12 rounded-sm md:block" />
      <Skeleton className="hidden h-2.5 w-14 rounded-sm lg:block" />
      <Skeleton className="h-9 w-full rounded-sm" />
    </div>
  )
}

// ---------- 主组件 ----------

export function UniverseBoardDialog({
  open,
  onOpenChange,
  onResearch,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onResearch: (query: string) => void
}) {
  const [market, setMarket] = useState<MarketTab>('ALL')
  const [sort, setSort] = useState<SortKey>('rank')
  const [rows, setRows] = useState<BoardRow[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const [scanInfo, setScanInfo] = useState<{ cached: boolean; total: number } | null>(null)
  const [q, setQ] = useState('')
  const [stats, setStats] = useState<{ total: number; byMarket: Record<string, number> } | null>(null)
  const [flash, setFlash] = useState<Record<string, string>>({})
  const prevPriceRef = useRef<Record<string, number>>({})
  const loadedRef = useRef(PAGE)
  const { toast } = useToast()
  // 股票详情弹层：selected 与 open 分离，关闭动画期间保留 row 引用保证平滑退出
  const [detailRow, setDetailRow] = useState<StockDetailRow | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)

  const openDetail = useCallback((row: BoardRow) => {
    setDetailRow(row)
    setDetailOpen(true)
  }, [])

  const sortDef = SORT_TABS.find((s) => s.key === sort) ?? SORT_TABS[0]
  const isRank = sort === 'rank'

  // 打开时拉取库规模统计
  useEffect(() => {
    if (!open) return
    fetch('/api/universe?stats=1')
      .then((r) => r.json())
      .then((d: { total: number; byMarket: Record<string, number> }) => setStats(d))
      .catch(() => setStats(null))
  }, [open])

  const applyRows = useCallback((next: BoardRow[], replace: boolean) => {
    const map: Record<string, string> = {}
    let changed = false
    for (const r of next) {
      const key = `${r.market}:${r.code}`
      const prev = prevPriceRef.current[key]
      if (prev != null && r.price > 0 && prev !== r.price) {
        map[key] = r.price > prev ? 'flash-up' : 'flash-down'
        changed = true
      }
      // 价格为 0（本帧无行情）时保留上次价格基准，避免下次误闪
      prevPriceRef.current[key] = r.price > 0 ? r.price : prev ?? 0
    }
    const commit = () => {
      setRows((cur) => {
        const base = replace ? [] : cur
        const idx = new Map(base.map((r) => [`${r.market}:${r.code}`, r]))
        for (const r of next) idx.set(`${r.market}:${r.code}`, r)
        return [...idx.values()]
      })
      if (changed) setFlash(map)
    }
    requestAnimationFrame(commit)
  }, [])

  const fetchBoard = useCallback(
    async (opts: { append?: boolean } = {}) => {
      const append = opts.append && isRank
      const offset = append ? loadedRef.current : 0
      const limit = append ? PAGE : Math.max(loadedRef.current, PAGE)
      if (append) setLoading(true)
      else if (sortDef.scan) setScanning(true)
      else setLoading(true)
      try {
        const res = await fetch(
          `/api/universe/board?market=${market}&sort=${sort}&offset=${offset}&limit=${limit}`,
        )
        const data = (await res.json()) as BoardPayload
        if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`)
        if (append) loadedRef.current += data.rows.length
        else loadedRef.current = Math.max(data.rows.length, PAGE)
        applyRows(data.rows, !append)
        setHasMore(data.hasMore)
        setUpdatedAt(data.ts)
        setScanInfo(data.scan ? { cached: data.scan.cached, total: data.scan.total } : null)
        setError(null)
      } catch (e) {
        setError(e instanceof Error ? e.message : '拉取失败')
      } finally {
        setLoading(false)
        setScanning(false)
      }
    },
    [market, sort, isRank, sortDef.scan, applyRows],
  )

  // 市场/排序切换：重置状态重拉
  useEffect(() => {
    if (!open) return
    loadedRef.current = PAGE
    prevPriceRef.current = {}
    setRows([])
    setHasMore(false)
    setError(null)
    void fetchBoard()
  }, [open, market, sort, fetchBoard])

  // 15s 自动刷新（仅打开时）
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => void fetchBoard(), REFRESH_MS)
    return () => clearInterval(t)
  }, [open, fetchBoard])

  // 搜索过滤（作用于已加载行）
  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase()
    if (!kw) return rows
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(kw) ||
        r.code.toLowerCase().includes(kw) ||
        (r.industry ?? '').toLowerCase().includes(kw),
    )
  }, [rows, q])

  const upCount = rows.filter((r) => r.changePct > 0).length
  const downCount = rows.filter((r) => r.changePct < 0).length

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="panel-flat flex h-[calc(100%-2rem)] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl"
        aria-describedby={undefined}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>热门标的快照库 · 实时行情板</DialogTitle>
          <DialogDescription>全球 10000 只热门标的实时行情监控，点击任意标的查阅实时走势详情</DialogDescription>
        </DialogHeader>

        {/* ===== 头部 ===== */}
        <div className="shrink-0 border-b border-border/70 bg-background/85 px-4 pb-3 pt-4 backdrop-blur-md sm:px-5">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-sm border border-primary/40 bg-primary/10 text-primary">
              <DatabaseZap className="size-4.5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="flex flex-wrap items-baseline gap-2 text-base font-bold tracking-tight">
                热门标的快照库
                <span className={cn(CHIP_CLS, 'border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-primary')}>
                  {/* 总数未知时诚实降级为 —，不伪装成 10,000 */}
                  {stats ? `${stats.total.toLocaleString()} stocks` : '—'}
                </span>
                {stats && (
                  <span className={cn(CHIP_CLS, 'hidden border border-border/60 bg-muted/30 px-1.5 py-0.5 text-muted-foreground sm:inline-flex')}>
                    A股 {(stats.byMarket.SH ?? 0) + (stats.byMarket.SZ ?? 0) + (stats.byMarket.BJ ?? 0)} · 港股 {stats.byMarket.HK ?? 0} · 美股 {stats.byMarket.US ?? 0}
                  </span>
                )}
                <span className={cn(CHIP_CLS, 'border border-success/40 bg-success/10 px-1.5 py-0.5 text-success')}>
                  <span aria-hidden className="led mr-1" />
                  15s live
                </span>
              </h2>
              <p className="num mt-0.5 truncate text-xs uppercase tracking-[0.14em] text-muted-foreground">
                Global Hot Stock Universe · 行情源验证零幻觉 · 点击任意行查阅实时详情 · 实时价格由腾讯/雅虎行情层注入
              </p>
            </div>
            <div className="relative ml-auto hidden w-52 shrink-0 md:block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="过滤已加载标的…"
                className="h-8 pl-8 text-xs"
                aria-label="过滤快照库行情"
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="relative size-9 shrink-0 after:absolute after:-inset-1.5 after:rounded-md after:content-['']"
              onClick={() => onOpenChange(false)}
              aria-label="关闭快照库行情板"
            >
              <X className="size-4" aria-hidden />
            </Button>
          </div>

          {/* 市场 Tab + 排序 + 涨跌家数 */}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="按市场切换">
              {MARKET_TABS.map((m) => {
                const active = market === m.key
                const disabled = sortDef.scan && m.key === 'ALL'
                return (
                  <button
                    key={m.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={disabled}
                    title={disabled ? '扫描榜仅支持单市场' : m.en}
                    onClick={() => {
                      // 全市场 + 扫描榜互斥：切到全部时若当前是扫描榜则回落热门榜（toast 明示，不静默切换）
                      if (m.key === 'ALL' && sortDef.scan) {
                        setSort('rank')
                        toast({
                          title: '已切回热门榜',
                          description: '「全部」市场不支持实时扫描榜，已自动切换到热门榜；如需扫描请先选择单市场',
                        })
                      }
                      setMarket(m.key)
                    }}
                    className={cn(
                      'shrink-0 cursor-pointer rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors duration-150',
                      active ? 'border-primary/50 bg-primary/15 text-primary' : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground',
                      disabled && 'cursor-not-allowed opacity-35',
                    )}
                  >
                    {m.label}
                  </button>
                )
              })}
            </div>
            <span aria-hidden className="hidden h-4 w-px bg-border/60 sm:block" />
            <div className="flex items-center gap-1" role="group" aria-label="按榜单切换">
              {SORT_TABS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={sort === s.key}
                  onClick={() => {
                    // 扫描榜不支持全市场：自动切到深市（成交额最活跃），并用 toast 明示而非静默切换
                    if (s.scan && market === 'ALL') {
                      setMarket('SZ')
                      toast({
                        title: '已切换市场',
                        description: `${s.label}为全市场实时扫描榜，仅支持单市场，已自动切换到深市（可点击上方市场 Tab 更换）`,
                      })
                    }
                    setSort(s.key)
                  }}
                  title={s.scan ? '全市场实时扫描排序（服务端 90s 缓存，需单市场）' : '按建库时成交额热度排序'}
                  className={cn(
                    'shrink-0 cursor-pointer rounded-sm border px-2 py-1 text-xs font-medium transition-colors duration-150',
                    sort === s.key ? 'border-primary/60 bg-primary/15 text-primary' : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground',
                  )}
                >
                  {s.scan && <Activity className="mr-1 inline size-3" aria-hidden />}
                  {s.label}
                </button>
              ))}
            </div>
            <span className="num hidden items-center gap-2 text-xs text-muted-foreground/80 sm:flex">
              <span className="text-bull">▲{upCount}</span>
              <span className="text-bear">▼{downCount}</span>
            </span>
          </div>
        </div>

        {/* ===== 表头（与数据行/骨架共用 ROW_GRID，逐轨一致） ===== */}
        <div className={cn(ROW_GRID, 'shrink-0 items-center gap-2 border-b border-border/60 bg-muted/15 px-3 py-1.5 sm:px-4')}>
          <span className="micro-label text-right text-xs">#</span>
          <span className="micro-label text-xs">标的 · Snapshot Universe</span>
          <span className="micro-label hidden text-right text-xs md:block">最新价</span>
          <span className="micro-label text-right text-xs">涨跌幅</span>
          <span className="micro-label hidden text-right text-xs md:block">成交额</span>
          <span className="micro-label hidden text-right text-xs md:block">换手 / PE</span>
          <span className="micro-label hidden text-right text-xs lg:block">市值</span>
          <span className="micro-label text-center text-xs">AI</span>
        </div>

        {/* ===== 行情行 ===== */}
        <div className="nice-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {error ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <DatabaseZap className="size-7 text-muted-foreground/60" aria-hidden />
              <p className="text-sm text-muted-foreground">行情板拉取失败：{error}</p>
              <Button variant="outline" size="sm" className="h-9 text-xs" onClick={() => void fetchBoard()}>
                重试
              </Button>
            </div>
          ) : rows.length === 0 && loading ? (
            Array.from({ length: 14 }).map((_, i) => <RowSkeleton key={i} />)
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <Layers className="size-7 text-muted-foreground/60" aria-hidden />
              <p className="text-sm text-muted-foreground">暂无数据 — 切换市场或榜单试试</p>
            </div>
          ) : (
            <>
              {sortDef.scan && scanInfo && (
                <p className="num border-b border-border/40 bg-primary/5 px-3 py-1.5 text-xs text-muted-foreground/85 sm:px-4">
                  全市场实时扫描 · {scanInfo.total} 只 · {scanInfo.cached ? '90s 缓存' : '刚刚扫描'} · 仅展示前 {rows.length} 名
                </p>
              )}
              {filtered.map((r) => (
                <BoardRowItem
                  key={`${r.market}:${r.code}`}
                  row={r}
                  flash={flash[`${r.market}:${r.code}`] ?? ''}
                  onResearch={onResearch}
                  onOpenDetail={openDetail}
                />
              ))}
              {filtered.length === 0 && q && (
                <p className="px-6 py-10 text-center text-sm text-muted-foreground">已加载范围内没有匹配「{q}」的标的</p>
              )}
              {isRank && hasMore && !q && rows.length < RENDER_CAP && (
                <div className="flex items-center justify-center p-3">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 gap-1.5 text-xs"
                    disabled={loading}
                    onClick={() => void fetchBoard({ append: true })}
                  >
                    <ChevronDown className={cn('size-3.5', loading && 'animate-bounce')} aria-hidden />
                    加载更多（热门榜后续排名）
                  </Button>
                </div>
              )}
              {isRank && rows.length >= RENDER_CAP && (
                <p className="micro-label border-t border-border/40 px-4 py-2.5 text-center text-xs text-muted-foreground/70">
                  已达单次渲染上限，请使用搜索/筛选缩小范围
                </p>
              )}
            </>
          )}
        </div>

        {/* ===== 底部状态条 ===== */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 bg-muted/15 px-4 py-2">
          <span className="num flex items-center gap-1.5 text-xs text-muted-foreground/85">
            <span aria-hidden className={cn('block size-1.5 rounded-full', scanning ? 'bg-primary live-dot' : 'bg-success')} />
            {scanning ? '全市场扫描中…' : updatedAt ? `更新于 ${new Date(updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}` : '--:--:--'}
            <span className="opacity-60">· 每 15s 自动刷新</span>
          </span>
          <span className="num hidden text-xs text-muted-foreground/70 sm:inline">
            已加载 {rows.length} / {stats ? stats.total.toLocaleString() : '—'} 只
          </span>
          <span className="num ml-auto hidden text-xs text-muted-foreground/60 lg:inline">
            热门榜 = 建库时成交额热度序 · 扫描榜 = 全市场实时排序 · 点行查阅详情 · 点「研究」发起多智能体投委会
          </span>
        </div>
      </DialogContent>
    </Dialog>
    <StockDetailDialog
      open={detailOpen}
      row={detailRow}
      onOpenChange={setDetailOpen}
      onResearch={onResearch}
    />
    </>
  )
}
