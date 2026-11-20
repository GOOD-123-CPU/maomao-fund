'use client'

// 量化预测实验：壳层（背景/Header/Footer/页头）统一由 WorkbenchShell 提供
// 规格改造（Task 2-e §5.6）：
// - 标题保留「实验」字样；输出独立于投委会评级与仓位（不做买卖按钮 / 仓位建议）
// - 冻结快照与当前日线两模式互斥选择（RadioGroup 模式卡），各自说明联网 / 数据时点 / 可复现条件
// - 结果展示顺序：预测目标 → 输入截至时间 → 预测输出 → 适用边界 →（下方）误差与基线
// - 误差带命名为「经验误差带」，不叫「保证区间」
// - 负结果（如未优于基线）与预测值同等可见度，不用弱化灰字
// - 联网失败保留输入并给出重试（ErrorState）；历史结果明确标注数据时点，不冒充当前数据

import { useEffect, useState } from 'react'
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { LogIn } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { ErrorState } from '@/components/ui/states'
import { WorkbenchShell } from './workbench-shell'
import { useI18n } from '@/lib/i18n/provider'
import type { ForecastSummary, PriceForecastResult } from '@/lib/forecast/types'
import { cn } from '@/lib/utils'

/** 与表单字段一致的 SelectTrigger 附加样式（min-h-11 触控目标） */
const selectTriggerClass = 'h-11 w-full border-border bg-background sm:w-80'

type ForecastMode = 'snapshot' | 'live'

export function ForecastWorkbench() {
  const { user } = useAuth()
  return <ForecastContent key={user?.id ?? 'guest'} />
}

