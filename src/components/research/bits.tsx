'use client'

// 研究视图共享终端微组件：SVG 径向仪表 / 分数语义色 / 证据链标签
// Task 10-b 新增：模型徽章 / 几何角色徽章 / 终端等待态 / Data unavailable / 大弧评分仪表 / 时间格式化
// 仅被 research/* 客户端组件导入

import { useEffect, useState } from 'react'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'

/** 0-100 分数 → stroke/text 语义色（与 scoreBarClass 对齐） */
export function scoreTone(v: number): { stroke: string; text: string; bar: string } {
  if (v >= 70) return { stroke: 'stroke-success', text: 'text-success', bar: 'bg-success' }
  if (v >= 50) return { stroke: 'stroke-hold', text: 'text-hold', bar: 'bg-hold' }
  if (v >= 30) return { stroke: 'stroke-risk', text: 'text-risk', bar: 'bg-risk' }
  return { stroke: 'stroke-danger', text: 'text-danger', bar: 'bg-danger' }
}

interface RadialGaugeProps {
  value: number
  size?: number
  stroke?: number
  label?: string
  className?: string
  valueClassName?: string
}

/**
 * 终端径向仪表：刻度圈 + 进度弧 + 中心大数字
 * 颜色由 scoreTone 决定（value ∈ 0-100）
 */
export function RadialGauge({
  value,
  size = 120,
  stroke = 9,
  label = '/ 100',
  className,
  valueClassName,
}: RadialGaugeProps) {
  const { t } = useI18n()
  const clamped = Math.min(100, Math.max(0, value))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const offset = c * (1 - clamped / 100)
  const tone = scoreTone(clamped)

  return (
    <div
      className={cn('relative shrink-0 select-none', tone.text, className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={t('bits.scoreAria', { score: Math.round(clamped) })}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} className="stroke-muted" fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r - stroke / 2 - 1.5}
          strokeWidth={1}
          className="gauge-ticks stroke-foreground"
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          fill="none"
          className={cn('transition-[stroke-dashoffset] duration-700', tone.stroke)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn('num font-extrabold leading-none', valueClassName ?? 'text-2xl')}>
          {Math.round(clamped)}
        </span>
        <span className="micro-label mt-1">{label}</span>
      </div>
    </div>
  )
}

/** 证据链标签：Claim → Evidence → Source → Confidence */
export function EvidenceTrailChips({ className }: { className?: string }) {
  const { t } = useI18n()
  const chips = ['Claim', 'Evidence', 'Source', 'Confidence']
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)} aria-label={t('bits.trailAria')}>
      {chips.map((c, i) => (
        <span key={c} className="flex items-center gap-1.5">
          {i > 0 && <span className="num text-xs text-muted-foreground/60">→</span>}
          <span className="micro-label rounded border border-border/80 bg-muted/50 px-1.5 py-0.5">{c}</span>
        </span>
      ))}
    </div>
  )
}

/** 置信度小点（High/Medium/Low） */
export function confidenceDot(level?: string | null): string {
  switch (level) {
    case 'High':
      return 'bg-success'
    case 'Medium':
      return 'bg-hold'
    case 'Low':
      return 'bg-muted-foreground/50'
    default:
      return 'bg-muted-foreground/50'
  }
}

/** 数字安全格式化 */
export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return v.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

// ============================================================
// Task 10-b 新增
// ============================================================

/** 模型/引擎徽章：角色模型（分析与报告）/ 角色模型（博弈·风控·裁决）/ 中性引擎标签 */
export function ModelChip({
  model,
  tone = 'primary',
  className,
}: {
  model: string
  tone?: 'primary' | 'gold' | 'muted'
  className?: string
}) {
  return (
    <span
      className={cn(
        'num inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wider',
        tone === 'gold' && 'border-pending/40 bg-pending/10 text-pending',
        tone === 'primary' && 'border-primary/30 bg-primary/5 text-primary',
        tone === 'muted' && 'border-border/70 bg-muted/60 text-muted-foreground',
        className,
      )}
    >
      {model}
    </span>
  )
}

/**
 * 几何单色徽章（辩论角色头像，禁 emoji）：
 * bull=上三角 / bear=下三角 / conflict=菱形+中线 / risk=六边形警示 / neutral=菱形
 */
