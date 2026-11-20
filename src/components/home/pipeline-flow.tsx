'use client'

// 核心流程（HOME-01 折叠区内容）：8 阶段投委会流水线（桌面横排链路 / 平板 2×4 / 移动纵排）
// V3 平静化：移除扫过高亮与流动光点动效，保留 HoverCard 阶段说明（可解释性）
// 参与角色表述（§6.3 代码事实对齐）：
// - 分析角色 9 = 研究规划师 1 + 分析师 5（基本面/行业/宏观/量化/舆情）+ 辩论角色 3（多/空/冲突仲裁）
// - 投票席位 6 = 5 个分析评分席位 + 风控席位（见 lib/pipeline/scoring.ts VOTE_WEIGHTS，弃权/缺席均入表决账本）

import { Fragment } from 'react'
import { Users } from 'lucide-react'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { PIPELINE_STEPS } from '@/lib/types'
import { STEP_ICONS } from '@/lib/client-utils'
import { useI18n } from '@/lib/i18n/provider'
import type { HomeKey } from '@/lib/i18n/domains/home'
import { cn } from '@/lib/utils'

const EN_LABELS: Record<string, string> = {
  planning: 'Planning',
  collecting: 'Collecting',
  analyzing: 'Analyzing',
  debating: 'Debate',
  risk_review: 'Risk Review',
  voting: 'Voting',
  decision: 'CIO Decision',
  report: 'Report',
}

/** 各阶段的参与角色（可解释性：谁在做这件事；i18n 键，数字与 lib/pipeline 代码事实一致） */
const STEP_AGENT_KEYS: Record<string, HomeKey> = {
  planning: 'flow.agents.planning',
  collecting: 'flow.agents.collecting',
  analyzing: 'flow.agents.analyzing',
  debating: 'flow.agents.debating',
  risk_review: 'flow.agents.risk_review',
  voting: 'flow.agents.voting',
  decision: 'flow.agents.decision',
  report: 'flow.agents.report',
}

function StepBody({
  step,
  index,
  compact,
}: {
  step: (typeof PIPELINE_STEPS)[number]
  index: number
  compact?: boolean
}) {
  const Icon = STEP_ICONS[step.key]
  return (
    <div
      className="panel-flat group relative flex min-w-0 flex-1 flex-col gap-2.5 p-3.5 transition-colors duration-150 hover:border-primary/40 hover:bg-muted/30"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="num text-xs text-muted-foreground/70">{String(index + 1).padStart(2, '0')}</span>
        <span className="flex size-8 items-center justify-center rounded-md border border-border/70 bg-background/60 text-primary transition-colors duration-150 group-hover:border-primary/40">
          {Icon ? <Icon className="size-4" aria-hidden /> : null}
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold leading-tight">{step.label}</p>
        <p className="micro-label mt-1 truncate text-xs">{EN_LABELS[step.key] ?? step.key}</p>
      </div>
      {!compact && <p className="line-clamp-2 text-xs leading-5 text-muted-foreground">{step.desc}</p>}
    </div>
  )
}

/** 带阶段说明 HoverCard 的流程节点（可解释性）；className 用于在横滑容器中固定每卡最小宽度 */
function StepNode({ step, index, compact, className }: { step: (typeof PIPELINE_STEPS)[number]; index: number; compact?: boolean; className?: string }) {
  const { t } = useI18n()
  const agents = t(STEP_AGENT_KEYS[step.key] ?? 'flow.agentsFallback')
  return (
    <HoverCard openDelay={120} closeDelay={60}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          className={cn(
            'min-w-0 flex-1 cursor-pointer text-start outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-lg',
            className,
          )}
          aria-label={t('flow.stepAria', {
            index: index + 1,
            label: step.label,
            desc: step.desc,
            agents,
          })}
        >
          <StepBody step={step} index={index} compact={compact} />
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="center" className="w-72 p-0">
        <div className="flex items-center gap-2 border-b border-border/70 px-3.5 py-2.5">
          <span className="num text-xs font-bold text-primary">{String(index + 1).padStart(2, '0')}</span>
          <span className="text-sm font-semibold">{step.label}</span>
          <span className="micro-label ms-auto text-xs">{EN_LABELS[step.key] ?? step.key}</span>
        </div>
        <div className="space-y-2.5 px-3.5 py-3">
          <p className="text-xs leading-5 text-foreground/85">{step.desc}</p>
          <p className="flex items-start gap-1.5 text-xs leading-5 text-muted-foreground">
            <Users className="mt-0.5 size-3.5 shrink-0 text-primary/80" aria-hidden />
            <span>
              <span className="font-medium text-foreground/75">{t('flow.participants')}</span>
              {agents}
            </span>
          </p>
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}

/** 桌面 connector：发丝结构线（静态，无装饰动效） */
function FlowConnector() {
  return (
    <span className="flex items-center px-1" aria-hidden>
      <span className="h-px w-5 bg-border" />
    </span>
  )
}

export function PipelineFlow() {
  const { t } = useI18n()
  return (
    <section id="pipeline" className="scroll-mt-[72px]">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold tracking-tight">{t('flow.title')}</h2>
            <p className="micro-label">Investment Pipeline</p>
          </div>
        </div>
        <p className="hidden max-w-xs text-end text-xs leading-5 text-muted-foreground sm:block">
          {t('flow.subtitle')}
        </p>
      </div>

      {/* 桌面：横排链路 */}
      <div className="hidden lg:flex lg:items-stretch">
        {PIPELINE_STEPS.map((step, i) => (
          <Fragment key={step.key}>
            {i > 0 && <FlowConnector />}
            <StepNode step={step} index={i} compact />
          </Fragment>
        ))}
      </div>

      {/*
       * <md：单行横滑（原先 8 卡纵排在移动端占屏过高）；md+ 恢复 4 列网格不变；lg 由上方横排链路接管。
       */}
      <div className="nice-scroll flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-4 md:overflow-visible md:pb-0 lg:hidden">
        {PIPELINE_STEPS.map((step, i) => (
          <StepNode key={step.key} step={step} index={i} className="min-w-[10rem] shrink-0 snap-start" />
        ))}
      </div>
    </section>
  )
}