function ForecastContent() {
  const { user, setOpen } = useAuth()
  const { t } = useI18n()
  const [summary, setSummary] = useState<ForecastSummary | null>(null)
  const [code, setCode] = useState('600519')
  const [mode, setMode] = useState<ForecastMode>('snapshot')
  const [result, setResult] = useState<PriceForecastResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [failedMode, setFailedMode] = useState<ForecastMode | null>(null)

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    fetch('/api/forecast', { signal: controller.signal }).then(async r => { const v = await r.json(); if (!r.ok) throw Error(v.error); setSummary(v) })
      .catch(e => { if (e.name !== 'AbortError') setError(e.message) })
    return () => controller.abort()
  }, [user])

  // 失败时保留输入与上一次结果（明确标注数据时点），不悄悄用旧快照冒充当前结果
  const run = async (runMode: ForecastMode) => {
    if (!user) { setOpen(true); return }
    setBusy(true); setError(''); setFailedMode(null)
    try {
      const r = await fetch('/api/forecast', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stockCode: code, mode: runMode }) })
      const v = await r.json()
      if (!r.ok) throw Error(v.error)
      setResult(v)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('fc.summaryFail'))
      setFailedMode(runMode)
    } finally {
      setBusy(false)
    }
  }

  const retry = () => { if (failedMode) void run(failedMode) }

  const chart = result ? [...result.history.map((p, i) => ({ ...p, observed: p.close, predicted: i === result.history.length - 1 ? p.close : null })), { date: t('fc.nextBar'), close: result.predictedClose, observed: null, predicted: result.predictedClose }] : []

  return (
    <WorkbenchShell
      module="forecast"
      eyebrow={t('fc.eyebrow')}
      title={t('fc.title')}
      description={t('fc.desc')}
      links={[
        { href: '/evidence', label: t('fc.link.evidence') },
        { href: 'https://github.com/lightgbm-org/LightGBM', label: t('fc.link.github') },
      ]}
    >
        <section className="panel space-y-4 p-5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-3">
            <span className="micro-label">01 · RUN INFERENCE</span>
            <h2 className="text-sm font-semibold">{t('fc.s1.title')}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="forecast-stock" className="text-xs font-medium text-muted-foreground">{t('fc.stock.label')}</label>
            <Select
              value={code}
              disabled={busy}
              onValueChange={v => { setCode(v); setResult(null); setError(''); setFailedMode(null) }}
            >
              <SelectTrigger id="forecast-stock" className={selectTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(summary?.dataManifest ?? [{ code: '600519', name: '贵州茅台' }, { code: '000858', name: '五粮液' }]).map(s => (
                  <SelectItem key={s.code} value={s.code}>
                    {s.name} <span className="num">{s.code}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 互斥模式选择（RadioGroup 模式卡）：各带联网 / 数据时点 / 可复现条件说明 */}
          <div>
            <p className="micro-label mb-2">{t('fc.mode.title')}</p>
            <RadioGroup
              value={mode}
              onValueChange={v => { setMode(v === 'live' ? 'live' : 'snapshot'); setError(''); setFailedMode(null) }}
              disabled={busy}
              aria-label={t('fc.mode.aria')}
              className="grid gap-3 sm:grid-cols-2"
            >
              {(
                [
                  {
                    value: 'snapshot' as const,
                    name: t('fc.mode.snapshot.name'),
                    desc: t('fc.mode.snapshot.desc'),
                  },
                  {
                    value: 'live' as const,
                    name: t('fc.mode.live.name'),
                    desc: t('fc.mode.live.desc'),
                  },
                ]
              ).map(m => (
                <label
                  key={m.value}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-md border p-3.5 transition-colors has-[button[data-state=checked]]:border-primary/50 has-[button[data-state=checked]]:bg-primary/5',
                    'has-[button[data-state=checked]]:text-foreground hover:border-ring/40',
                  )}
                >
                  <RadioGroupItem value={m.value} className="mt-1" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{m.name}</span>
                    <span className="mt-1 block text-xs leading-5 text-muted-foreground">{m.desc}</span>
                  </span>
                </label>
              ))}
            </RadioGroup>
          </div>

          <div className="flex flex-wrap gap-2">
            {/* 生成按钮显示所选模式；busy 时禁用防双击 */}
            <Button disabled={busy || (!!user && !summary)} onClick={() => void run(mode)}>
              {busy ? t('fc.run.busy') : mode === 'snapshot' ? t('fc.run.snapshot') : t('fc.run.live')}
            </Button>
            {user && !summary && !busy && <p role="status" className="inline-flex items-center text-xs text-muted-foreground">{t('fc.run.needSummary')}</p>}
          </div>
          {!user && <p className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground"><LogIn className="size-3.5 shrink-0" aria-hidden />{t('fc.loginRequired')}</p>}
          {error && (
            <ErrorState
              title={t('fc.fail.title')}
              hint={t('fc.fail.keepHint', { error })}
              onRetry={failedMode ? retry : undefined}
              className="py-4"
            />
          )}
        </section>

        {/* 结果先展示：目标 → 输入截至时间 → 预测输出 → 适用边界；误差与基线在下方独立区块 */}
        {result && (
          <section className="panel space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="micro-label">02 · EXPERIMENT OUTPUT</span>
                <h2 className="text-sm font-semibold">{result.stockName} · {t('fc.result.title')}</h2>
              </div>
              {/* 失败后保留的旧结果：明确标注数据时点，不冒充当前数据 */}
              {failedMode && (
                <span role="status" className="rounded-md border border-pending/40 bg-pending/10 px-2.5 py-1 text-xs text-pending">
                  {t('fc.fail.staleNotice', { date: result.inputDate })}
                </span>
              )}
            </div>

            {/* 预测目标 */}
            <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">{t('fc.result.target')}</p>
                <p className="mt-1 text-sm font-semibold">{t('fc.result.targetValue', { name: result.stockName })}</p>
              </div>
              {/* 输入截至时间 */}
              <div>
                <p className="text-xs text-muted-foreground">{t('fc.result.inputCutoff')}</p>
                <p className="num mt-1 text-sm font-semibold">{result.inputDate}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('fc.result.inputSource', { source: result.inputSource })}</p>
              </div>
            </div>

            {/* 预测输出 */}
            <div>
              <p className="micro-label mb-2">{t('fc.result.output')}</p>
              <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
                {([
                  [t('fc.result.change'), `${result.predictedChangePct.toFixed(3)}%`],
                  [t('fc.result.close'), `${result.predictedClose.toFixed(2)} 元`],
                  [t('fc.result.ms'), `${result.inferenceMs.toFixed(1)} ms`],
                ] as [string, string][]).map(([label, value]) => (
                  <div key={label}>
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="num mt-1 text-xl font-semibold">{value}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel-flat p-3">
              <div className="h-64 w-full" aria-label={t('fc.chart.aria')}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" minTickGap={55} tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                  <YAxis domain={['auto', 'auto']} width={60} tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} />
                  <Tooltip
                    contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--popover-foreground)' }}
                    labelStyle={{ color: 'var(--muted-foreground)' }}
                    itemStyle={{ color: 'var(--popover-foreground)' }}
                    cursor={{ stroke: 'var(--muted-foreground)', strokeOpacity: 0.3 }}
                  />
                  <Line dataKey="observed" name={t('fc.chart.observed')} stroke="var(--bull)" dot={false} />
                  <Line dataKey="predicted" name={t('fc.chart.predicted')} stroke="var(--pending)" strokeDasharray="5 5" dot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
              </div>
            </div>

            {/* 适用边界（含经验误差带；不命名为保证区间） */}
            <div className="rounded-md border border-border p-3">
              <p className="micro-label">{t('fc.result.boundary')}</p>
              <p className="mt-1.5 text-sm leading-6 text-tsec">{t('fc.result.boundaryText')}</p>
              <p className="mt-1.5 text-sm leading-6 text-tsec">
                <span className="font-semibold">{t('fc.result.band')}：</span>
                {t('fc.result.bandNote', {
                  band: result.errorBandPct.map(n => n.toFixed(2) + '%').join(' 至 '),
                  source: result.inputSource,
                })}
              </p>
            </div>
          </section>
        )}

        {/* 误差与基线（负结果同等可见度：正文层级 text-tsec，不弱化为灰字） */}
        {summary && (
          <>
            <section className="panel space-y-4 p-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-3">
                <span className="micro-label">BENCHMARK · {t('fc.bench.label')}</span>
                <h2 className="text-sm font-semibold">{t('fc.bench.title')}</h2>
              </div>
              <p className="text-sm leading-6 text-tsec">
                <span className="font-semibold">{t('fc.bench.conclusion')}：</span>
                {summary.benchmarkConclusion}
              </p>
              <div className="nice-scroll overflow-x-auto">
                <table className="w-full min-w-[580px] text-start text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 text-start text-xs font-medium text-muted-foreground">{t('fc.bench.scheme')}</th>
                      <th className="px-3 py-2 text-end text-xs font-medium text-muted-foreground">{t('fc.bench.samples')}</th>
                      <th className="px-3 py-2 text-end text-xs font-medium text-muted-foreground">{t('fc.bench.mae')}</th>
                      <th className="px-3 py-2 text-end text-xs font-medium text-muted-foreground">{t('fc.bench.rmse')}</th>
                      <th className="px-3 py-2 text-end text-xs font-medium text-muted-foreground">{t('fc.bench.dir')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(summary.comparisons).map(([name, m]) => (
                      <tr key={name} className="border-b border-border/60 transition-colors hover:bg-accent/30">
                        <td className="px-3 py-2">{name === 'lightgbm' ? t('fc.bench.lightgbm') : name === 'zero_change' ? t('fc.bench.zero') : name === 'one_day_momentum' ? t('fc.bench.momentum') : name}</td>
                        <td className="num px-3 py-2 text-end">{m.samples}</td>
                        <td className="num px-3 py-2 text-end">{m.maePercentagePoints.toFixed(3)}</td>
                        <td className="num px-3 py-2 text-end">{m.rmsePercentagePoints.toFixed(3)}</td>
                        <td className="num px-3 py-2 text-end">{m.directionAccuracy === null ? t('fc.bench.na') : (m.directionAccuracy * 100).toFixed(2) + '%'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs leading-6 text-muted-foreground">{t('fc.bench.note', { start: summary.segments.test.firstFeatureDate, end: summary.segments.train.lastLabelDate })}</p>
              <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
                {Object.entries(summary.segments).map(([name, s]) => (
                  <div key={name}>
                    <p className="text-xs text-muted-foreground">{name === 'train' ? t('fc.seg.train') : name === 'valid' ? t('fc.seg.valid') : name === 'test' ? t('fc.seg.test') : name} · <span className="num">{s.samples}</span></p>
                    <p className="num mt-1 text-sm text-tsec">{s.firstFeatureDate} {t('fc.seg.to')} {s.lastFeatureDate}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs leading-6 text-muted-foreground">{t('fc.cost.note', { seconds: summary.costs.trainingSeconds.toFixed(3), features: summary.featureNames.length, rounds: summary.numBoostRound })}</p>
            </section>
            <section className="panel space-y-3 p-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-3">
                <span className="micro-label">03 · EVIDENCE BOUNDARY</span>
                <h2 className="text-sm font-semibold">{t('fc.boundary.title')}</h2>
              </div>
              <ul className="list-disc space-y-2 ps-5 text-sm leading-6 text-tsec">{summary.limitations.map(x => <li key={x}>{x}</li>)}</ul>
              <p className="text-sm leading-6 text-tsec"><strong>{t('fc.selfDev')}：</strong>{summary.selfDeveloped}。<strong>{t('fc.external')}：</strong>{summary.externalComponents}。</p>
              <a href="/forecast/summary.json" download className="inline-block min-h-11 text-sm leading-[2.75rem] text-primary underline underline-offset-4">{t('fc.download')}</a>
            </section>
          </>
        )}
    </WorkbenchShell>
  )
}