export function GeoBadge({
  kind,
  className,
}: {
  kind: 'bull' | 'bear' | 'conflict' | 'risk' | 'neutral'
  className?: string
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 select-none items-center justify-center rounded-md border',
        kind === 'bull' && 'border-bull/35 bg-bull/10 text-bull',
        kind === 'bear' && 'border-bear/35 bg-bear/10 text-bear',
        kind === 'conflict' && 'border-pending/40 bg-pending/10 text-pending',
        kind === 'risk' && 'border-risk/35 bg-risk/10 text-risk',
        kind === 'neutral' && 'border-border bg-muted/60 text-muted-foreground',
        className,
      )}
      aria-hidden
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      >
        {kind === 'bull' && <path d="M12 4.5 L20 18 H4 Z" />}
        {kind === 'bear' && <path d="M12 19.5 L4 6 H20 Z" />}
        {kind === 'conflict' && (
          <>
            <path d="M12 3.5 L20.5 12 L12 20.5 L3.5 12 Z" />
            <path d="M12 8.5 V15.5" strokeLinecap="round" />
          </>
        )}
        {kind === 'risk' && (
          <>
            <path d="M12 3 L19.8 7.5 V16.5 L12 21 L4.2 16.5 V7.5 Z" />
            <path d="M12 8 V12.6" strokeLinecap="round" />
            <path d="M12 15.6 V15.9" strokeLinecap="round" />
          </>
        )}
        {kind === 'neutral' && <path d="M12 3.5 L20.5 12 L12 20.5 L3.5 12 Z" />}
      </svg>
    </span>
  )
}

/**
 * 终端式等待态（替代普通骨架屏）：
 * micro-label + LED + typing-dot + shimmer 扫描发丝线
 */
export function TerminalWait({
  label,
  model,
  tone = 'primary',
  className,
}: {
  label: string
  model?: string
  tone?: 'primary' | 'gold'
  className?: string
}) {
  const { t } = useI18n()
  return (
    <div className={cn('flex flex-col gap-2.5', className)} role="status" aria-label={t('bits.waitAria', { label })}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="led text-pending" aria-hidden />
        <span className="micro-label">{label}</span>
        {model && <ModelChip model={model} tone={tone === 'gold' ? 'gold' : 'primary'} />}
        <span className="ml-auto flex shrink-0 gap-1 text-pending" aria-hidden>
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
        </span>
      </div>
      <div className="shimmer relative h-px w-full bg-border/70" aria-hidden />
    </div>
  )
}

/** Data unavailable 统一空态：虚线框 + 灰字 + 原因说明 */
export function DataUnavailable({
  what,
  reason,
  className,
}: {
  what: string
  reason?: string
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-dashed border-border/80 bg-muted/20 px-3 py-2.5',
        className,
      )}
    >
      <span className="micro-label text-muted-foreground/80">{what}</span>
      <span className="num rounded border border-border/70 px-1 py-px text-xs tracking-[0.14em] text-muted-foreground/60">
        DATA UNAVAILABLE
      </span>
      {reason && (
        <span className="min-w-0 flex-1 basis-full text-xs leading-5 text-muted-foreground/70 sm:basis-auto">
          {reason}
        </span>
      )}
    </div>
  )
}

/**
 * 超大弧形评分仪表（最终决策仪式感）：
 * 270° 弧 + SVG 刻度环 + 0/50/100 标注 + 分数 count-up 到位动画（easeOutCubic）
 */
