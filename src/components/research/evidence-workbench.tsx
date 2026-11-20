'use client'

// 登记资料核对工作台：壳层（背景/Header/Footer/页头）统一由 WorkbenchShell 提供
// 规格改造（Task 2-e §5.5）：
// - 明示「已登记材料范围」：已覆盖公司 / 年份 / 指标 / 资料缺口（范围卡，来自本机 verified-facts 登记册）
// - 固定案例页级说明条：不做实时检索、不调用大模型研究
// - 选择公司后先展示来源摘要（原值 / 单位 / 范围 / 页码 / 引用状态），再进入核对
// - 同行比较加「口径对齐」提示条（年度 / 币种 / 单位 / 合并范围 / 会计口径）
// - 派生比率 Collapsible：公式 + 输入证据编号 + 精度说明（不以四舍五入展示值复算）
// - 固定案例带「固定案例」徽章

import { useAuth } from '@/components/auth/auth-provider'
import { useMemo, useState } from 'react'
import { CORE_RESEARCH_CASES } from '@/lib/data/core-research-cases'
import factsJson from '@/lib/data/verified-facts.json'
import type { EvidenceRecord, FinancialComparison, ResearchAudit } from '@/lib/research-evidence/engine'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronDown, ChevronRight, ClipboardList } from 'lucide-react'
import { EvidencePanel } from './evidence-panel'
import { ReportTab } from './report-tab'
import { Button } from '@/components/ui/button'
import { FinancialComparisonPanel } from './financial-comparison-panel'
import { WorkbenchShell } from './workbench-shell'
import { useI18n } from '@/lib/i18n/provider'

/** 与表单字段一致的 SelectTrigger 附加样式（min-h-11 触控目标） */
const selectTriggerClass = 'h-11 w-full border-border bg-background sm:w-80'

const SCOPE_LABEL: Record<string, string> = {
  consolidated: '合并',
  parent_attributable: '归母',
  parent_company: '母公司单体',
}

export function EvidenceWorkbench() {
  const { user } = useAuth()
  return <EvidenceWorkbenchContent key={user?.id ?? 'guest'} />
}

/** 小节标题行 */
function BlockHead({ micro, title }: { micro: string; title: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-3">
      <span className="micro-label">{micro}</span>
      <h2 className="text-sm font-semibold">{title}</h2>
    </div>
  )
}

