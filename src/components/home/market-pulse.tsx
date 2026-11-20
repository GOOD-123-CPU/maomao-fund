'use client'

// Market Pulse · 行情脉搏（HOME-01 紧凑摘要版）
// 单行关键数字（市场宽度 / 平均涨幅 / 领涨 / 领跌 / 盘面温度）不抢占主输入区；
// 点击整行展开 Popover 完整指标矩阵（含逐格口径说明与最大振幅）。
// 全部指标由 /api/indices 真实行情快照确定性派生（零虚构）；数据不足（行情未到）时逐格降级为 —，绝不占位假数字。
// 指标口径：
// - 市场宽度：监控指数中上涨/平盘/下跌家数（宽度条）
// - 平均涨幅：全部有效涨跌幅算术平均
// - 领涨 / 领跌：涨跌幅极值指数
// - 最大振幅：max((high−low)/昨收×100)，高低昨收齐备者参与
// - 盘面温度：按平均涨幅确定性分档（可解释规则，非模型输出）

import { useMemo, useState } from 'react'
import { Activity, ChevronDown } from 'lucide-react'
import { useI18n } from '@/lib/i18n/provider'
import type { IndicesState } from '@/components/home/market-monitor'
import type { IndexRow } from '@/hooks/use-indices'
import { formatPct } from '@/lib/client-utils'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

interface PulseCell {
  /** EN 微标签（终端风设计元素，不随界面语言变化） */
  en: string
  label: string
  value: string
  tone?: string
  bar?: React.ReactNode
  hint: string
}

