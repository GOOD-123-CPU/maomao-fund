'use client'

// 研究执行流程 Stepper（V3）：8 步 hairline 连接线 + 完成打勾 / 当前步 shimmer / 待执行灰态
// 状态语义（V3）：done=Check text-verified · running=text-pending + shimmer · failed=text-rejected · pending=muted
// 当前步携带执行引擎徽章（角色模型 / 数据与规则引擎）与客户端实测耗时 T+mm:ss
// 已完成步骤展示后端实测耗时徽章（stageDurationsMs：01 · 12.4s），无记录不展示（绝不虚构）
// 移动端：浓缩状态行 + 全 8 步横向可滚动轨道
// 完成态口径（STATUS-01 §6.2）：不显示 8/8 满格——改为 executedSkipped 计数
//（已执行 X · 跳过 Y；doneOf() 剔除 skipped，绝不把跳过阶段计为已执行）

import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { PIPELINE_STEPS, type PipelineStatus } from '@/lib/types'
import { STEP_ICONS } from '@/lib/client-utils'
import { ModelChip, fmtDuration, fmtElapsed } from '@/components/research/bits'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'
import { cn } from '@/lib/utils'

/**
 * 统一进度口径（Stepper 与 research-view 迷你进度条共用）：
 * 可执行步骤 = 全部步骤剔除 skipped；完成数 = 终态取全部可执行 / 运行中取已越过的前序步数。
 * 两个口径都不把 skipped 计入分母或分子，避免分母跳动。
 */
export function doneOf(
  steps: readonly { key: string }[],
  skipped: readonly string[],
  currentIdx: number,
  completed: boolean,
): number {
  const executable = steps.filter((s) => !skipped.includes(s.key))
  if (completed) return executable.length
  // queued（currentIdx=-1）归零；越过步数不超过可执行总数
  return Math.max(0, Math.min(currentIdx, executable.length))
}

/** 阶段名 → 状态键（status.* 核心键；阶段中文名不再硬编码，随界面语言切换） */
export const STEP_LABEL_KEY: Record<PipelineStatus, AllKey> = {
  queued: 'status.queued',
  planning: 'status.planning',
  collecting: 'status.collecting',
  analyzing: 'status.analyzing',
  debating: 'status.debating',
  risk_review: 'status.risk_review',
  voting: 'status.voting',
  decision: 'status.decision',
  report: 'status.report',
  completed: 'status.completed',
  failed: 'status.failed',
}

interface StepperProps {
  status: PipelineStatus
  progress: number
  currentStepLabel: string | null
  skippedStages?: string[]
  /** 后端实测各阶段耗时（ms）：planning / collecting / parallelAnalysis / discussion:* / risk / voting / decision / report / total */
  stageDurations?: Record<string, number>
}

/** 每步执行引擎（与 runner 角色分配一致：planner/分析师/报告=角色模型；辩论/风控/CIO=角色模型） */
const STEP_ENGINE: Partial<Record<PipelineStatus, { key: AllKey; tone: 'primary' | 'gold' | 'muted' }>> = {
  planning: { key: 'step.enginePlanning', tone: 'primary' },
  collecting: { key: 'step.engineCollecting', tone: 'muted' },
  analyzing: { key: 'step.engineAnalyzing', tone: 'primary' },
  debating: { key: 'step.engineDebating', tone: 'gold' },
  risk_review: { key: 'step.engineRisk', tone: 'gold' },
  voting: { key: 'step.engineVoting', tone: 'muted' },
  decision: { key: 'step.engineDecision', tone: 'gold' },
  report: { key: 'step.engineReport', tone: 'primary' },
}

function stepNo(i: number): string {
  return String(i + 1).padStart(2, '0')
}

