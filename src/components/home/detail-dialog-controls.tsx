'use client'

// 指数/股票详情弹层共享控件与常量 —— 消除两弹层的复制粘贴（审计 M3）
// ConfigChip / SegBtn / ModeTab：两弹层视觉一致的微型切换控件
// KLINE_DAYS / RANGES：K 线区间配置（两弹层同源，单处定义）

import { cn } from '@/lib/utils'

/** K 线拉取自然日跨度（60/120/250 日三档视图共享同一拉取窗口） */
export const KLINE_DAYS = 250
/** K 线周期档位（自然日） */
export const RANGES = [60, 120, 250] as const
export type Range = (typeof RANGES)[number]

export function ConfigChip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'num rounded-md border px-2 py-1 text-xs font-medium transition-colors duration-150',
        active
          ? 'border-primary/40 bg-primary/15 text-primary'
          : 'border-border/70 bg-muted/40 text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

export function SegBtn({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'px-2.5 py-1 text-xs font-medium transition-colors duration-150',
        active ? 'bg-primary/15 text-primary' : 'bg-muted/40 text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

export function ModeTab({
  active,
  onClick,
  zh,
  en,
}: {
  active: boolean
  onClick: () => void
  zh: string
  en: string
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex items-baseline gap-1.5 px-3 py-1.5 transition-colors duration-150',
        active ? 'bg-primary/15 text-primary' : 'bg-muted/40 text-muted-foreground hover:text-foreground',
      )}
    >
      <span className="text-xs font-semibold">{zh}</span>
      <span className="num text-xs tracking-widest opacity-70">{en}</span>
    </button>
  )
}