export function MarketPulse({ indices }: { indices: IndicesState }) {
  const { t } = useI18n()
  const { data } = indices
  const [matrixOpen, setMatrixOpen] = useState(false)

  const pulse = useMemo(() => {
    if (!data) return null
    const rows: IndexRow[] = Object.values(data.groups).flat().filter((r) => r && r.name)
    const withPct = rows.filter((r) => r.changePct != null && Number.isFinite(r.changePct))
    if (withPct.length === 0) return null

    const up = withPct.filter((r) => (r.changePct ?? 0) > 0).length
    const down = withPct.filter((r) => (r.changePct ?? 0) < 0).length
    const flat = withPct.length - up - down
    const avgPct = withPct.reduce((s, r) => s + (r.changePct ?? 0), 0) / withPct.length
    const best = withPct.reduce((a, b) => ((b.changePct ?? 0) > (a.changePct ?? 0) ? b : a))
    const worst = withPct.reduce((a, b) => ((b.changePct ?? 0) < (a.changePct ?? 0) ? b : a))

    // 最大振幅：需要 high/low/prevClose 齐备且昨收 > 0
    let swing: { row: IndexRow; pct: number } | null = null
    for (const r of rows) {
      const h = r.high
      const l = r.low
      const p = r.prevClose
      if (h == null || l == null || p == null || !Number.isFinite(h) || !Number.isFinite(l) || !(p > 0)) continue
      const pct = ((h - l) / p) * 100
      if (!Number.isFinite(pct) || pct <= 0) continue
      if (!swing || pct > swing.pct) swing = { row: r, pct }
    }

    // 盘面温度：确定性规则分档（平均涨幅驱动）
    const temp =
      avgPct <= -1
        ? { label: t('pulse.tempCold'), cls: 'text-bear' }
        : avgPct <= -0.15
          ? { label: t('pulse.tempWeak'), cls: 'text-bear/90' }
          : avgPct < 0.15
            ? { label: t('pulse.tempNeutral'), cls: 'text-hold' }
            : avgPct < 1
              ? { label: t('pulse.tempWarm'), cls: 'text-bull/90' }
              : { label: t('pulse.tempHot'), cls: 'text-bull' }

    const total = Math.max(1, up + down + flat)
    return { rows: withPct.length, up, down, flat, total, avgPct, best, worst, swing, temp }
  }, [data, t])

  if (!pulse) {
    // loading 骨架：与紧凑摘要同一行高，避免数据到达后布局跳动
    return (
      <section className="panel-flat flex min-h-11 items-center gap-2 px-4 py-2.5" role="status" aria-label={t('pulse.loadingAria')}>
        <Activity className="size-3.5 text-primary" aria-hidden />
        <span className="micro-label shrink-0">Market Pulse · {t('pulse.title')}</span>
        <span className="micro-label ms-auto flex shrink-0 items-center gap-1.5 text-xs">
          <span aria-hidden className="led text-hold" />
          {t('pulse.loading')}
        </span>
      </section>
    )
  }

  const cells: PulseCell[] = [
    {
      en: 'Breadth',
      label: t('pulse.breadth'),
      value: `${pulse.up}▲ / ${pulse.down}▼ / ${pulse.flat}＝`,
      hint: t('pulse.breadthHint', { total: pulse.rows, up: pulse.up, down: pulse.down, flat: pulse.flat }),
      bar: (
        <div className="flex h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full bg-bull/80" style={{ width: `${(pulse.up / pulse.total) * 100}%` }} />
          <div className="h-full bg-muted-foreground/35" style={{ width: `${(pulse.flat / pulse.total) * 100}%` }} />
          <div className="h-full bg-bear/80" style={{ width: `${(pulse.down / pulse.total) * 100}%` }} />
        </div>
      ),
    },
    {
      en: 'Avg Change',
      label: t('pulse.avg'),
      value: formatPct(pulse.avgPct),
      tone: pulse.avgPct >= 0 ? 'text-bull' : 'text-bear',
      hint: t('pulse.avgHint', { total: pulse.rows }),
    },
    {
      en: 'Top Gainer',
      label: t('pulse.gainer'),
      value: `${pulse.best.name} ${formatPct(pulse.best.changePct ?? 0)}`,
      tone: 'text-bull',
      hint: t('pulse.gainerHint'),
    },
    {
      en: 'Top Loser',
      label: t('pulse.loser'),
      value: `${pulse.worst.name} ${formatPct(pulse.worst.changePct ?? 0)}`,
      tone: 'text-bear',
      hint: t('pulse.loserHint'),
    },
    {
      en: 'Max Swing',
      label: t('pulse.swing'),
      value: pulse.swing ? `${pulse.swing.row.name} ${pulse.swing.pct.toFixed(2)}%` : '—',
      tone: 'text-hold',
      hint: t('pulse.swingHint'),
    },
    {
      en: 'Tape Temp',
      label: t('pulse.temp'),
      value: pulse.temp.label,
      tone: pulse.temp.cls,
      hint: t('pulse.tempHint', { avg: formatPct(pulse.avgPct) }),
    },
  ]

  return (
    <section className="panel-flat overflow-hidden" aria-label={t('pulse.aria')}>
      <Popover open={matrixOpen} onOpenChange={setMatrixOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t('pulse.openAria')}
            aria-expanded={matrixOpen}
            className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-start outline-none transition-colors duration-150 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <Activity className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span className="micro-label shrink-0">
              Market Pulse · <span>{t('pulse.title')}</span>
            </span>

            {/* 紧凑关键数字（小屏仅保留宽度，逐级增强） */}
            <span className="flex min-w-0 flex-1 items-center gap-x-3 overflow-hidden text-xs">
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="hidden text-muted-foreground sm:inline">{t('pulse.breadth')}</span>
                <span className="num font-semibold text-bull">{pulse.up}▲</span>
                <span className="num font-semibold text-bear">{pulse.down}▼</span>
                <span className="num font-semibold text-muted-foreground">{pulse.flat}＝</span>
              </span>
              <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
                <span className="text-muted-foreground">{t('pulse.avg')}</span>
                <span className={cn('num font-semibold', pulse.avgPct >= 0 ? 'text-bull' : 'text-bear')}>
                  <bdi>{formatPct(pulse.avgPct)}</bdi>
                </span>
              </span>
              <span className="hidden shrink-0 items-center gap-1.5 md:flex">
                <span className="text-muted-foreground">{t('pulse.gainer')}</span>
                <span className="num max-w-[9rem] truncate font-semibold text-bull">
                  <bdi>{pulse.best.name} {formatPct(pulse.best.changePct ?? 0)}</bdi>
                </span>
              </span>
              <span className="hidden shrink-0 items-center gap-1.5 md:flex">
                <span className="text-muted-foreground">{t('pulse.loser')}</span>
                <span className="num max-w-[9rem] truncate font-semibold text-bear">
                  <bdi>{pulse.worst.name} {formatPct(pulse.worst.changePct ?? 0)}</bdi>
                </span>
              </span>
              <span className="hidden shrink-0 items-center gap-1.5 lg:flex">
                <span className="text-muted-foreground">{t('pulse.temp')}</span>
                <span className={cn('font-semibold', pulse.temp.cls)}>{pulse.temp.label}</span>
              </span>
            </span>

            <ChevronDown
              aria-hidden
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', matrixOpen && 'rotate-180')}
            />
          </button>
        </PopoverTrigger>

        {/* 完整指标矩阵（口径说明直接可见，无需逐格点开） */}
        <PopoverContent side="bottom" align="start" className="w-[min(92vw,680px)] p-0">
          <div className="border-b border-border/60 px-4 py-2.5">
            <p className="micro-label">
              Market Pulse · <span>{t('pulse.title')}</span>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-px bg-border/50 sm:grid-cols-3">
            {cells.map((c) => (
              <div key={c.en} className="flex min-h-[96px] flex-col justify-between gap-2 bg-[var(--panel)] p-3.5">
                <p className="micro-label w-fit text-start text-xs">
                  {c.en} · <span>{c.label}</span>
                </p>
                <div>
                  <p className={cn('num truncate text-[15px] font-bold leading-none tracking-tight sm:text-base', c.tone)}>
                    {c.value}
                  </p>
                  {c.bar ? (
                    <div className="mt-2">{c.bar}</div>
                  ) : (
                    <div className="mt-2 h-1 w-full rounded-full bg-muted/40" aria-hidden />
                  )}
                  <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{c.hint}</p>
                </div>
              </div>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </section>
  )
}