function EvidenceWorkbenchContent() {
  const { user, setOpen: openAuth } = useAuth()
  const { t } = useI18n()
  const [code, setCode] = useState<string>('600519')
  const [audit, setAudit] = useState<ResearchAudit | undefined>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = CORE_RESEARCH_CASES.find(c => c.code === code)!

  // 已登记材料范围（本机登记册；不发起任何请求）
  const registered = useMemo(() => factsJson as unknown as EvidenceRecord[], [])
  const registeredByCode = useMemo(() => {
    const map = new Map<string, EvidenceRecord[]>()
    for (const r of registered) {
      const list = map.get(r.stockCode) ?? []
      list.push(r)
      map.set(r.stockCode, list)
    }
    return map
  }, [registered])
  const registeredCodes = [...registeredByCode.keys()]
  const gapCases = CORE_RESEARCH_CASES.filter(c => !registeredByCode.has(c.code))
  const registeredYears = [...new Set(registered.map(r => r.period))]
  const registeredMetrics = [...new Set(registered.map(r => r.label))]
  const companyRecords = registeredByCode.get(code) ?? []

  const run = async (mode: 'single' | 'comparison' = 'single') => {
    if (!user) { openAuth(true); return }
    setBusy(true); setError(''); setAudit(undefined)
    try {
      const res = await fetch(mode === 'comparison' ? '/api/evidence-comparison' : '/api/evidence-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mode === 'comparison' ? { caseId: 'D02' } : { stockCode: code }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? t('evw.run.fail'))
      setAudit(data.audit)
    } catch (e) { setError(e instanceof Error ? e.message : t('evw.run.fail')) } finally { setBusy(false) }
  }

  return (
    <WorkbenchShell
      module="evidence"
      eyebrow={t('evw.eyebrow')}
      title={t('evw.title')}
      description={t('evw.desc')}
      links={[
        { href: '/', label: t('evw.link.home') },
        { href: '/filings', label: t('evw.link.filings') },
      ]}
    >
        {/* 固定案例说明条（不以交互式报告外观暗示实时检索或模型研究） */}
        <p role="note" className="flex items-start gap-2 rounded-md border border-pending/40 bg-pending/10 px-4 py-3 text-xs leading-5 text-pending">
          <ClipboardList className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('evw.notice.fixed')}
        </p>

        {/* 已登记材料范围（范围卡：公司 / 年度 / 指标 / 缺口） */}
        <section className="panel space-y-4 p-5" aria-label={t('evw.scope.title')}>
          <BlockHead micro="00 · REGISTERED SCOPE" title={t('evw.scope.title')} />
          <p className="text-xs leading-5 text-muted-foreground">{t('evw.scope.note')}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border border-border p-3">
              <p className="micro-label">{t('evw.scope.companies')}</p>
              <p className="num mt-2 text-2xl font-semibold">{registeredCodes.length}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {registeredCodes.map(c => {
                  const cs = CORE_RESEARCH_CASES.find(x => x.code === c)
                  return (
                    <span key={c} className="inline-flex items-center gap-1.5 rounded border border-verified/40 bg-verified/10 px-1.5 py-0.5 text-xs text-verified">
                      <span aria-hidden className="led" />{cs?.name ?? c}
                    </span>
                  )
                })}
              </div>
            </div>
            <div className="rounded-md border border-border p-3">
              <p className="micro-label">{t('evw.scope.years')}</p>
              <p className="num mt-2 text-2xl font-semibold">{registeredYears.length > 0 ? registeredYears.filter(y => /^\d{4}/.test(y)).map(y => y.slice(0, 4)).join(' / ') || '—' : '—'}</p>
              <p className="mt-2 text-xs text-muted-foreground">{registeredMetrics.length} × {t('evw.scope.metrics')}</p>
            </div>
            <div className="rounded-md border border-border p-3">
              <p className="micro-label">{t('evw.scope.metrics')}</p>
              <ul className="mt-2 space-y-1">
                {registeredMetrics.map(m => (
                  <li key={m} className="text-xs leading-5 text-tsec">· {m}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-md border border-border p-3">
              <p className="micro-label">{t('evw.scope.gaps')}</p>
              <p className="num mt-2 text-2xl font-semibold text-pending">{t('evw.scope.gapValue', { count: gapCases.length })}</p>
              <p className="mt-1.5 line-clamp-3 text-xs leading-5 text-muted-foreground">{gapCases.map(c => c.name).join(' · ')}</p>
            </div>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{t('evw.scope.gapNote')}</p>
        </section>

        <section className="panel space-y-4 p-5">
          <BlockHead micro="01 · CASE SELECT" title={t('evw.select.title')} />
          <label className="sr-only" htmlFor="core-stock">{t('evw.select.label')}</label>
          <Select
            value={code}
            disabled={busy}
            onValueChange={v => { setCode(v); setAudit(undefined); setError('') }}
          >
            <SelectTrigger id="core-stock" className={selectTriggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CORE_RESEARCH_CASES.map(c => (
                <SelectItem value={c.code} key={c.code}>
                  {c.name} · <span className="num">{c.code}</span> · {registeredByCode.has(c.code) ? t('evw.select.registered') : t('evw.select.pendingData')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-sm leading-6 text-tsec"><span className="font-semibold">{t('evw.demoQ')}：</span>{selected.query}</p>

          {/* 来源摘要：先展示已登记原值 / 单位 / 范围 / 页码 / 引用状态，再核对 */}
          <div>
            <p className="micro-label mb-2">{t('evw.sourceSummary.title')}</p>
            {companyRecords.length === 0 ? (
              <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">{t('evw.sourceSummary.empty')}</p>
            ) : (
              <ul className="space-y-2">
                {companyRecords.map(r => (
                  <li key={r.id} className="rounded-md border border-border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="font-medium">{r.label}</span>
                      <span className="inline-flex items-center gap-1.5 text-xs text-verified"><span aria-hidden className="led" />{r.reviewNote ? t('evw.sourceSummary.review') : t('evw.sourceSummary.verified')}</span>
                    </div>
                    <p className="num mt-1">{r.value !== null ? r.value.toLocaleString('zh-CN') : '—'} {r.unit} · {r.currency}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t('evw.sourceSummary.meta', { period: r.period, scope: SCOPE_LABEL[r.scope ?? ''] ?? '—', page: r.page ?? 0 })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-verified" />{t('evw.legend.registered')}</span>
            <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-pending" />{t('evw.legend.pendingReview')}</span>
            <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/60" />{t('evw.legend.gap')}</span>
          </div>
          <Button disabled={busy} onClick={() => void run()}>
            {busy ? t('evw.run.busy') : t('evw.run.cta')}
          </Button>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </section>

        {/* 固定案例 D02（「固定案例」徽章，不暗示实时研究） */}
        <section className="panel space-y-3 p-5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-3">
            <span className="micro-label">02 · FIXED CASE · D02</span>
            <h2 className="text-sm font-semibold">{t('evw.cmp.title')}</h2>
            <span className="ms-auto inline-flex items-center rounded-md border border-border bg-muted/40 px-2 py-1 text-xs font-medium text-muted-foreground">
              {t('evw.cmp.badge')}
            </span>
          </div>
          <p className="text-sm leading-6 text-muted-foreground">{t('evw.cmp.desc')}</p>
          <Button disabled={busy} variant="outline" onClick={() => void run('comparison')}>{busy ? t('evw.run.busy') : t('evw.cmp.cta')}</Button>
        </section>
        {audit && (
          <>
            {audit.financialComparison && (
              <>
                {/* 口径对齐提示条（§5.5：先对齐年度、币种、单位、合并范围和会计口径） */}
                <div role="note" className="rounded-md border border-verified/40 bg-verified/10 px-4 py-3 text-xs leading-5 text-verified">
                  <p>{t('evw.align.bar')}</p>
                  <p className="mt-1 text-muted-foreground">
                    {t('evw.align.detail', { period: audit.financialComparison.period, currency: audit.financialComparison.currency })}
                  </p>
                </div>
                <FinancialComparisonPanel comparison={audit.financialComparison} />
                <DerivedRatioDetails comparison={audit.financialComparison} />
              </>
            )}
            <EvidencePanel audit={audit} />
            <ReportTab
              reportMd={audit.reportMd ?? null}
              stockName={audit.financialComparison ? '贵州茅台—五粮液' : selected.name}
              generatedAt={audit.decisionGate?.checkedAt}
              downloadUrl={`/api/evidence-export?runId=${audit.runId}&format=md`}
              audited
            />
          </>
        )}
    </WorkbenchShell>
  )
}

/** 派生比率计算明细（Collapsible）：公式 + 输入证据编号 + 精度说明（§5.5） */
function DerivedRatioDetails({ comparison }: { comparison: FinancialComparison }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const derived = comparison.rows.filter(r => r.derived)
  if (derived.length === 0) return null
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="panel p-4 sm:p-5">
        <CollapsibleTrigger className="flex min-h-11 w-full items-center gap-2 text-start text-sm font-medium transition-colors hover:text-foreground">
          <span className="micro-label">DERIVED RATIOS</span>
          {t('evw.ratio.title')}
          {open ? <ChevronDown className="ms-auto size-4 text-muted-foreground" aria-hidden /> : <ChevronRight className="ms-auto size-4 text-muted-foreground" aria-hidden />}
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-4 space-y-3">
          <p className="text-xs leading-5 text-muted-foreground">{t('evw.ratio.desc')}</p>
          {derived.map(r => (
            <div key={r.metric} className="rounded-md border border-border p-3 text-xs leading-5">
              <p className="font-medium">{r.label} <span className="num text-muted-foreground">（{r.unit}）</span></p>
              <p className="mt-1.5"><span className="font-medium">{t('evw.ratio.formula')}：</span>{r.formula}</p>
              <div className="mt-1.5">
                <span className="font-medium">{t('evw.ratio.inputs')}：</span>
                {r.values.map(v => (
                  <p key={v.stockCode} className="num mt-0.5 break-all text-muted-foreground">
                    {v.stockName}：{v.evidenceIds.length > 0 ? v.evidenceIds.join(' + ') : t('evw.ratio.noInputs')}
                  </p>
                ))}
              </div>
            </div>
          ))}
          <p className="text-xs leading-5 text-pending">{t('evw.ratio.precision')}</p>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
