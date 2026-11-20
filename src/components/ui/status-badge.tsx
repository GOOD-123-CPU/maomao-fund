'use client'

// ============================================================
// StatusBadge · 统一语义状态徽章（规格 §6 状态体系 / §9.3 组件统一）
// - 三条展示轴：任务执行轴（task）/ 证据复核轴（review）/ 发布状态轴（publish）
//   模型观点轴（方向+置信度）由专用展示承担，不走本徽章
// - 文字 + 语义色 LED 双通道（不只靠颜色）；文案走 i18n（缺失回退完整句）
// - 流程完成 ≠ 证据通过：completed（任务轴）与 review 轴永远分开渲染
// ============================================================

import type { PipelineStatus } from '@/lib/types'
import { useI18n } from '@/lib/i18n/provider'
import type { CoreKey } from '@/lib/i18n/zh'
import { cn } from '@/lib/utils'

/** 任务执行轴 → i18n 键 + 语义色 */
const TASK_STATUS: Record<PipelineStatus, { key: CoreKey; tone: string }> = {
  queued: { key: 'status.queued', tone: 'text-muted-foreground' },
  planning: { key: 'status.planning', tone: 'text-pending' },
  collecting: { key: 'status.collecting', tone: 'text-pending' },
  analyzing: { key: 'status.analyzing', tone: 'text-pending' },
  debating: { key: 'status.debating', tone: 'text-pending' },
  risk_review: { key: 'status.risk_review', tone: 'text-pending' },
  voting: { key: 'status.voting', tone: 'text-pending' },
  decision: { key: 'status.decision', tone: 'text-pending' },
  report: { key: 'status.report', tone: 'text-pending' },
  completed: { key: 'status.completed', tone: 'text-verified' },
  failed: { key: 'status.failed', tone: 'text-rejected' },
}

/** 证据复核轴 */
export type ReviewState = 'unchecked' | 'pending' | 'partial' | 'passed' | 'na'

const REVIEW_STATE: Record<ReviewState, { key: CoreKey; tone: string }> = {
  unchecked: { key: 'review.unchecked', tone: 'text-muted-foreground' },
  pending: { key: 'review.pending', tone: 'text-pending' },
  partial: { key: 'review.partial', tone: 'text-pending' },
  passed: { key: 'review.passed', tone: 'text-verified' },
  na: { key: 'review.na', tone: 'text-muted-foreground' },
}

/** 发布状态轴（无「已批准」等虚构状态，§6.1） */
export type PublishState = 'PUBLISHED' | 'REVIEW_REQUIRED'

const PUBLISH_STATE: Record<PublishState, { key: CoreKey; tone: string }> = {
  PUBLISHED: { key: 'status.published', tone: 'text-verified' },
  REVIEW_REQUIRED: { key: 'status.reviewRequired', tone: 'text-pending' },
}

function Led({ tone }: { tone: string }) {
  return <span aria-hidden className={cn('led shrink-0', tone)} />
}

export function TaskStatusBadge({ status, className, withLed = true }: { status: PipelineStatus; className?: string; withLed?: boolean }) {
  const { t } = useI18n()
  const meta = TASK_STATUS[status] ?? { key: 'state.unavailable' as CoreKey, tone: 'text-muted-foreground' }
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', meta.tone, className)}>
      {withLed && <Led tone={meta.tone} />}
      {t(meta.key)}
    </span>
  )
}

export function ReviewStatusBadge({ state, className, withLed = true }: { state: ReviewState; className?: string; withLed?: boolean }) {
  const { t } = useI18n()
  const meta = REVIEW_STATE[state] ?? REVIEW_STATE.unchecked
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', meta.tone, className)}>
      {withLed && <Led tone={meta.tone} />}
      {t(meta.key)}
    </span>
  )
}

export function PublishStatusBadge({ state, className }: { state: PublishState; className?: string }) {
  const { t } = useI18n()
  const meta = PUBLISH_STATE[state]
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', meta.tone, className)}>
      <Led tone={meta.tone} />
      {t(meta.key)}
    </span>
  )
}

/** 模型观点标签（模型自评置信度等，始终带适用标签，不默认解释为上涨概率） */
export function ModelOutputChip({ label, className }: { label: string; className?: string }) {
  const { t } = useI18n()
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border border-border bg-muted/40 px-1.5 py-0.5 text-xs font-medium text-muted-foreground',
        className,
      )}
      title={t('common.modelOutputNote')}
    >
      {t('common.modelOutput')}
      <span aria-hidden className="text-subtle">·</span>
      {label}
    </span>
  )
}