export function ScoreDial({
  value,
  size = 220,
  stroke = 12,
  className,
}: {
  value: number
  size?: number
  stroke?: number
  className?: string
}) {
  const { t } = useI18n()
  const clamped = Math.min(100, Math.max(0, value))
  const [display, setDisplay] = useState(0)

  // 分数到位动画：rAF 回调中 setState（尊重 prefers-reduced-motion → 时长 0）
  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const D = reduced ? 0 : 950
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const p = D === 0 ? 1 : Math.min(1, (t - t0) / D)
      setDisplay(clamped * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [clamped])

  const tone = scoreTone(clamped)
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const ARC = 0.75 // 270°
  const settled = display >= clamped - 0.05

  // 0 / 50 / 100 标注锚点（SVG y 向下：135°=左下起点，270°=正中，45°=右下终点）
  const labels: [number, string][] = [
    [135, '0'],
    [270, '50'],
    [45, '100'],
  ]
  const labelR = r + stroke / 2 + 12

  return (
    <div
      className={cn('relative shrink-0 select-none', tone.text, className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={t('bits.aiScoreAria', { score: Math.round(clamped) })}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(135deg)' }}>
        {/* 270° 轨道 */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * ARC} ${c}`}
          className="stroke-muted"
        />
        {/* 内侧刻度环 */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r - stroke / 2 - 4}
          fill="none"
          strokeWidth={1}
          className="gauge-ticks stroke-foreground"
        />
        {/* 进度弧 */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * ARC * (display / 100)} ${c}`}
          className={tone.stroke}
        />
      </svg>

      {/* 量程标注 */}
      {labels.map(([deg, text]) => {
        const a = (deg * Math.PI) / 180
        return (
          <span
            key={text}
            className="num absolute text-xs text-muted-foreground/60"
            style={{
              left: size / 2 + labelR * Math.cos(a),
              top: size / 2 + labelR * Math.sin(a),
              transform: 'translate(-50%, -50%)',
            }}
            aria-hidden
          >
            {text}
          </span>
        )
      })}

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="micro-label">AI SCORE</span>
        <span
          className={cn(
            'num text-6xl font-bold leading-none tracking-tight',
            settled && 'score-lock',
          )}
        >
          {Math.round(display)}
        </span>
        <span className="num mt-1.5 text-xs text-muted-foreground/70">/ 100</span>
      </div>
    </div>
  )
}

/** 秒表格式化：mm:ss（当前步真实耗时） */
export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/**
 * 阶段耗时徽章格式化：9.3s / 42s / 1m05s
 * 仅格式化后端真实记录的耗时（stageDurationsMs），无数据返回 null（绝不虚构）
 */
export function fmtDuration(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return null
  if (ms < 60_000) {
    const s = ms / 1000
    return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`
  }
  const m = Math.floor(ms / 60_000)
  const s = Math.round((ms % 60_000) / 1000)
  return s > 0 ? `${m}m${String(s).padStart(2, '0')}s` : `${m}m`
}

/**
 * 时间戳 → YYYY-MM-DD HH:mm，统一以「北京时间 UTC+8」呈现（P0-04 时间口径统一）。
 * - 无时区后缀的墙钟字符串（腾讯/新浪行情时间，如 2026-11-12 16:14:58）：
 *   数据契约语义即北京时间，直接原样呈现，不做二次换算（此前按浏览器本地时区解析，
 *   在非 +08:00 环境会产生 ±8h 漂移，制造「行情晚于研究时点」的伪未来观感）。
 * - ISO / Date（服务端 UTC 时间）：转换为北京墙钟显示。
 * 空值/无法解析返回 '—'（解析失败的原样字符串返回，绝不虚构）
 */
export function fmtDateTime(input: string | Date | null | undefined): string {
  if (input == null || input === '') return '—'
  const p = (n: number): string => String(n).padStart(2, '0')
  if (typeof input === 'string' && !input.includes('T') && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(input)) {
    // 墙钟字符串：YYYY-MM-DD HH:mm(:ss)（可能是日K的 date-only）
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(input.trim())
    if (m) return `${m[1]}-${m[2]}-${m[3]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`
  }
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return typeof input === 'string' ? input : '—'
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d)
    const get = (t: string) => parts.find((x) => x.type === t)?.value ?? ''
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
  } catch {
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }
}

// ============================================================
// 语义数值组件：分数读数 / 置信度条（统一阈值口径）
// ============================================================

const SCORE_VALUE_SIZE = { sm: 'text-xl', md: 'text-3xl', lg: 'text-4xl' } as const

/** 分数读数：.num 字体 + scoreTone 语义色（70/50/30 阈值），同一分数在任何卡片里颜色一致 */
export function ScoreValue({
  value,
  className,
  size = 'md',
}: {
  value: number | null | undefined
  className?: string
  size?: keyof typeof SCORE_VALUE_SIZE
}) {
  if (value == null || !Number.isFinite(value)) {
    return <span className={cn('num leading-none text-muted-foreground/50', SCORE_VALUE_SIZE[size], className)}>—</span>
  }
  const clamped = Math.min(100, Math.max(0, value))
  return (
    <span className={cn('num font-extrabold leading-none', SCORE_VALUE_SIZE[size], scoreTone(clamped).text, className)}>
      {Math.round(clamped)}
    </span>
  )
}

/**
 * 置信度条（统一 70/45 阈值 → bull/hold/bear）：轨道 bg-border，高 h-1.5 圆角
 * 全仓置信度条唯一口径，替换各卡片内联实现
 */
export function ConfidenceBar({ value, className }: { value: number | null | undefined; className?: string }) {
  const { t } = useI18n()
  const v = value != null && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  const fill = v >= 70 ? 'bg-success' : v >= 45 ? 'bg-hold' : 'bg-danger'
  return (
    <div
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-border', className)}
      role="img"
      aria-label={t('bits.confidenceAria', { value: Math.round(v) })}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-500', fill)} style={{ width: `${v}%` }} />
    </div>
  )
}
