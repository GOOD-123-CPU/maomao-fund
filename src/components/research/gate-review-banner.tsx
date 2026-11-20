'use client'

// 「待复核」状态条（hold 观望/警示语义）：决策门未放行（投资评级未发布）时的状态横幅
// - 与证据面板 hold 语义一致；升级自旧版灰色 panel（状态可感知：LED + 徽章 + 原因清单 + 行动入口）
// - 文本色走全仓 --hold token（亮/暗两套均按 WCAG AA 调校）；透明度只用于非文本元素
// - 时间线不隐藏：本横幅与 8 阶段 Stepper 同时常驻（Stepper 在上，横幅在下）
// - §6.2 呈现口径：主视觉 = 待复核原因 + 缺口清单 + 处理入口；门禁状态仅作次要元信息，
//   不以评级/结论为视觉中心，也不用完成绿勾暗示结论已验证

import { ScrollText, TriangleAlert } from 'lucide-react'
import type { ResearchAudit } from '@/lib/research-evidence/engine'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'

type DecisionGate = NonNullable<ResearchAudit['decisionGate']>

/** 门禁状态 → 展示键（engine 内 GATE_LABELS 为中文常量，此处走 i18n 同义键，不引后端文案） */
const GATE_STATUS_KEY: Record<DecisionGate['status'], AllKey> = {
  ready: 'gate.statusReady',
  limited: 'gate.statusLimited',
  review_required: 'gate.statusReview',
}

export function GateReviewBanner({
  gate,
  currentStepLabel,
  conclusionStatus,
  skippedDebate,
  onOpenReport,
}: {
  gate: DecisionGate
  currentStepLabel: string | null
  /** researchConclusion.status：complete / partial / blocked */
  conclusionStatus: string | null
  /** 辩论及之后阶段整体未执行（资料不足精简路径） */
  skippedDebate: boolean
  /** 切换到研究报告 Tab */
  onOpenReport: () => void
}) {
  const { t } = useI18n()
  const gateStatusLabel = t(GATE_STATUS_KEY[gate.status])
  const headline = currentStepLabel ?? t('gate.headlineDone', { status: gateStatusLabel })
  const detail = conclusionStatus
    ? (conclusionStatus === 'complete' ? t('gate.detailComplete') : t('gate.detailPartial'))
    : skippedDebate
      ? t('gate.detailSkipped')
      : t('gate.detailDefault')

  return (
    <section
      role="status"
      aria-label={t('gate.aria')}
      className="overflow-hidden rounded-lg border border-pending/40 bg-pending/10"
    >
      {/* 状态头条：LED + 待复核徽章 + 门禁状态（次要元信息，不作主视觉） */}
      <div className="flex items-center gap-2 border-b border-pending/25 bg-pending/5 px-4 py-2">
        <span className="led text-pending" aria-hidden />
        <TriangleAlert className="size-3.5 shrink-0 text-pending" aria-hidden />
        <span className="micro-label text-pending">{t('gate.badge')}</span>
        <span className="num ms-auto text-xs font-semibold uppercase tracking-wider text-pending">
          {gateStatusLabel}
        </span>
      </div>

      <div className="space-y-2.5 px-4 py-3.5 sm:px-5">
        <p className="text-sm font-semibold text-foreground">{headline}</p>
        <p className="text-sm leading-6 text-muted-foreground">{detail}</p>

        {/* 主视觉：缺口与未放行原因（逐条可读，处理入口紧随其后） */}
        {gate.reasons.length > 0 && (
          <div className="space-y-1">
            <p className="micro-label text-pending">{t('gate.gapsTitle')}</p>
            <ul className="space-y-1 ps-4 text-xs leading-5 text-muted-foreground" aria-label={t('gate.reasonsAria')}>
              {gate.reasons.map((r) => (
                <li key={r} className="list-disc marker:text-pending">
                  {r}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 处理入口 */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-0.5">
          <Button
            variant="outline"
            size="sm"
            className="min-h-8 gap-1.5 border-pending/40 px-2.5 text-xs text-pending hover:bg-pending/10 hover:text-pending"
            onClick={onOpenReport}
          >
            <ScrollText className="size-3.5" aria-hidden />
            {t('common.viewReport')}
          </Button>
          <span className="text-xs leading-5 text-muted-foreground">{t('gate.supplementNote')}</span>
        </div>
      </div>
    </section>
  )
}
