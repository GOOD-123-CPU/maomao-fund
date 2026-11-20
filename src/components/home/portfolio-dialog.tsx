'use client'

// 组合分析工作区（规格 Task 2-e §5.7）：
// Dialog 内改为分区工作区：输入区 / 校验区 / 结果区；简短组合仍可从弹窗入口进入
// （mm:open-portfolio 打开事件由 home-view 监听，本组件 props 不变）。
// - 股票通过代码 / 交易所识别（名称仅作展示；解析 chip 显示 code · market · currency）
// - 重复 / 未识别 / 不同币种分别提示（逐条行内校验区消息，不笼统报错）
// - 权重校验：负数 / 超过 100 / 非数字 / 总和偏差，各自明确文案
// - 现金单列（开关 + 独立权重行），可一键补足至 100%，不静默补足
// - 结果区区分「程序计算」（HHI / 多样化 / 行业暴露）与「模型解释」（叙述与建议），并标注数据来源
// - 保留「基于演示快照和统计模型」范围说明

import { useMemo, useRef, useState } from 'react'
import { GitFork } from 'lucide-react'
import {
  ArrowDown,
  ArrowUp,
  Eye,
  Loader2,
  Minus,
  PieChart,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import type { PortfolioResult } from '@/lib/types'
import type { StockProfile } from '@/lib/types'
import { riskTone } from '@/lib/client-utils'
import { cn } from '@/lib/utils'
import { findStock, searchStocks } from '@/lib/data/stocks'
import { useToast } from '@/hooks/use-toast'
import { useI18n } from '@/lib/i18n/provider'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ModelOutputChip } from '@/components/ui/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'

interface HoldingRow {
  key: string
  input: string
  weight: string
}

type IssueKind = 'error' | 'warning'

interface RowIssue {
  key: string
  kind: IssueKind
  msg: string
}

const ACTION_KEYS = {
  reduce: 'pf.action.reduce',
  increase: 'pf.action.increase',
  hold: 'pf.action.hold',
  watch: 'pf.action.watch',
} as const

const ACTION_META: Record<PortfolioResult['suggestions'][number]['action'], { icon: typeof ArrowDown; cls: string }> = {
  reduce: { icon: ArrowDown, cls: 'bg-bear/10 text-bear' },
  increase: { icon: ArrowUp, cls: 'bg-bull/10 text-bull' },
  hold: { icon: Minus, cls: 'bg-hold/10 text-hold' },
  watch: { icon: Eye, cls: 'bg-muted text-muted-foreground' },
}

const LEVEL_DOT: Record<PortfolioResult['metrics'][number]['level'], string> = {
  good: 'bg-success',
  warn: 'bg-hold',
  bad: 'bg-danger',
}

const CASH_NAME = '现金'

let rowSeq = 0
const newRow = (): HoldingRow => {
  rowSeq += 1
  return { key: `row-${rowSeq}`, input: '', weight: '' }
}

/** 代码 / 交易所优先识别；「名称(代码)」与「代码」均可，名称仅作展示 */
function resolveStock(input: string): StockProfile | null {
  const raw = input.trim()
  if (!raw) return null
  const m = raw.match(/^(.+?)[（(]([^（）()]+)[）)]$/)
  if (m) return findStock(m[2].trim()) ?? findStock(m[1].trim())
  return findStock(raw)
}

/** 解析权重输入：空 / 非数字 / 负数 / 超上限分门别类 */
function parseWeight(raw: string): { state: 'empty' | 'nan' | 'negative' | 'over' | 'zero' | 'ok'; value: number } {
  const s = raw.trim()
  if (!s) return { state: 'empty', value: 0 }
  const n = Number.parseFloat(s)
  if (!Number.isFinite(n)) return { state: 'nan', value: 0 }
  if (n < 0) return { state: 'negative', value: n }
  if (n > 100) return { state: 'over', value: n }
  if (n === 0) return { state: 'zero', value: n }
  return { state: 'ok', value: n }
}

function StockInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  ariaLabel: string
}) {
  const [open, setOpen] = useState(false)
  const hits = useMemo(() => (value.trim() ? searchStocks(value, 5) : []), [value])
  return (
    <div className="relative flex-1">
      <Input
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        className="h-11"
      />
      {open && hits.length > 0 && (
        <ul className="panel nice-scroll absolute inset-x-0 top-full z-20 mt-1 max-h-52 overflow-y-auto p-1">
          {hits.map((h) => (
            <li key={h.code}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault()
                  onChange(`${h.name}(${h.code})`)
                  setOpen(false)
                }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start text-sm transition-colors hover:bg-muted/60"
              >
                <span className="truncate">
                  {h.name}
                  <span className="num ms-1.5 text-xs text-muted-foreground">{h.code}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{h.industry}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ResultSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-2/3 rounded-md" />
      <Skeleton className="h-24 w-full rounded-lg" />
      <Skeleton className="h-40 w-full rounded-lg" />
    </div>
  )
}

/** 区块标题：micro-label + 标题 + 右侧性质徽章 */
function SectionHead({ micro, title, badge, badgeTone }: { micro: string; title: string; badge?: string; badgeTone?: 'program' | 'model' }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="micro-label">{micro}</span>
      <h3 className="text-sm font-semibold">{title}</h3>
      {badge && (
        <span
          className={cn(
            'ms-auto inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
            badgeTone === 'model' ? 'border-border bg-muted/40 text-muted-foreground' : 'border-verified/40 bg-verified/10 text-verified',
          )}
        >
          {badge}
        </span>
      )}
    </div>
  )
}

interface PortfolioDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function PortfolioDialog({ open, onOpenChange }: PortfolioDialogProps) {
  const { t } = useI18n()
  const [rows, setRows] = useState<HoldingRow[]>([newRow()])
  const [cashOn, setCashOn] = useState(false)
  const [cashWeight, setCashWeight] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<PortfolioResult | null>(null)
  const { toast } = useToast()
  const scrollRef = useRef<HTMLDivElement>(null)

  /** 行视图：解析结果 + 权重解析 + 行级问题（重复 / 未识别 / 权重） */
  const rowViews = useMemo(() => rows.map((r) => {
    const stock = resolveStock(r.input)
    const w = parseWeight(r.weight)
    return { row: r, stock, weight: w }
  }), [rows])

  const validation = useMemo(() => {
    const issues: RowIssue[] = []
    const activeRows = rowViews.filter(v => v.row.input.trim() || v.row.weight.trim())
    const seenCode = new Map<string, number>()
    rowViews.forEach((v, idx) => {
      const n = idx + 1
      const isActive = !!(v.row.input.trim() || v.row.weight.trim())
      if (!isActive) return
      if (!v.row.input.trim()) {
        issues.push({ key: `empty-${v.row.key}`, kind: 'error', msg: t('pf.val.emptyRow', { index: n }) })
      }
      // 权重校验：非数字 / 负数 / 超 100 / 零（各自明确文案）
      if (v.row.input.trim() || v.row.weight.trim()) {
        if (v.weight.state === 'empty') issues.push({ key: `w-empty-${v.row.key}`, kind: 'error', msg: t('pf.val.nonNumeric', { index: n }) })
        else if (v.weight.state === 'nan') issues.push({ key: `w-nan-${v.row.key}`, kind: 'error', msg: t('pf.val.nonNumeric', { index: n }) })
        else if (v.weight.state === 'negative') issues.push({ key: `w-neg-${v.row.key}`, kind: 'error', msg: t('pf.val.negative', { index: n }) })
        else if (v.weight.state === 'over') issues.push({ key: `w-over-${v.row.key}`, kind: 'error', msg: t('pf.val.over100', { index: n }) })
        else if (v.weight.state === 'zero') issues.push({ key: `w-zero-${v.row.key}`, kind: 'error', msg: t('pf.val.zero', { index: n }) })
      }
      // 识别与重复
      if (v.row.input.trim()) {
        if (!v.stock) {
          issues.push({ key: `unknown-${v.row.key}`, kind: 'warning', msg: t('pf.val.unknown', { input: v.row.input.trim() }) })
        } else {
          const first = seenCode.get(v.stock.code)
          if (first !== undefined) {
            issues.push({ key: `dup-${v.row.key}`, kind: 'error', msg: t('pf.val.dup', { name: v.stock.name, index: first }) })
          } else {
            seenCode.set(v.stock.code, n)
          }
        }
      }
    })
    // 现金权重校验（独立文案，不与股票行混用）
    if (cashOn) {
      const cw = parseWeight(cashWeight)
      if (cw.state === 'empty' || cw.state === 'nan') issues.push({ key: 'cash-nan', kind: 'error', msg: t('pf.val.cashNonNumeric') })
      else if (cw.state === 'negative') issues.push({ key: 'cash-neg', kind: 'error', msg: t('pf.val.cashNegative') })
      else if (cw.state === 'over') issues.push({ key: 'cash-over', kind: 'error', msg: t('pf.val.cashOver100') })
      else if (cw.state === 'zero') issues.push({ key: 'cash-zero', kind: 'error', msg: t('pf.val.cashZero') })
    }
    // 有效权重合计（股票 + 现金）与 100% 偏差
    const stockTotal = rowViews.reduce((acc, v) => acc + (v.weight.state === 'ok' ? v.weight.value : 0), 0)
    const cashTotal = cashOn ? (parseWeight(cashWeight).state === 'ok' ? parseWeight(cashWeight).value : 0) : 0
    const grand = stockTotal + cashTotal
    const anyActive = activeRows.length > 0 || (cashOn && cashWeight.trim() !== '')
    if (anyActive && activeRows.length === 0 && !cashOn) {
      issues.push({ key: 'all-empty', kind: 'error', msg: t('pf.val.allEmpty') })
    }
    if (anyActive && Math.abs(grand - 100) > 0.05) {
      issues.push({ key: 'deviation', kind: 'error', msg: t('pf.val.deviation', { total: grand.toFixed(1), delta: Math.abs(grand - 100).toFixed(1) }) })
    }
    // 不同币种提示（现金视为 CNY）
    const currencies = new Set(rowViews.filter(v => v.stock && v.weight.state === 'ok').map(v => v.stock!.currency))
    if (cashOn && parseWeight(cashWeight).state === 'ok') currencies.add('CNY')
    if (currencies.size > 1) {
      issues.push({ key: 'currency', kind: 'warning', msg: t('pf.val.currency', { list: [...currencies].join('、') }) })
    }
    const hardErrors = issues.filter(i => i.kind === 'error')
    const hasHoldings = rowViews.some(v => (v.row.input.trim() || v.row.weight.trim()) && v.weight.state === 'ok')
    return {
      issues,
      hardErrors,
      canSubmit: hardErrors.length === 0 && hasHoldings,
      stockTotal,
      cashTotal,
      grand,
      anyActive,
    }
  }, [rowViews, cashOn, cashWeight, t])

  const enableCash = () => {
    setCashOn(true)
    // 显式补足：把当前差额填入现金权重（可见、可编辑），不静默归一化
    if (!cashWeight.trim()) {
      const remainder = Math.max(0, Math.round((100 - validation.stockTotal) * 10) / 10)
      setCashWeight(remainder > 0 ? String(remainder) : '')
    }
  }

  const fillCashRemainder = () => {
    const remainder = Math.max(0, Math.round((100 - validation.stockTotal) * 10) / 10)
    setCashWeight(remainder > 0 ? String(remainder) : '0')
  }

  const reset = () => {
    setRows([newRow()])
    setCashOn(false)
    setCashWeight('')
    setResult(null)
    setError(null)
    setLoading(false)
  }

  const updateRow = (key: string, patch: Partial<HoldingRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  const analyze = async () => {
    if (loading) return
    if (!validation.canSubmit) {
      toast({ title: t('pf.val.needFix'), variant: 'destructive' })
      return
    }
    const holdings = rowViews
      .filter(v => (v.row.input.trim() || v.row.weight.trim()) && v.weight.state === 'ok')
      .map(v => ({ name: v.stock?.name ?? v.row.input.trim(), weight: v.weight.value }))
    if (cashOn) {
      const cw = parseWeight(cashWeight)
      if (cw.state === 'ok') holdings.push({ name: CASH_NAME, weight: cw.value })
    }
    setLoading(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/portfolio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ holdings }),
      })
      const data = (await res.json().catch(() => null)) as { result?: PortfolioResult; error?: string } | null
      if (!res.ok || !data?.result) throw new Error(data?.error ?? t('pf.fail.generic'))
      setResult(data.result)
      window.setTimeout(() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 50)
    } catch (e) {
      const msg = e instanceof Error ? e.message : t('pf.fail.generic')
      setError(msg)
      toast({ title: t('pf.fail.title'), description: msg, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  const risk = riskTone(result?.riskLevel)
  const filledRows = rowViews.filter(v => v.weight.state === 'ok')
  const pctOf = (w: number) => (validation.grand > 0 ? (w / validation.grand) * 100 : 0)

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) reset()
      }}
    >
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-5 py-4 sm:px-6">
          <p className="micro-label">{t('pf.micro')}</p>
          <DialogTitle className="flex items-center gap-2.5 text-lg">
            <span className="flex size-8 items-center justify-center rounded-md border border-primary/40 bg-primary/10 text-primary">
              <PieChart className="size-4" aria-hidden />
            </span>
            {t('pf.title')}
          </DialogTitle>
          <DialogDescription>{t('pf.desc')}</DialogDescription>
        </DialogHeader>

        <div ref={scrollRef} className="nice-scroll flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {!result && !loading && (
            <div className="space-y-5">
              {/* 输入区 */}
              <section className="space-y-3" aria-label={t('pf.section.input')}>
                <SectionHead micro="01 · INPUT" title={t('pf.section.input')} />
                <div className="space-y-2">
                  {rows.map((row, i) => {
                    const v = rowViews[i]
                    const dupKey = `dup-${row.key}`
                    const unknownKey = `unknown-${row.key}`
                    const dup = validation.issues.find(x => x.key === dupKey)
                    const unknown = validation.issues.find(x => x.key === unknownKey)
                    return (
                      <div key={row.key} className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                          <span className="num w-6 shrink-0 text-center text-xs text-muted-foreground/70">
                            {String(i + 1).padStart(2, '0')}
                          </span>
                          <StockInput
                            value={row.input}
                            onChange={(val) => updateRow(row.key, { input: val })}
                            placeholder={t('pf.stock.ph')}
                            ariaLabel={t('pf.stock.aria', { index: i + 1 })}
                          />
                          <Input
                            value={row.weight}
                            onChange={(e) => {
                              // 只允许数字与一个小数点；越界值交由校验区给出明确文案
                              const cleaned = e.target.value.replace(/[^\d.]/g, '').replace(/^(\d*\.\d*).*\./, '$1')
                              updateRow(row.key, { weight: cleaned })
                            }}
                            inputMode="decimal"
                            placeholder={t('pf.weight.ph')}
                            aria-label={t('pf.weight.aria', { index: i + 1 })}
                            className="num h-11 w-24 shrink-0"
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-11 shrink-0 text-muted-foreground hover:text-danger"
                            onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== row.key) : prev))}
                            disabled={rows.length <= 1}
                            aria-label={t('pf.remove.aria', { index: i + 1 })}
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </Button>
                        </div>
                        {/* 行内识别 chip：代码 · 市场 · 币种（名称仅作展示） */}
                        <div className="flex min-h-5 flex-wrap items-center gap-2 ps-8">
                          {v?.stock ? (
                            <span className="inline-flex items-center rounded border border-verified/40 bg-verified/10 px-1.5 py-0.5 text-xs text-verified">
                              <span className="num">{t('pf.stock.resolved', { code: v.stock.code, market: v.stock.market, currency: v.stock.currency })}</span>
                            </span>
                          ) : row.input.trim() ? (
                            <span className="inline-flex items-center rounded border border-pending/40 bg-pending/10 px-1.5 py-0.5 text-xs text-pending">
                              {t('pf.stock.unresolved')}
                            </span>
                          ) : null}
                          {dup && <span className="text-xs text-rejected">{dup.msg}</span>}
                          {!dup && unknown && <span className="text-xs text-pending">{unknown.msg}</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* 现金单列（不静默补足） */}
                <div className="rounded-md border border-border p-3">
                  <div className="flex items-center gap-3">
                    <Switch id="pf-cash-switch" checked={cashOn} onCheckedChange={(v) => (v ? enableCash() : setCashOn(false))} />
                    <Label htmlFor="pf-cash-switch" className="cursor-pointer text-sm font-medium">{t('pf.cash.enable')}</Label>
                    {cashOn && (
                      <Button type="button" variant="outline" size="sm" className="min-h-9" onClick={fillCashRemainder}>
                        {t('pf.cash.fill')}
                      </Button>
                    )}
                  </div>
                  {cashOn && (
                    <div className="mt-3 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="flex h-11 min-w-24 items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 text-sm font-medium">
                          {t('pf.cash.label')}
                        </span>
                        <Input
                          value={cashWeight}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^\d.]/g, '').replace(/^(\d*\.\d*).*\./, '$1')
                            setCashWeight(cleaned)
                          }}
                          inputMode="decimal"
                          placeholder={t('pf.weight.ph')}
                          aria-label={t('pf.cash.aria')}
                          className="num h-11 w-24"
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">{t('pf.cash.note')}</p>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-9 gap-1"
                    onClick={() => setRows((prev) => (prev.length < 10 ? [...prev, newRow()] : prev))}
                    disabled={rows.length >= 10}
                    title={rows.length >= 10 ? t('pf.addRowMax') : undefined}
                  >
                    <Plus className="size-4" aria-hidden />
                    {rows.length >= 10 ? t('pf.addRowMax') : t('pf.addRow')}
                  </Button>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="num text-muted-foreground">{t('pf.total.stocks', { total: validation.stockTotal.toFixed(1) })}</span>
                    {cashOn && <span className="num text-muted-foreground">{t('pf.total.cash', { cash: validation.cashTotal.toFixed(1) })}</span>}
                    <span className={cn('num font-semibold', Math.abs(validation.grand - 100) <= 0.05 ? 'text-success' : 'text-rejected')}>
                      {t('pf.total.grand', { total: validation.grand.toFixed(1) })}
                    </span>
                  </span>
                </div>
              </section>

              {/* 校验区 */}
              <section className="space-y-2" aria-label={t('pf.section.validate')}>
                <SectionHead micro="02 · VALIDATION" title={t('pf.section.validate')} />
                <div className="space-y-1.5">
                  {validation.issues.length === 0 ? (
                    <p role="status" className="flex items-center gap-2 rounded-md border border-verified/40 bg-verified/10 px-3 py-2 text-xs text-verified">
                      <span aria-hidden className="led" />
                      {t('pf.val.ok')}
                    </p>
                  ) : (
                    validation.issues.map(issue => (
                      <p
                        key={issue.key}
                        role={issue.kind === 'error' ? 'alert' : 'status'}
                        className={cn(
                          'flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-5',
                          issue.kind === 'error' ? 'border-rejected/40 bg-rejected/10 text-rejected' : 'border-pending/40 bg-pending/10 text-pending',
                        )}
                      >
                        <span aria-hidden className={cn('led mt-1.5', issue.kind === 'error' ? 'text-rejected' : 'text-pending')} />
                        {issue.msg}
                      </p>
                    ))
                  )}
                </div>
                {error && (
                  <Alert variant="destructive" className="border-danger/40">
                    <ShieldAlert className="size-4" aria-hidden />
                    <AlertTitle>{t('pf.fail.title')}</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
              </section>
            </div>
          )}

          {loading && <ResultSkeleton />}

          {/* 结果区 */}
          {result && !loading && (
            <div className="space-y-5" aria-label={t('pf.section.result')}>
              <SectionHead micro="03 · RESULT" title={t('pf.section.result')} badge={t('pf.result.program')} badgeTone="program" />

              {/* 程序计算：集中度 + 多样化得分（HHI 口径透明） */}
              <div className="panel-flat flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="micro-label">{t('pf.hhi.label')}</p>
                  <p className="num mt-1.5 text-4xl font-bold leading-none tracking-tight">
                    {result.concentrationHHI}
                  </p>
                  <p className="micro-label mt-2 text-primary">{result.concentrationLabel}</p>
                </div>
                <div className="flex min-w-36 flex-1 flex-col gap-1.5 sm:max-w-56">
                  <div className="flex items-center justify-between gap-2">
                    <span className="micro-label flex items-center gap-1.5">
                      <GitFork className="size-3 text-primary" aria-hidden />
                      {t('pf.divers.label')}
                    </span>
                    <span
                      className={cn(
                        'num text-sm font-bold',
                        result.diversificationScore >= 60 ? 'text-success' : result.diversificationScore >= 30 ? 'text-hold' : 'text-danger',
                      )}
                    >
                      {result.diversificationScore}
                      <span className="text-xs font-medium text-muted-foreground">/100</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        result.diversificationScore >= 60 ? 'bg-success' : result.diversificationScore >= 30 ? 'bg-hold' : 'bg-danger',
                      )}
                      style={{ width: `${Math.min(100, Math.max(0, result.diversificationScore))}%` }}
                    />
                  </div>
                  <p className="text-xs leading-4 text-muted-foreground">{t('pf.divers.formula')}</p>
                </div>
                <span
                  className={cn(
                    'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold',
                    risk.badge,
                  )}
                >
                  <span aria-hidden className="led" />
                  {t('pf.risk.badge', { level: result.riskLevel })}
                </span>
              </div>

              {/* 数据来源标注（集中度与行业暴露） */}
              <p className="text-xs leading-5 text-muted-foreground">{t('pf.result.dataSource')}</p>

              {/* 持仓权重条（含现金） */}
              {filledRows.length > 0 && (
                <div>
                  <p className="micro-label mb-3">{t('pf.holdings.label')}</p>
                  <div className="space-y-2.5">
                    {filledRows.map((v) => {
                      const w = v.weight.value
                      const share = pctOf(w)
                      return (
                        <div key={v.row.key}>
                          <div className="mb-1 flex items-baseline justify-between gap-2">
                            <span className="truncate text-[13px] font-medium">{v.stock?.name ?? v.row.input.trim()}</span>
                            <span className="num shrink-0 text-xs text-muted-foreground">
                              {w.toFixed(1)}% · {t('pf.share', { pct: share.toFixed(0) })}
                            </span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-primary/80" style={{ width: `${share}%` }} />
                          </div>
                        </div>
                      )
                    })}
                    {cashOn && validation.cashTotal > 0 && (
                      <div>
                        <div className="mb-1 flex items-baseline justify-between gap-2">
                          <span className="truncate text-[13px] font-medium">{t('pf.cash.label')}</span>
                          <span className="num shrink-0 text-xs text-muted-foreground">
                            {validation.cashTotal.toFixed(1)}% · {t('pf.share', { pct: pctOf(validation.cashTotal).toFixed(0) })}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary/50" style={{ width: `${pctOf(validation.cashTotal)}%` }} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div aria-hidden className="h-px bg-border/60" />

              {/* 行业暴露（程序计算；未识别标的归入未知） */}
              <div>
                <SectionHead micro="Sector Exposure" title={t('pf.sector.label')} />
                <div className="mt-3 space-y-3">
                  {result.sectorExposure.map((s) => (
                    <div key={s.sector}>
                      <div className="mb-1 flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-medium">{s.sector}</span>
                        <span className="num text-xs text-muted-foreground">{s.weight.toFixed(1)}%</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            'h-full rounded-full',
                            s.weight >= 40 ? 'bg-risk/80' : 'bg-primary/80',
                          )}
                          style={{ width: `${Math.min(100, Math.max(0, s.weight))}%` }}
                        />
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">{s.names.join(' · ')}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div aria-hidden className="h-px bg-border/60" />

              {/* 组合指标（程序计算） */}
              <div>
                <SectionHead micro="Metrics" title={t('pf.metrics.label')} />
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {result.metrics.map((m) => (
                    <div key={m.name} className="panel-flat flex items-start gap-2.5 p-3">
                      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', LEVEL_DOT[m.level])} aria-hidden />
                      <div className="min-w-0">
                        <p className="flex items-baseline gap-2 text-[13px] font-medium">
                          {m.name}
                          <span className="num text-xs text-foreground/80">{m.value}</span>
                        </p>
                        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{m.note}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div aria-hidden className="h-px bg-border/60" />

              {/* 模型解释区（ModelOutputChip + 范围说明） */}
              <div>
                <SectionHead micro="Model Interpretation" title={t('pf.result.model')} badge={t('pf.result.model')} badgeTone="model" />
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{t('pf.result.modelNote')}</p>
                <div className="mt-2"><ModelOutputChip label={t('pf.result.model')} /></div>
                <p className="mt-3 text-sm leading-7 text-tsec">{result.summary}</p>
              </div>

              <div>
                <SectionHead micro="Suggestions" title={t('pf.suggestions.label')} />
                <ul className="mt-3 space-y-2">
                  {result.suggestions.map((s, i) => {
                    const meta = ACTION_META[s.action]
                    const Icon = meta.icon
                    return (
                      <li key={`${s.name}-${i}`} className="panel-flat flex items-start gap-2.5 p-3">
                        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md', meta.cls)}>
                          <Icon className="size-3.5" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium">
                            {t(ACTION_KEYS[s.action])} · {s.name}
                          </p>
                          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{s.reason}</p>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </div>

              <p className="text-xs leading-5 text-muted-foreground">{t('pf.result.programNote')}</p>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 gap-2 border-t border-border px-5 py-4 sm:justify-between sm:px-6">
          {result ? (
            <>
              <Button variant="ghost" onClick={reset} className="min-h-10">
                {t('pf.reedit')}
              </Button>
              <Button onClick={() => onOpenChange(false)} className="min-h-10">
                {t('pf.done')}
              </Button>
            </>
          ) : (
            <>
              <p className="hidden text-xs text-muted-foreground sm:block">{t('pf.scopeNote')}</p>
              <Button onClick={() => void analyze()} disabled={loading} className="min-h-10 gap-2">
                {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {t('pf.submit')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
