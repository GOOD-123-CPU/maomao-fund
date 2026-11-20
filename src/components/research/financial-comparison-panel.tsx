'use client'

// D02 同行财务对比：默认折叠为一行式摘要卡（panel-flat），展开后才是完整大表 + observations + contexts
// Task 4-b：整屏区块降级为可折叠摘要卡，避免把研究页 Tabs 推出首屏
// props 签名保持 { comparison } 不变 —— research-view.tsx / evidence-workbench.tsx 两处调用方零改动继承
// STATUS-01：表头公司名改为取自对比数据本身（不再硬编码标的名称）；文案全部 i18n

import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { FinancialComparison } from '@/lib/research-evidence/engine'
import { useI18n } from '@/lib/i18n/provider'

export function FinancialComparisonPanel({ comparison }: {comparison: FinancialComparison}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const status=comparison.status==='comparable'?t('fcp.stComparable'):comparison.status==='review_required'?t('fcp.stReview'):t('fcp.stInsufficient')
  // 参与方公司名：取自对比数据本身（不硬编码股票名）
  const participants=comparison.rows[0]?.values.map(v=>v.stockName) ?? []
  // 收起态摘要：核心结论（observations[0]）截断到一行；无结论时回退到口径状态
  const summary=comparison.observations[0] ?? status
  const namesWith=participants.join('与')||t('fcp.colCompany')
  const namesDash=participants.join('—')

  // 收起态：一行式摘要卡，整卡可点击展开
  if (!open) return (
    <button
      type="button"
      onClick={()=>setOpen(true)}
      aria-expanded={false}
      aria-label={t('fcp.expandAria')}
      className="panel-flat flex w-full items-center gap-3 px-3.5 py-3 text-left transition-shadow hover:ring-1 hover:ring-primary/40"
    >
      <span className="micro-label flex shrink-0 items-center gap-2 text-primary">{t('fcp.label')}</span>
      {participants.length > 0 && (
        <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
          {participants.map(n=><span key={n} className="rounded border border-border/80 bg-muted/30 px-1.5 py-0.5 text-xs font-medium text-foreground/85">{n}</span>)}
        </span>
      )}
      <span className="min-w-0 flex-1 line-clamp-1 text-xs text-muted-foreground">{summary}</span>
      <ChevronDown className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
    </button>
  )

  // 展开态：原有完整内容（大表横滚 + observations + contexts），头部提供「收起」
  return <section className="panel space-y-5 p-4 sm:p-5" aria-label={t('fcp.aria', { names: namesWith })}>
    <header className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-primary">D02 · {comparison.period} · {comparison.currency}</p>
        <h2 className="mt-2 text-xl font-semibold">{t('fcp.title', { names: namesDash })}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t('fcp.subtitle', { status })}</p>
      </div>
      <button
        type="button"
        onClick={()=>setOpen(false)}
        aria-expanded={true}
        aria-label={t('fcp.collapseAria')}
        className="flex shrink-0 items-center gap-1.5 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        {t('common.collapse')}
        <ChevronUp className="size-3.5" aria-hidden />
      </button>
    </header>
    {!!comparison.reasons.length && <ul className="list-disc space-y-1 ps-5 text-sm text-pending">{comparison.reasons.map(r=><li key={r}>{r}</li>)}</ul>}
    <div className="nice-scroll overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[640px] text-left text-sm">
        <caption className="sr-only">{t('fcp.tableCaption')}</caption>
        <thead className="bg-muted/40"><tr><th className="p-3">{t('fcp.colMetric')}</th>{participants.map(n=><th key={n} className="p-3">{n}</th>)}</tr></thead>
        <tbody>{comparison.rows.map(r=><tr className="border-t border-border" key={r.metric}>
          <th scope="row" className="p-3 font-medium">{r.label}<span className="mt-1 block text-xs font-normal text-muted-foreground">{r.derived?r.unit:t('fcp.unitYi')}</span></th>
          {r.values.map(v=><td key={v.stockCode} className="p-3 align-top">
            <span className="font-semibold num">{v.value===null?t('fcp.valueNa'):(r.derived?v.value:v.value/1e8).toLocaleString('zh-CN',{minimumFractionDigits:r.unit==='倍'?3:2,maximumFractionDigits:r.unit==='倍'?3:2})}</span>
            {!r.derived && v.value!==null && <span className="mt-1 block whitespace-nowrap num text-xs text-muted-foreground">{t('fcp.rawValue', { value: v.value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}) })}</span>}
            {v.note && <span className="mt-1 block max-w-56 text-xs text-muted-foreground">{v.note}</span>}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">{t('fcp.formulaTitle')}</summary>
      <div className="mt-3 space-y-3">{comparison.rows.filter(r=>r.derived).map(r=><div key={r.metric} className="text-xs leading-5">
        <p className="font-medium">{r.formula}</p>
        {r.values.map(v=><p key={v.stockCode} className="break-all text-muted-foreground">{v.stockName}：{v.evidenceIds.join(' + ') || t('fcp.noInputs')}</p>)}
      </div>)}</div>
    </details>
    {!!comparison.observations.length && <div className="space-y-2 text-sm leading-6">{comparison.observations.map(o=><p key={o}>{o}</p>)}</div>}
    <div className="space-y-3 rounded-lg border border-pending/30 bg-pending/5 p-3">
      <h3 className="font-medium">{t('fcp.contextsTitle')}</h3>
      {comparison.contexts.map(c=><div key={c.id} className="text-sm leading-6">
        <p>{c.summary}</p>
        <a href={`${c.sourceUrl}#page=${c.page}`} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline underline-offset-4">{c.source} · {c.locator}</a>
      </div>)}
    </div>
    <details><summary className="cursor-pointer text-sm font-medium">{t('fcp.limitationsTitle')}</summary><ul className="mt-3 list-disc space-y-2 ps-5 text-xs leading-5 text-muted-foreground">{comparison.limitations.map(l=><li key={l}>{l}</li>)}</ul></details>
  </section>
}
