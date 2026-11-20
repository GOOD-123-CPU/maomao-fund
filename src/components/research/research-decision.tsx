'use client'

import { ArrowRight, ChevronDown } from 'lucide-react'
import type { ResearchConclusion } from '@/lib/research/discussion'
import { scoreTone } from '@/components/research/bits'
import { ModelOutputChip } from '@/components/ui/status-badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'

/** Overview and final-decision tab must show the same persisted conclusion. */
export function ResearchDecision({ conclusion, compact = false, onOpen, pendingReview = false }: {
  conclusion: ResearchConclusion
  compact?: boolean
  onOpen?: () => void
  /** 待复核记录（决策门未放行）：评分默认降级为可展开的「模型输出」，不再作首屏主视觉（§6.2） */
  pendingReview?: boolean
}) {
  const { t } = useI18n()
  const score = conclusion.scoreSummary
  const hasScore = !!score && score.basis !== 'baseline' && score.confidence > 0
  const status = conclusion.status === 'unavailable'
    ? t('rdec.stUnavailable')
    : conclusion.status === 'partial' ? t('rdec.stPartial') : t('rdec.stDefault')
  const scoreBlock = hasScore && score ? (
    <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-muted/20 p-4" data-testid="decision-score">
      <strong className={cn('num text-4xl', scoreTone(score.score).text)}>{score.score}<span className="ms-1 text-sm text-muted-foreground">/100</span></strong>
      <div><p className="font-semibold">{score.label}</p><p className="mt-1 text-xs text-muted-foreground">{t('rdec.confidence', { confidence: score.confidence })}</p></div>
    </div>
  ) : (
    <p className="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">{t('rdec.noScoreNote')}</p>
  )
  return (
    <section className={`panel h-full space-y-5 ${compact ? 'p-5' : 'p-6'}`} aria-label={compact ? t('rdec.ariaCompact') : t('rdec.aria')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className={`${compact ? 'text-lg' : 'text-xl'} font-semibold`}>{t('rdec.title')}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{status}</p>
        </div>
        {onOpen && <button type="button" className="flex items-center gap-1 text-sm text-primary" onClick={onOpen}>
          {t('rdec.openFull')} <ArrowRight className="size-3" aria-hidden />
        </button>}
      </div>
      {hasScore && pendingReview ? (
        /* 待复核：评级/评分降级为「模型输出」可展开区（默认收起），附适用范围说明 */
        <Collapsible className="group/coll">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ModelOutputChip label={t('rdec.modelScoreLabel', { score: score.score, confidence: score.confidence })} />
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                aria-label={t('common.expand')}
              >
                <ChevronDown className="size-3.5 transition-transform group-data-[state=open]/coll:rotate-180" aria-hidden />
                {t('common.expand')}
              </button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <div className="mt-2 space-y-2">
              {scoreBlock}
              <p className="text-xs leading-5 text-muted-foreground">{t('common.modelOutputNote')}</p>
            </div>
          </CollapsibleContent>
        </Collapsible>
      ) : (
        scoreBlock
      )}
      <p className="break-words leading-7" data-testid="decision-summary">{conclusion.summary}</p>
      {(!compact || conclusion.risks.length > 0) && (
        <div className="space-y-4">
          {([
            [t('rdec.pointsTitle'), compact ? [] : conclusion.points],
            [t('rdec.risksTitle'), compact ? conclusion.risks.slice(0, 1) : conclusion.risks],
          ] as [string, string[]][]).filter(([, items]) => items.length > 0).map(([title, items]) => (
            <div key={title}><h4 className="mb-2 font-semibold">{title}</h4><ul className="list-disc space-y-2 ps-5 text-sm leading-6 text-muted-foreground">
              {items.map((text, index) => <li className="break-words" key={index}>{text}</li>)}
            </ul></div>
          ))}
        </div>
      )}
      <p className="text-xs leading-5 text-muted-foreground">{t('rdec.scoreNote')}</p>
      {!compact && <details className="border-t border-border pt-4 text-xs leading-6 text-muted-foreground">
        <summary className="cursor-pointer text-sm">{t('rdec.detailsTitle')}</summary>
        <p className="mt-2">{score?.method}</p>
        <ul className="mt-2 list-disc ps-4">{conclusion.missing.map((text, index) => <li key={index}>{text}</li>)}</ul>
        <p className="mt-2 break-all">{t('rdec.sources', { ids: conclusion.sourceIds.join('；') || t('rdec.noSources') })}</p>
        <p>{t('rdec.autoNote')}</p>
      </details>}
    </section>
  )
}
