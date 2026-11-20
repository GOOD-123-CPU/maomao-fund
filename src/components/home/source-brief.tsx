'use client'

// 证据工程资料简报（HOME-01 折叠区内容）：已登记年报的可复核事实表
// 区块标题 / 表头 / 空值 / 说明文案 i18n 化；数字格式走 fmt.numFixed（地区格式化层，不再硬编码 zh-CN）
// 内容数据（公司名 / 指标事实 / 来源链接）保持原始中文数据，属数据内容保护

import { ArrowUpRight, FileCheck2, ShieldCheck } from 'lucide-react'
import facts from '@/lib/data/verified-facts.json'
import { useI18n } from '@/lib/i18n/provider'

const COMPANIES = [
  { code: '600519', name: '贵州茅台' },
  { code: '000858', name: '五粮液' },
]

const COLUMNS = [
  { key: 'revenue', labelKey: 'brief.colRevenue' },
  { key: 'netProfit', labelKey: 'brief.colNetProfit' },
  { key: 'ocf', labelKey: 'brief.colOcf' },
] as const

export function SourceBrief() {
  const { t, fmt } = useI18n()
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <aside className="panel min-w-0 overflow-hidden" aria-label={t('brief.tableAria')}>
        <div className="flex items-center justify-between border-b border-border bg-muted/25 px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              Source brief · <span>{t('brief.header')}</span>
            </p>
            <h3 className="mt-1.5 text-base font-semibold">{t('brief.tableTitle')}</h3>
          </div>
          <FileCheck2 className="size-5 text-primary" aria-hidden />
        </div>
        <div className="overflow-x-auto p-5">
          <table className="w-full min-w-[310px] text-start text-xs">
            <caption className="mb-3 text-end text-xs text-muted-foreground">{t('brief.unitNote')}</caption>
            <thead>
              <tr className="border-b border-border">
                <th className="pb-3 font-medium text-muted-foreground">{t('brief.colCompany')}</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} className="pb-3 text-end font-medium text-muted-foreground">{t(c.labelKey)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPANIES.map((company) => (
                <tr key={company.code} className="border-b border-border/60">
                  <th className="py-4 font-medium">
                    {company.name}
                    <span className="num mt-1 block text-xs font-normal text-muted-foreground">{company.code}</span>
                  </th>
                  {COLUMNS.map((c) => {
                    const fact = facts.find((f) => f.stockCode === company.code && f.metric === c.key)
                    return (
                      <td key={c.key} className="num py-4 text-end">
                        {fact ? fmt.numFixed(fact.value / 1e8, 2) : t('brief.pendingValue')}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-xs leading-6 text-muted-foreground">{t('brief.note')}</p>
          <div className="mt-4 flex flex-wrap gap-3 text-xs">
            {COMPANIES.map((c) => {
              const f = facts.find((f) => f.stockCode === c.code && f.metric === 'revenue')
              return f ? (
                <a className="inline-flex items-center gap-1 text-primary underline underline-offset-4" href={f.sourceUrl} key={c.code} target="_blank" rel="noopener noreferrer">
                  {t('brief.sourceLink', { name: c.name, page: f.page })}<ArrowUpRight className="size-3" aria-hidden />
                </a>
              ) : null
            })}
          </div>
        </div>
        <a href="/evidence" className="flex items-center justify-between border-t border-border bg-muted/20 px-5 py-3 text-xs font-medium text-primary transition-colors hover:bg-muted/40">
          {t('brief.viewEvidence')}<ArrowUpRight className="size-4" aria-hidden />
        </a>
      </aside>

      {/* 右侧：证据纪律说明卡（零幻觉承诺） */}
      <aside className="panel-flat flex min-w-0 flex-col gap-4 p-5" aria-label={t('brief.disciplineAria')}>
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/40">
          <ShieldCheck className="size-5 text-primary" aria-hidden />
        </div>
        <div>
          <h3 className="text-sm font-bold">{t('brief.disciplineTitle')}</h3>
          <p className="mt-1.5 text-xs leading-6 text-muted-foreground">{t('brief.disciplineBody')}</p>
        </div>
        <ul className="space-y-2.5 border-t border-border/60 pt-4 text-xs leading-5 text-muted-foreground">
          <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />{t('brief.ruleCitation')}</li>
          <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />{t('brief.ruleAlignment')}</li>
        </ul>
        <a href="/evidence" className="mt-auto inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 sm:min-h-9">
          {t('brief.enterEvidence')}<ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      </aside>
    </div>
  )
}