export function Stepper({ status, progress, currentStepLabel, skippedStages=[], stageDurations }: StepperProps) {
  const { t } = useI18n()
  const failed = status === 'failed'
  const completed = status === 'completed'
  const running = !completed && !failed
  const currentIdx = PIPELINE_STEPS.findIndex((s) => s.key === status) // queued → -1
  const pct = Math.min(100, Math.max(0, completed ? 100 : failed ? progress : Math.max(progress, 0)))
  const executableCount = PIPELINE_STEPS.filter((s) => !skippedStages.includes(s.key)).length
  const doneCount = doneOf(PIPELINE_STEPS, skippedStages, currentIdx, completed)
  const engine = running ? STEP_ENGINE[status] ?? null : null

  // 各阶段真实耗时（来自后端 stageDurationsMs；无记录返回 null，绝不虚构）
  // 归属规则：discussion:bull*/bear* → 辩论；discussion:risk → 风险审查；discussion:conclusion → CIO 裁决
  // （讨论式研究路径的各轮次由对应阶段承担，与完整路径的独立键互斥或相加均诚实）
  const stepDuration = (key: PipelineStatus): number | null => {
    const d = stageDurations
    if (!d) return null
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
    const sumOf = (pred: (k: string) => boolean): number | null => {
      const vals = Object.entries(d).filter(([k]) => pred(k)).map(([, v]) => num(v))
      const total = vals.reduce((a, b) => a + b, 0)
      return total > 0 ? total : null
    }
    switch (key) {
      case 'planning': return num(d.planning) || null
      case 'collecting': return num(d.collecting) || null
      case 'analyzing': return num(d.parallelAnalysis) || null
      case 'debating':
        return num(d.debating) || sumOf((k) => k.startsWith('discussion:bull') || k.startsWith('discussion:bear'))
      case 'risk_review':
        return num(d.risk) + num(d['discussion:risk']) > 0 ? num(d.risk) + num(d['discussion:risk']) : null
      case 'decision': return num(d.decision) + num(d['discussion:conclusion']) > 0 ? num(d.decision) + num(d['discussion:conclusion']) : null
      case 'voting': return num(d.voting) || null
      case 'report': return num(d.report) || null
      default: return null
    }
  }
  const badgeOf = (key: PipelineStatus, done: boolean, skipped: boolean): string | null =>
    !skipped && done ? fmtDuration(stepDuration(key)) : null
  const totalBadge = fmtDuration(stageDurations?.total)

  // 当前步真实耗时：状态/标签变化即重置起点（ref 记录，避免 effect 体内同步 setState）
  const stepStartRef = useRef<number>(Date.now())
  const prevKeyRef = useRef<string | null>(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    const key = `${status}|${currentStepLabel ?? ''}`
    if (prevKeyRef.current !== key) {
      prevKeyRef.current = key
      stepStartRef.current = Date.now()
    }
  }, [status, currentStepLabel])

  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setTick((n) => (n + 1) % 100000), 1000)
    return () => clearInterval(t)
  }, [running])

  const elapsed = running ? fmtElapsed(Date.now() - stepStartRef.current) : null

  return (
    <section className="panel px-4 py-4 sm:px-5" aria-label={t('step.aria')}>
      {/* 桌面：8 步横向 */}
      <div className="hidden items-center gap-0 md:flex">
        <div className="flex min-w-0 flex-1 items-center" role="list" aria-label={t('step.listAria')}>
          {PIPELINE_STEPS.map((step, i) => {
            const Icon = STEP_ICONS[step.key]
            const skipped=skippedStages.includes(step.key)
            const done = !skipped && (completed || (i < currentIdx && !failed))
            const isCurrent = running && i === currentIdx
            const isFailedStep = failed && i === currentIdx
            const badge = badgeOf(step.key, done, skipped)
            const label = t(STEP_LABEL_KEY[step.key])
            return (
              <div key={step.key} role="listitem" className="flex min-w-0 flex-1 items-center last:flex-none">
                <div className="flex w-[4.75rem] flex-col items-center gap-1 text-center">
                  <span
                    className={cn(
                      'relative flex size-9 items-center justify-center rounded-full border transition-colors',
                      done && 'border-verified/50 bg-verified/10 text-verified',
                      isCurrent && 'shimmer border-pending/60 bg-pending/10 text-pending',
                      isFailedStep && 'border-rejected/50 bg-rejected/10 text-rejected',
                      !done && !isCurrent && !isFailedStep && 'border-border/80 bg-muted/40 text-muted-foreground/70',
                    )}
                    aria-current={isCurrent ? 'step' : undefined}
                  >
                    {done ? (
                      <Check className="size-4" aria-hidden />
                    ) : (
                      <>
                        {Icon ? <Icon className="size-4" aria-hidden /> : null}
                        {isCurrent && <span className="led absolute -right-0.5 -top-0.5 text-pending" aria-hidden />}
                      </>
                    )}
                  </span>
                  <span
                    className={cn(
                      'text-xs font-medium leading-tight',
                      done && 'text-verified',
                      isCurrent && 'text-foreground',
                      isFailedStep && 'text-rejected',
                      !done && !isCurrent && !isFailedStep && 'text-muted-foreground/80',
                    )}
                  >
                    {label}
                  </span>
                  <span
                    className={cn(
                      'num text-xs tracking-widest',
                      done || isCurrent ? 'text-muted-foreground' : 'text-muted-foreground/50',
                    )}
                    title={badge ? t('step.badgeTitle', { label, time: badge }) : undefined}
                  >
                    {skipped ? t('step.notRun') : badge ? `${stepNo(i)} · ${badge}` : stepNo(i)}
                  </span>
                </div>
                {i < PIPELINE_STEPS.length - 1 && (
                  <div className="h-px min-w-2 flex-1 self-start [margin-top:1.125rem]" aria-hidden>
                    <div
                      className={cn(
                        'h-px transition-all duration-700',
                        done ? 'w-full bg-verified/60' : failed && i === currentIdx - 1 ? 'w-full bg-rejected/60' : 'w-0',
                      )}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* 右：总进度（完成态：executedSkipped 计数替代满格分母，§6.2） */}
        <div className="ms-4 flex w-28 shrink-0 flex-col gap-1.5 border-s border-border/60 ps-4">
          <div className="flex items-baseline justify-between gap-1">
            <span className="micro-label">Progress</span>
            <span
              className={cn(
                'num text-lg font-bold leading-none',
                failed ? 'text-rejected' : completed ? 'text-verified' : 'text-foreground',
              )}
            >
              {Math.round(pct)}%
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn('h-full rounded-full transition-all duration-700', failed ? 'bg-rejected' : 'bg-primary')}
              style={{ width: `${pct}%` }}
            />
          </div>
          {completed ? (
            <span className="num text-xs leading-4 text-muted-foreground/70">
              {t('status.executedSkipped', { executed: doneCount, skipped: skippedStages.length })}
            </span>
          ) : (
            <span className="num text-xs text-muted-foreground/70">
              {t('step.stepsCount', { done: doneCount, total: executableCount })}
            </span>
          )}
          {totalBadge && (
            <span className="num text-xs text-muted-foreground/70" title={t('step.totalTitle')}>
              Σ {totalBadge}
            </span>
          )}
        </div>
      </div>

      {/* 移动端：浓缩状态行 + 可横滚步骤轨 */}
      <div className="md:hidden">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full border',
                failed ? 'border-rejected/50 bg-rejected/10 text-rejected' : 'border-primary/50 bg-primary/10 text-primary',
              )}
            >
              {failed ? (
                <span className="num text-xs font-bold">!</span>
              ) : completed ? (
                <Check className="size-3.5" aria-hidden />
              ) : (
                <span className="led text-pending" aria-hidden />
              )}
            </span>
            <span className="truncate text-sm font-medium">
              {currentStepLabel ??
                (completed
                  ? t('status.completed')
                  : failed
                    ? t('status.failed')
                    : (PIPELINE_STEPS[Math.max(0, currentIdx)] ? t(STEP_LABEL_KEY[PIPELINE_STEPS[Math.max(0, currentIdx)].key]) : t('step.preparing')))}
            </span>
          </div>
          <div className="flex shrink-0 items-baseline gap-1">
            {completed && totalBadge && <span className="num me-1 text-xs text-muted-foreground/70">Σ{totalBadge}</span>}
            {elapsed && <span className="num me-1 text-xs text-muted-foreground/70">T+{elapsed}</span>}
            <span className="num text-lg font-bold leading-none">{Math.round(pct)}%</span>
            {completed ? (
              <span className="num text-xs text-muted-foreground">
                {t('status.executedSkipped', { executed: doneCount, skipped: skippedStages.length })}
              </span>
            ) : (
              <span className="num text-xs text-muted-foreground">
                {t('step.stepsCount', { done: doneCount, total: executableCount })}
              </span>
            )}
          </div>
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn('h-full rounded-full transition-all duration-700', failed ? 'bg-rejected' : 'bg-primary')}
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* 横向可滚动全 8 步 */}
        <div className="nice-scroll -mx-4 mt-3 overflow-x-auto px-4 pb-1">
          <div className="flex min-w-max items-stretch" role="list" aria-label={t('step.listAria')}>
            {PIPELINE_STEPS.map((step, i) => {
              const Icon = STEP_ICONS[step.key]
              const skipped=skippedStages.includes(step.key)
              const done = !skipped && (completed || (i < currentIdx && !failed))
              const isCurrent = running && i === currentIdx
              const isFailedStep = failed && i === currentIdx
              const badge = badgeOf(step.key, done, skipped)
              const label = t(STEP_LABEL_KEY[step.key])
              return (
                <div key={step.key} role="listitem" className="flex items-center">
                  <div className="flex w-14 flex-col items-center gap-1 text-center">
                    <span
                      className={cn(
                        'relative flex size-7 items-center justify-center rounded-full border',
                        done && 'border-verified/50 bg-verified/10 text-verified',
                        isCurrent && 'shimmer border-pending/60 bg-pending/10 text-pending',
                        isFailedStep && 'border-rejected/50 bg-rejected/10 text-rejected',
                        !done && !isCurrent && !isFailedStep && 'border-border/80 bg-muted/40 text-muted-foreground/70',
                      )}
                      aria-current={isCurrent ? 'step' : undefined}
                    >
                      {done ? <Check className="size-3" aria-hidden /> : Icon ? <Icon className="size-3" aria-hidden /> : null}
                    </span>
                    <span
                      className={cn(
                        'w-14 truncate text-xs leading-tight',
                        done && 'text-verified',
                        isCurrent && 'font-semibold text-foreground',
                        isFailedStep && 'text-rejected',
                        !done && !isCurrent && !isFailedStep && 'text-muted-foreground/80',
                      )}
                    >
                      {label}
                    </span>
                    {badge && <span className="num text-xs leading-none text-muted-foreground/70">{badge}</span>}
                  </div>
                  {i < PIPELINE_STEPS.length - 1 && (
                    <span
                      className={cn('mb-4 h-px w-5 shrink-0', done ? 'bg-verified/50' : 'bg-border/60')}
                      aria-hidden
                    />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* 当前步骤：日志行 + 引擎徽章 + 真实耗时 */}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2.5">
        {running && <span className="led text-pending" aria-hidden />}
        <p className="num min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {currentStepLabel
            ? t('step.logCurrent', { label: currentStepLabel })
            : completed
              ? t('step.logDone')
              : failed
                ? t('step.logFailed')
                : t('step.logQueued')}
        </p>
        {engine && <ModelChip model={t(engine.key)} tone={engine.tone} />}
        {elapsed && (
          <span className="num text-xs font-semibold text-muted-foreground/90" aria-label={t('step.currentElapsedAria', { time: elapsed })}>
            T+{elapsed}
          </span>
        )}
      </div>
    </section>
  )
}
