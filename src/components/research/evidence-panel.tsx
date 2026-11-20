'use client'

import { safeSourceUrl, isUsableRecord, type ResearchAudit } from '@/lib/research-evidence/engine'
import { Button } from '@/components/ui/button'
import { fmtDateTime } from '@/components/research/bits'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'

/** V3 统一状态 chip：h-6 圆角边框，色调 /40 边框 + /10 底 + 色文字（verified/pending/rejected/muted） */
const CHIP_TONES = {
  verified: 'border-verified/40 bg-verified/10 text-verified',
  pending: 'border-pending/40 bg-pending/10 text-pending',
  rejected: 'border-rejected/40 bg-rejected/10 text-rejected',
  muted: 'border-border bg-muted/40 text-muted-foreground',
} as const

function StatusChip({ tone, children }: { tone: keyof typeof CHIP_TONES; children: React.ReactNode }) {
  return <span className={`inline-flex h-6 items-center rounded-md border px-2 text-xs ${CHIP_TONES[tone]}`}>{children}</span>
}

/** 门禁状态 → 展示键（与 gate-review-banner 同一语义域，engine 中文常量不再直接上屏） */
const GATE_STATUS_KEY: Record<NonNullable<ResearchAudit['decisionGate']>['status'], AllKey> = {
  ready: 'gate.statusReady',
  limited: 'gate.statusLimited',
  review_required: 'gate.statusReview',
}

export function EvidencePanel({ audit, historical = false }: { audit?: ResearchAudit; historical?: boolean }) {
  const { t } = useI18n()
  if (!audit) return historical ? (
    <section className="panel border-pending/30 p-4 text-sm" role="note">
      {t('evp.historicalNote')}
    </section>
  ) : null
  const gate=audit.decisionGate
  const exportAudit=()=>{
    const a=document.createElement('a');a.href=`/api/evidence-export?runId=${encodeURIComponent(audit.runId)}&format=json`;a.download=`${audit.runId}-evidence.json`;document.body.appendChild(a);a.click();a.remove()
  }
  // §6.2：引用核验失败与演示派生字段必须在面板主体可见披露（不得只藏在折叠页脚）
  const rejectedClaims = audit.claims.filter((c) => c.verification === 'rejected').length
  const hasDemoRecord = audit.records.some((r) => r.verification === 'demo')
  return (
    <details className="panel space-y-4 p-4 sm:p-5" aria-label={t('evp.title')}><summary className="cursor-pointer text-sm font-medium">{t('evp.summaryCount', { count: audit.records.length })}</summary>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{t('evp.title')}</h2>
          <p className="mt-1 break-all text-xs text-muted-foreground">{t('evp.runId', { id: audit.runId })}</p>
        </div>
        <Button variant="outline" size="sm" onClick={exportAudit}>{t('evp.export')}</Button>
      </header>
      <div className={`rounded-lg border p-3 text-sm ${gate?.status === 'ready' ? 'border-verified/40 bg-verified/10' : 'border-pending/40 bg-pending/10'}`} role="status">
        <p className={`font-semibold ${gate?.status === 'ready' ? 'text-verified' : 'text-pending'}`}>{gate ? t(GATE_STATUS_KEY[gate.status]) : t('evp.checking')}</p>
        {gate && !gate.canPublishDecision && <p className="mt-1">{t('evp.noRatingNote')}</p>}
        {gate && <ul className="mt-2 list-disc space-y-1 ps-5 text-muted-foreground">{gate.reasons.map(r=><li key={r}>{r}</li>)}</ul>}
        {audit.modelEvaluation==='not_run' && <p className="mt-2">{t('evp.registerOnlyNote')}</p>}
      </div>
      {rejectedClaims > 0 && (
        <p className="text-xs leading-5 text-rejected" role="note">{t('evp.claimsRejectedNote', { count: rejectedClaims })}</p>
      )}
      {hasDemoRecord && (
        <p className="text-xs leading-5 text-pending" role="note">{t('evp.demoNote')}</p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">{t('evp.methodNote')}</p>
      <details>
        <summary className="cursor-pointer text-sm font-medium">{t('evp.sourceCatalog', { count: audit.records.length })}</summary>
        <div className="mt-3 max-h-[30rem] space-y-3 overflow-auto">
          {audit.records.map((r,i)=>{
            const url=safeSourceUrl(r.sourceUrl)
            const usable=isUsableRecord(r,audit.capturedAt)
            const vState=r.verification==='demo' ? {tone:'pending' as const,label:t('evp.demoValue')} : usable ? {tone:'verified' as const,label:t('evp.sourceChecked')} : {tone:'muted' as const,label:t('evp.uncheckedExpired')}
            return <article key={`${r.id}-${i}`} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><strong>{r.label}</strong><StatusChip tone={vState.tone}>{vState.label}</StatusChip></div>
              <p className="mt-1 break-all text-xs text-muted-foreground">{r.id}</p>
              {r.value !== null && <p className="num mt-2">{r.value} {r.unit} {r.currency}</p>}
              <p className="mt-1">{t('evp.periodLabel', { period: r.period })}</p>
              <p className="mt-1 text-muted-foreground">{r.source} · {r.locator}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('evp.pubCapture', { publishedAt: r.publishedAt ? fmtDateTime(r.publishedAt) : t('evp.pubUnverified'), capturedAt: fmtDateTime(r.capturedAt) })}</p>
              <p className="mt-2 break-words text-xs leading-5">{r.excerpt}</p>
              {r.reviewNote && <p className="mt-1 text-xs text-muted-foreground">{r.reviewNote}</p>}
              {url && <a className="mt-2 inline-block text-primary underline underline-offset-4" href={r.page ? `${url}#page=${r.page}` : url} target="_blank" rel="noopener noreferrer">{t('common.openSource')}</a>}
            </article>
          })}
          {!audit.records.length && <p className="text-sm text-muted-foreground">{t('evp.emptyRecords')}</p>}
        </div>
      </details>
      {!!audit.claims.length && <details>
        <summary className="cursor-pointer text-sm font-medium">{t('evp.claimsTitle', { count: audit.claims.length })}</summary>
        <ul className="mt-2 space-y-2 text-xs">{audit.claims.map((c,i)=><li key={i} className="rounded-md border border-border p-2">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">{c.agentKey} · {c.evidenceId ?? t('evp.noEvidenceId')} · <StatusChip tone={c.verification==='matched' ? 'verified' : c.verification==='rejected' ? 'rejected' : 'muted'}>{c.verification==='matched' ? t('evp.matched') : c.verification==='rejected' ? t('evp.claimRejected') : t('evp.unverified')}</StatusChip></p>
          <p className="mt-1">{t('evp.claimLabel', { claim: c.claim })}</p><p className="mt-1 text-muted-foreground">{c.verificationNote}</p>
        </li>)}</ul>
      </details>}
      {!!audit.stageDurationsMs.total && <p className="text-xs text-muted-foreground">{t('evp.durationNote', { seconds: (audit.stageDurationsMs.total/1000).toFixed(2) })}</p>}
    </details>
  )
}
