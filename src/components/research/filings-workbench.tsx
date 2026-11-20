'use client'

// 财报工作台：上传财务页 PDF → 解析为可溯源事实 → 生成可追溯报告
// 规格改造（Task 2-e §5.4）：清晰三步结构 导入来源 → 确认范围 → 查看核验结果
// - 三步指示器（WorkbenchSteps：当前步高亮、已完成步带 verified 灯）
// - 上传前明示服务真实限制（8 MiB / 1–40 页 / 文本层≥30字符/页 / 中文行名≥10字/页 / 全文≤120000 字符，
//   数值以 src/lib/filings/pdf.ts、core.ts 代码事实为准）
// - 公司 / 年度 / 合并-母公司范围标注「用户声明，未经系统认证」
// - 上传文件页码与原报告物理页码并列；缺映射时明确提示
// - 已保存材料按 PDF 来源 / 已生成报告 / 失败报告 分组
// - 核验结果五个分组区块：事实 / 派生值 / 引用检查 / 复算检查 / 未覆盖问题
// - 摘要与原文并排；窄屏（<768px）用 Sheet 抽屉
// - 打开 / 下载已保存报告只读记录，不触发重新生成
// 壳层（背景/Header/Footer/页头）统一由 WorkbenchShell 提供

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Inbox, Loader2, LogIn, Upload } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-provider'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { ReviewStatusBadge } from '@/components/ui/status-badge'
import { useI18n } from '@/lib/i18n/provider'
import { WorkbenchShell, WorkbenchSteps } from './workbench-shell'
import { ReportTab } from './report-tab'
import { sourcePageIndex } from '@/lib/filings/boundaries'
import { sourceForm, sampleQuestions } from '@/lib/filings/workbench-state'
import type { FilingDocument, FilingRun } from '@/lib/filings/store'
import { readFilingResponse } from '@/lib/filings/response'
import { cn } from '@/lib/utils'

type Item = {
  id: string
  query: string
  stockName: string | null
  status: string
  createdAt: string
  currentStepLabel?: string | null
}

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm transition-colors focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/25 disabled:opacity-50'
const fieldLabel = 'mb-1.5 block text-xs font-medium text-muted-foreground'
/** 与表单字段一致的 SelectTrigger 附加样式（min-h-11 触控目标） */
const selectTriggerClass = 'h-11 w-full border-border bg-background sm:w-80'

type ModeValue = 'current_evidence' | 'single_model'

export function FilingsWorkbench() {
  const { user } = useAuth()
  return <Content key={user?.id ?? 'guest'} />
}

/** 分组区块标题行（micro-label + 标题 + 右侧统计徽章） */
function BlockHead({ micro, title, right }: { micro: string; title: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border pb-3">
      <span className="micro-label">{micro}</span>
      <h2 className="text-sm font-semibold">{title}</h2>
      {right}
    </div>
  )
}

/** 核验结果分组：通过 / 拦截计数徽章（verified / rejected 双通道） */
function CountBadge({ passed, blocked }: { passed?: number; blocked?: number }) {
  const { t } = useI18n()
  return (
    <span className="ms-auto inline-flex items-center gap-2.5 text-xs">
      {passed !== undefined && (
        <span className="inline-flex items-center gap-1.5 text-verified"><span aria-hidden className="led" />{t('fil.v.passedCount', { n: passed })}</span>
      )}
      {blocked !== undefined && blocked > 0 && (
        <span className="inline-flex items-center gap-1.5 text-rejected"><span aria-hidden className="led" />{t('fil.v.blockedCount', { n: blocked })}</span>
      )}
    </span>
  )
}

function Content() {
  const { user, setOpen: openAuth } = useAuth()
  const { t } = useI18n()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [year, setYear] = useState('2025')
  const [map, setMap] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [doc, setDoc] = useState<FilingDocument | null>(null)
  const [run, setRun] = useState<FilingRun | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [question, setQuestion] = useState('请分别列出2025年、2024年合并与母公司资产总计，注明单位和来源；不要混用报表范围。')
  const [mode, setMode] = useState<ModeValue>('current_evidence')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [sourceChanged, setSourceChanged] = useState(false)

  // 三步推导：1 导入来源 → 2 确认范围 → 3 查看核验结果
  const step = run ? 3 : doc ? 2 : 1
  const modeShort = t(mode === 'current_evidence' ? 'fil.modeShort.current_evidence' : 'fil.modeShort.single_model')

  function selectSource(source: FilingDocument, warn = true) {
    const fields = sourceForm(source, question)
    setDoc(source)
    setCode(fields.code)
    setName(fields.name)
    setYear(fields.year)
    setMap(fields.map)
    setSourceChanged(warn)
  }

  const reload = useCallback(async () => {
    const r = await fetch('/api/filings', { cache: 'no-store' })
    setItems((await readFilingResponse<{ items: Item[] }>(r)).items)
  }, [])

  useEffect(() => {
    if (user) void reload().catch(e => setError(e instanceof Error ? e.message : t('fil.list.fail')))
  }, [user, reload, t])

  async function upload() {
    if (busy) return // 防双击重复创建导入任务（§14.3）
    if (!user) { openAuth(true); return }
    if (!file) { setError(t('fil.upload.needFile')); return }
    setBusy(t('fil.upload.busy'))
    setError('')
    setRun(null)
    try {
      const f = new FormData()
      f.append('file', file)
      f.append('companyCode', code)
      f.append('companyName', name)
      f.append('reportYear', year)
      f.append('pageMap', map)
      const r = await fetch('/api/filings', { method: 'POST', body: f })
      const data = await readFilingResponse<{ document: FilingDocument }>(r)
      selectSource(data.document)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('fil.upload.fail'))
    } finally {
      setBusy('')
    }
  }

  async function generate() {
    if (busy || !doc) return // 防双击重复创建报告任务（§14.3）
    setBusy(t('fil.generate.busy'))
    setError('')
    setRun(null)
    try {
      const r = await fetch('/api/filings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run', documentId: doc.id, question, mode }),
      })
      const data = await readFilingResponse<{ run: FilingRun }>(r)
      setRun(data.run)
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('fil.generate.fail'))
    } finally {
      setBusy('')
    }
  }

  // 重新打开：GET 只读已保存记录（document / report），不触发任何模型调用
  async function reopen(item: Item) {
    if (busy) return
    setBusy(t('fil.reopen.busy'))
    setError('')
    try {
      const action = item.id.startsWith('pdf_') ? 'document' : 'report'
      const r = await fetch(`/api/filings?action=${action}&id=${item.id}`, { cache: 'no-store' })
      if (action === 'document') {
        const data = await readFilingResponse<{ document: FilingDocument }>(r)
        selectSource(data.document)
        setRun(null)
      } else {
        const data = await readFilingResponse<{ run: FilingRun }>(r)
        const d = await fetch(`/api/filings?action=document&id=${data.run.documentId}`, { cache: 'no-store' })
        setRun(null)
        selectSource((await readFilingResponse<{ document: FilingDocument }>(d)).document, false)
        setRun(data.run)
        setQuestion(data.run.question)
        setMode(data.run.mode === 'single_model' ? 'single_model' : 'current_evidence')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('fil.reopen.fail'))
    } finally {
      setBusy('')
    }
  }

  // 已保存材料三组：PDF 来源 / 已生成报告 / 失败报告（失败不与来源混为一类）
  const sources = items.filter(i => i.id.startsWith('pdf_'))
  const reports = items.filter(i => !i.id.startsWith('pdf_') && i.status !== 'failed')
  const failedRuns = items.filter(i => !i.id.startsWith('pdf_') && i.status === 'failed')

  const modeTag = (label: string | null | undefined) =>
    label === 'current_evidence' ? t('fil.modeShort.current_evidence') : label === 'single_model' ? t('fil.modeShort.single_model') : t('fil.saved.pdfTag')

  const originalHref = doc ? `/api/filings?action=source&id=${doc.id}` : null

  // 摘要行：自研核验用采用正文的任务回应；单模型用模型原稿（未核验，需独立复核）
  const summaryLines: string[] = run
    ? run.mode === 'current_evidence'
      ? run.adoptedReport?.answerLines ?? run.adoptedReport?.conclusions ?? []
      : run.draft?.answer ? [run.draft.answer] : []
    : []

  return (
    <WorkbenchShell
      module="filings"
      eyebrow={t('fil.eyebrow')}
      title={t('fil.title')}
      description={t('fil.desc')}
      links={[{ href: '/evidence', label: t('fil.link.evidence') }]}
    >
      {!user && (
        <section className="rounded-md border border-dashed border-border p-4 text-center">
          <LogIn className="mx-auto mb-2 size-4 text-muted-foreground" aria-hidden />
          <p className="mb-3 text-sm text-muted-foreground">{t('fil.loginRequired')}</p>
          <Button onClick={() => openAuth(true)}>{t('fil.loginCta')}</Button>
        </section>
      )}

      {/* 三步指示器（§5.4） */}
      <WorkbenchSteps steps={[t('fil.step1'), t('fil.step2'), t('fil.step3')]} current={step} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <aside className="min-w-0 space-y-5">
          {/* STEP 1 · 导入来源 */}
          <section className="panel space-y-4 p-5">
            <BlockHead micro="01 · SOURCE IMPORT" title={t('fil.s1.title')} />
            <label className="block">
              <span className={fieldLabel}>{t('fil.field.code')}</span>
              <input className={field + ' min-h-11'} value={code} onChange={e => setCode(e.target.value)} placeholder={t('fil.field.codePh')} disabled={!!busy} />
            </label>
            <label className="block">
              <span className={fieldLabel}>{t('fil.field.name')}</span>
              <input className={field + ' min-h-11'} value={name} onChange={e => setName(e.target.value)} placeholder={t('fil.field.namePh')} disabled={!!busy} />
            </label>
            <label className="block">
              <span className={fieldLabel}>{t('fil.field.year')}</span>
              <input className={field + ' min-h-11'} type="number" value={year} onChange={e => setYear(e.target.value)} disabled={!!busy} />
            </label>
            <div>
              <span className={fieldLabel}>{t('fil.s1.req.title')}</span>
              {/* 服务真实限制（以 src/lib/filings 代码为准）：8 MiB / 1–40 页 / 文本层 / 中文行名 / 120000 字符 / 页码映射格式 */}
              <ul className="space-y-1.5 rounded-md border border-border bg-background/60 p-3 text-xs leading-5 text-muted-foreground">
                <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-verified" />{t('fil.s1.req.size')}</li>
                <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-verified" />{t('fil.s1.req.pages')}</li>
                <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-pending" />{t('fil.s1.req.text')}</li>
                <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-pending" />{t('fil.s1.req.cn')}</li>
                <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/60" />{t('fil.s1.req.total')}</li>
                <li className="flex gap-2"><span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/60" />{t('fil.s1.req.map')}</li>
              </ul>
            </div>
            <div>
              <span className={fieldLabel}>财务页 PDF</span>
              {/* 终端风格上传区：点击虚线区域触发隐藏的 file input */}
              <label
                htmlFor="filing-pdf-input"
                aria-disabled={!!busy}
                className="group flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-border bg-background/40 px-4 py-6 text-center transition-colors hover:border-primary/50 focus-within:border-primary/50 aria-disabled:cursor-not-allowed aria-disabled:hover:border-border aria-disabled:opacity-60"
              >
                <Upload className="size-5 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden />
                {file ? (
                  <span className="num max-w-full truncate text-xs text-foreground">
                    {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
                  </span>
                ) : (
                  <span className="text-sm text-foreground/90">{t('fil.pick')}</span>
                )}
                <span className="micro-label text-xs">{t('fil.limit.short')}</span>
              </label>
              <input
                id="filing-pdf-input"
                className="sr-only"
                type="file"
                accept="application/pdf,.pdf"
                disabled={!!busy}
                onChange={e => setFile(e.target.files?.[0] ?? null)}
              />
              {/* 文件选择后：名称与大小已展示；页数与文本提取结果在导入后于第 2 步展示 */}
              {file && <p className="mt-1.5 text-xs text-muted-foreground">{t('fil.file.selected')} · {t('fil.file.pendingParse')}</p>}
            </div>
            <label className="block">
              <span className={fieldLabel}>{t('fil.field.map')}</span>
              <input className={field + ' min-h-11'} value={map} onChange={e => setMap(e.target.value)} placeholder={t('fil.field.mapPh')} disabled={!!busy} />
            </label>
            <p className="text-xs leading-5 text-muted-foreground">{t('fil.declare.note')}</p>
            <Button className="w-full" disabled={!!busy || !user} onClick={() => void upload()}>
              {busy === t('fil.upload.busy') && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t('fil.upload.cta')}
            </Button>
            {busy && (
              <p role="status" className="flex items-center gap-2 text-sm text-primary">
                <span aria-hidden className="led inline-block text-primary" />{busy}
              </p>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </section>

          {/* 已保存材料：三组分离（PDF 来源 / 已生成报告 / 失败报告） */}
          <section className="panel p-5">
            <BlockHead micro="SAVED MATERIALS" title={t('fil.saved.title')} />
            <div className="nice-scroll mt-3 max-h-96 space-y-4 overflow-y-auto">
              {items.length === 0 ? (
                <p className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground"><Inbox className="size-3.5 shrink-0" aria-hidden />{t('fil.saved.empty')}</p>
              ) : (
                <>
                  {sources.length > 0 && (
                    <div>
                      <h3 className="micro-label mb-2">{t('fil.saved.sources')} · {sources.length}</h3>
                      <div className="space-y-2">
                        {sources.map(item => (
                          <MaterialRow key={item.id} item={item} tag={t('fil.saved.pdfTag')} disabled={!!busy} onReopen={() => void reopen(item)} />
                        ))}
                      </div>
                    </div>
                  )}
                  {reports.length > 0 && (
                    <div>
                      <h3 className="micro-label mb-2">{t('fil.saved.reports')} · {reports.length}</h3>
                      <div className="space-y-2">
                        {reports.map(item => (
                          <MaterialRow key={item.id} item={item} tag={modeTag(item.currentStepLabel)} disabled={!!busy} onReopen={() => void reopen(item)} />
                        ))}
                      </div>
                    </div>
                  )}
                  {failedRuns.length > 0 && (
                    <div>
                      <h3 className="micro-label mb-2 flex items-center gap-1.5 text-rejected"><AlertTriangle className="size-3" aria-hidden />{t('fil.saved.failed')} · {failedRuns.length}</h3>
                      <div className="space-y-2">
                        {failedRuns.map(item => (
                          <MaterialRow key={item.id} item={item} tag={t('fil.saved.failedTag')} failed disabled={!!busy} onReopen={() => void reopen(item)} />
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </aside>

        <div className="min-w-0 space-y-5">
          {/* STEP 2 · 确认范围 */}
          <section className="panel space-y-4 p-5">
            <BlockHead micro="02 · CONFIRM SCOPE" title={t('fil.s2.title')} />
            {doc ? (
              <>
                {/* 用户声明，未经系统认证 —— 范围声明条（不能显示成系统已认证） */}
                <p role="note" className="rounded-md border border-pending/40 bg-pending/10 px-3 py-2 text-xs leading-5 text-pending">
                  {t('fil.declared.banner')}
                </p>
                <div className="rounded-md border border-primary/25 bg-primary/5 p-3 text-sm">
                  <p className="font-semibold">{t('fil.doc.summary', { name: doc.companyName, pages: doc.pages.length, facts: doc.facts.length })}</p>
                  <p className="num mt-1 break-all text-xs text-muted-foreground">{t('fil.doc.sha', { sha: doc.sha256 })}</p>
                  <p className="mt-1 text-xs">{doc.mappingDeclared ? t('fil.doc.map.declared') : t('fil.doc.map.undeclared')}</p>
                  {doc.facts.length === 0 && <p className="mt-2 text-xs text-pending">{t('fil.doc.noFacts')}</p>}
                  <a href={`/api/filings?action=source&id=${doc.id}`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-primary underline">{t('fil.doc.viewSource')}</a>
                </div>
                {/* 上传文件页码 × 原报告物理页码 并列表；缺映射时明确提示 */}
                <div className="nice-scroll max-h-48 overflow-y-auto rounded-md border border-border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-start text-muted-foreground">
                        <th className="px-3 py-2 text-start text-xs font-medium">{t('fil.map.col.upload')}</th>
                        <th className="px-3 py-2 text-start text-xs font-medium">{t('fil.map.col.original')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doc.pages.map((p, i) => (
                        <tr key={i} className="border-b border-border/60 last:border-b-0">
                          <td className="num px-3 py-1.5">{i + 1}</td>
                          <td className="px-3 py-1.5">
                            {doc.mappingDeclared ? (
                              <span className="num">{p.page}</span>
                            ) : (
                              <span className="text-xs text-pending">{t('fil.map.undeclaredValue')}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!doc.mappingDeclared && (
                  <p role="note" className="rounded-md border border-pending/40 bg-pending/10 px-3 py-2 text-xs leading-5 text-pending">{t('fil.map.missingNote')}</p>
                )}
              </>
            ) : (
              <p className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground"><Inbox className="size-3.5 shrink-0" aria-hidden />{t('fil.s2.empty')}</p>
            )}
            {sourceChanged && <p role="status" className="rounded-md border border-pending/40 bg-pending/10 px-3 py-2 text-xs leading-5 text-pending">{t('fil.changed')}</p>}
            {doc && (
              <div className="flex flex-wrap gap-2" aria-label={t('fil.samples.label')}>
                {sampleQuestions(doc.reportYear).map(sample => (
                  <Button key={sample.label} variant="outline" size="sm" disabled={!!busy} onClick={() => { setQuestion(sample.question); setSourceChanged(false) }}>{sample.label}</Button>
                ))}
              </div>
            )}
            <label className="block">
              <span className={fieldLabel}>{t('fil.q.label')}</span>
              <textarea aria-label={t('fil.q.label')} className={field + ' min-h-28'} value={question} onChange={e => setQuestion(e.target.value)} maxLength={2000} disabled={!!busy} />
            </label>
            <label className="block">
              <span className={fieldLabel}>{t('fil.mode.label')}</span>
              <Select value={mode} onValueChange={v => setMode(v === 'single_model' ? 'single_model' : 'current_evidence')} disabled={!!busy}>
                <SelectTrigger aria-label={t('fil.mode.aria')} className={selectTriggerClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="current_evidence">{t('fil.mode.current_evidence')}</SelectItem>
                  <SelectItem value="single_model">{t('fil.mode.single_model')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <p className="text-xs leading-5 text-muted-foreground">{t('fil.mode.note')}</p>
            {/* 生成按钮显示所选模式；busy 时禁用防双击 */}
            <Button disabled={!!busy || !doc || !user || !question.trim()} onClick={() => void generate()}>
              {busy === t('fil.generate.busy') && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t('fil.generate.cta', { mode: modeShort })}
            </Button>
            <p className="text-xs leading-5 text-muted-foreground">{t('fil.generate.note')}</p>
          </section>

          {/* STEP 3 · 查看核验结果 */}
          {run && (
            <section className="space-y-4">
              <div className="panel p-5">
                <BlockHead micro="03 · SAVED REPORT" title={t('fil.s3.title')} />
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <p className="num break-all text-xs text-muted-foreground">{run.id} · {t('fil.run.meta', { ms: run.durationMs })} · {modeTag(run.mode)}</p>
                  <ReviewStatusBadge state="pending" />
                </div>
                {run.error && <p role="alert" className="mt-2 text-sm text-danger">{t('fil.run.failedSaved', { error: run.error })}</p>}
                <p className="mt-2 text-xs">
                  {t('fil.run.statusLine', {
                    status: run.status === 'completed' ? t('fil.run.statusCompleted') : run.status === 'failed' ? t('fil.run.statusFailed') : t('fil.run.statusRunning'),
                  })}
                </p>
                {run.mode === 'current_evidence' && (
                  <div className="mt-3 rounded-md border border-border p-3 text-xs leading-6" data-testid="adoption-status">
                    {run.status === 'failed' ? (
                      <p>{t('fil.adoption.failedRun')}</p>
                    ) : run.adoptedReport ? (
                      <>
                        <p className="font-medium">{run.adoptedReport.coverage.status === 'incomplete' ? t('fil.adoption.incomplete') : t('fil.adoption.limited')}</p>
                        {run.adoptedReport.coverage.missing.map((gap, i) => <p key={i}>· {gap}</p>)}
                        <p>{t('fil.adoption.rawNote')}</p>
                      </>
                    ) : (
                      <p>{t('fil.adoption.legacy')}</p>
                    )}
                  </div>
                )}
                <a className="mt-3 inline-block text-sm text-primary underline" href={`/api/filings?action=export&id=${run.id}&format=json`} download>{t('fil.download.json')}</a>
              </div>

              {/* 五个核验分组区块：事实 / 派生值 / 引用检查 / 复算检查 / 未覆盖问题 */}
              <VerifyGroups run={run} doc={doc} />

              {/* 摘要与原文并排；窄屏（<768px）用 Sheet 抽屉 */}
              {originalHref && (
                <>
                  <div className="grid grid-cols-1 gap-4 md:hidden">
                    <Sheet>
                      <SheetTrigger asChild>
                        <Button variant="outline" className="min-h-11">{t('fil.drawer.open')}</Button>
                      </SheetTrigger>
                      <SheetContent side="bottom" className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-5">
                        <SheetHeader className="space-y-1 text-start">
                          <SheetTitle>{t('fil.summary.title')}</SheetTitle>
                          <SheetDescription>{t('fil.sideNote')}</SheetDescription>
                        </SheetHeader>
                        <SummaryList lines={summaryLines} emptyLabel={t('fil.summary.empty')} />
                        <OriginalPane href={originalHref} note={t('fil.original.note')} openLabel={t('fil.original.open')} />
                      </SheetContent>
                    </Sheet>
                  </div>
                  <div className="hidden gap-4 md:grid md:grid-cols-2">
                    <div className="panel p-5">
                      <BlockHead micro="ANSWER SUMMARY" title={t('fil.summary.title')} />
                      <div className="mt-3"><SummaryList lines={summaryLines} emptyLabel={t('fil.summary.empty')} /></div>
                      <p className="mt-3 text-xs text-muted-foreground">{t('fil.sideNote')}</p>
                    </div>
                    <div className="panel p-5">
                      <BlockHead micro="SOURCE PAGES" title={t('fil.original.title')} />
                      <div className="mt-3"><OriginalPane href={originalHref} note={t('fil.original.note')} openLabel={t('fil.original.open')} /></div>
                    </div>
                  </div>
                </>
              )}

              <ReportTab
                reportMd={run.reportMd}
                stockName={run.companyName}
                generatedAt={run.createdAt}
                methodLabel={run.mode === 'current_evidence' ? t('fil.mode.current_evidence') : t('fil.mode.single_model')}
                sourceLabel={t('fil.original.note')}
                downloadUrl={`/api/filings?action=export&id=${run.id}&format=md`}
              />
            </section>
          )}
        </div>
      </div>
    </WorkbenchShell>
  )
}

/** 已保存材料行（来源与报告样式一致，失败报告 rejected 边框区分） */
function MaterialRow({ item, tag, failed = false, disabled, onReopen }: { item: Item; tag: string; failed?: boolean; disabled: boolean; onReopen: () => void }) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      data-filing-id={item.id}
      disabled={disabled}
      onClick={onReopen}
      className={cn(
        'block w-full rounded-md border p-3 text-start text-xs transition-colors hover:border-ring/40 hover:bg-accent',
        failed ? 'border-rejected/40' : 'border-border',
      )}
    >
      <span className="font-medium">{item.stockName} · {tag}</span>
      <span className="mt-1 block text-muted-foreground">
        {item.currentStepLabel === 'current_evidence' ? t('fil.modeShort.current_evidence') : item.currentStepLabel === 'single_model' ? t('fil.modeShort.single_model') : t('fil.saved.pdfTag')}
        {' · '}
        <span className="num">{new Date(item.createdAt).toLocaleString('zh-CN')}</span>
      </span>
      <span className="mt-1 block truncate text-muted-foreground">{item.query}</span>
      <span className="num mt-1 block break-all text-xs text-muted-foreground">{item.id}</span>
    </button>
  )
}

/** 五个核验分组区块（§5.4 第 7 条） */
function VerifyGroups({ run, doc }: { run: FilingRun; doc: FilingDocument | null }) {
  const { t } = useI18n()
  const verified = run.mode === 'current_evidence'
  const factChecks = run.review?.checks.filter(c => c.kind === 'fact') ?? []
  const calcChecks = run.review?.checks.filter(c => c.kind === 'calculation') ?? []
  const facts = verified
    ? run.adoptedReport?.facts ?? run.review?.acceptedFacts ?? []
    : run.draft?.facts ?? []
  const calcs = verified ? run.adoptedReport?.calculations ?? [] : run.draft?.calculations ?? []
  const gaps = verified ? run.adoptedReport?.coverage.missing ?? [] : run.draft?.limitations ?? []
  const gapsUnverified = !verified

  return (
    <>
      {/* 分组一：事实 */}
      <div className="panel overflow-hidden p-5">
        <BlockHead
          micro="GROUP 1 · FACTS"
          title={verified ? t('fil.v.factsTitle') : t('fil.v.factsTitleUnverified')}
          right={verified ? <CountBadge passed={facts.length} /> : undefined}
        />
        <div className="nice-scroll mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-start">
                <th className="px-3 py-2 text-start text-xs font-medium text-muted-foreground">{t('fil.tbl.metric')}</th>
                <th className="px-3 py-2 text-start text-xs font-medium text-muted-foreground">{t('fil.tbl.period')}</th>
                <th className="px-3 py-2 text-start text-xs font-medium text-muted-foreground">{t('fil.tbl.scope')}</th>
                <th className="px-3 py-2 text-end text-xs font-medium text-muted-foreground">{t('fil.tbl.value')}</th>
                <th className="px-3 py-2 text-start text-xs font-medium text-muted-foreground">{t('fil.tbl.unit')}</th>
                <th className="px-3 py-2 text-start text-xs font-medium text-muted-foreground">{t('fil.tbl.currency')}</th>
                <th className="px-3 py-2 text-start text-xs font-medium text-muted-foreground">{t('fil.tbl.source')}</th>
              </tr>
            </thead>
            <tbody>
              {facts.map((f, i) => {
                const originalPage = Number(f.sourceId.split(':p')[1])
                const pdfIndex = doc ? sourcePageIndex(doc.pages, doc.sha256, f.sourceId) : -1
                const declaredOriginal = doc?.mappingDeclared && Number.isFinite(originalPage) ? String(originalPage) : null
                return (
                  <tr key={i} className="border-b border-border/60 transition-colors last:border-b-0 hover:bg-accent/30">
                    <td className="px-3 py-2">{f.label}</td>
                    <td className="px-3 py-2">{f.period ?? f.year}</td>
                    <td className="px-3 py-2">{f.scope === 'consolidated' ? t('fil.scope.consolidated') : t('fil.scope.parent')}</td>
                    <td className="num whitespace-nowrap px-3 py-2 text-end">{f.value}</td>
                    <td className="px-3 py-2">{f.unit}</td>
                    <td className="px-3 py-2">{verified && 'currency' in f ? String(f.currency ?? t('fil.currency.unknown')) : t('fil.currency.pending')}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {pdfIndex >= 0 && doc ? (
                        <a className="text-primary underline" target="_blank" rel="noopener noreferrer" href={`/api/filings?action=source&id=${doc.id}#page=${pdfIndex + 1}`}>
                          {declaredOriginal
                            ? t('fil.src.pageLink', { uploaded: pdfIndex + 1, original: declaredOriginal })
                            : t('fil.src.pageLinkUndeclared', { uploaded: pdfIndex + 1 })}
                        </a>
                      ) : (
                        <span className="text-pending">{t('fil.src.pending')}</span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {facts.length === 0 && (
                <tr><td colSpan={7} className="px-3 py-4 text-center text-xs text-muted-foreground">{t('fil.v.empty')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 分组二：派生值 */}
      <div className="panel p-5">
        <BlockHead micro="GROUP 2 · DERIVED VALUES" title={t('fil.v.derived')} right={verified ? <CountBadge passed={calcs.length} /> : undefined} />
        <div className="nice-scroll mt-3 max-h-72 space-y-2 overflow-y-auto">
          {calcs.length === 0 && <p className="text-xs text-muted-foreground">{t('fil.calc.empty')}</p>}
          {calcs.map((c, i) => (
            <div key={i} className="rounded-md border border-border p-3 text-xs leading-5">
              <p className="font-medium">{c.label}</p>
              <p className="num mt-1">{c.value} {c.unit}</p>
              {c.operands.map(op => {
                const f = facts[op]
                return f ? <p key={op} className="mt-0.5 text-muted-foreground">{t('fil.calc.inputRef', { index: op, label: f.label })}</p> : null
              })}
            </div>
          ))}
        </div>
      </div>

      {/* 分组三 / 四：引用检查、复算检查 */}
      {verified ? (
        <>
          <CheckGroup micro="GROUP 3 · CITATION CHECK" title={t('fil.v.citation')} desc={t('fil.v.citationDesc')} checks={factChecks} />
          <CheckGroup micro="GROUP 4 · RECALCULATION CHECK" title={t('fil.v.recalc')} desc={t('fil.v.recalcDesc')} checks={calcChecks} />
        </>
      ) : (
        <div className="panel p-5">
          <BlockHead micro="GROUP 3-4 · NOT PERFORMED" title={`${t('fil.v.citation')} / ${t('fil.v.recalc')}`} />
          <p className="mt-3 flex items-start gap-2 rounded-md border border-pending/40 bg-pending/10 px-3 py-2 text-xs leading-5 text-pending">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t('fil.v.unverifiedNote')}
          </p>
        </div>
      )}

      {/* 分组五：未覆盖问题 */}
      <div className="panel p-5">
        <BlockHead micro="GROUP 5 · UNCOVERED" title={t('fil.v.gaps')} right={<CountBadge blocked={gaps.length} />} />
        <p className="mt-2 text-xs text-muted-foreground">{t('fil.v.gapsDesc')}</p>
        <div className="nice-scroll mt-2 max-h-56 space-y-1.5 overflow-y-auto">
          {gaps.length === 0 && <p className="text-xs text-muted-foreground">{t('fil.v.empty')}</p>}
          {gaps.map((g, i) => (
            <p key={i} className={cn('rounded-md border border-border px-3 py-2 text-xs leading-5', gapsUnverified ? 'text-muted-foreground' : 'text-pending')}>· {g}</p>
          ))}
        </div>
      </div>
    </>
  )
}

/** 引用 / 复算检查分组：逐项通过 / 拦截与原因（双通道，不只靠颜色） */
function CheckGroup({ micro, title, desc, checks }: { micro: string; title: string; desc: string; checks: { index: number; ok: boolean; reason: string; code?: string }[] }) {
  const { t } = useI18n()
  const passed = checks.filter(c => c.ok).length
  const blocked = checks.length - passed
  return (
    <div className="panel p-5">
      <BlockHead micro={micro} title={title} right={<CountBadge passed={passed} blocked={blocked} />} />
      <p className="mt-2 text-xs text-muted-foreground">{desc}</p>
      <div className="nice-scroll mt-3 max-h-56 space-y-2 overflow-y-auto">
        {checks.length === 0 && <p className="text-xs text-muted-foreground">{t('fil.v.empty')}</p>}
        {checks.map(c => (
          <p key={c.index} className={cn('flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-5', c.ok ? 'border-verified/40 bg-verified/10 text-verified' : 'border-rejected/40 bg-rejected/10 text-rejected')}>
            <span aria-hidden className={cn('led mt-1.5', c.ok ? 'text-verified' : 'text-rejected')} />
            <span className="num shrink-0">#{c.index}</span>
            <span className="min-w-0">{c.ok ? c.reason : `${c.reason}`}</span>
          </p>
        ))}
      </div>
    </div>
  )
}

function SummaryList({ lines, emptyLabel }: { lines: string[]; emptyLabel: string }) {
  if (lines.length === 0) return <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">{emptyLabel}</p>
  return (
    <ul className="space-y-2">
      {lines.map((line, i) => (
        <li key={i} className="flex items-start gap-2 text-sm leading-6 text-tsec">
          <span aria-hidden className="led mt-2.5 text-primary" />
          <span className="min-w-0">{line}</span>
        </li>
      ))}
    </ul>
  )
}

function OriginalPane({ href, note, openLabel }: { href: string; note: string; openLabel: string }) {
  return (
    <div className="space-y-2">
      <p className="text-xs leading-5 text-muted-foreground">{note}</p>
      <iframe
        src={`${href}#toolbar=0`}
        title={openLabel}
        className="h-80 w-full rounded-md border border-border bg-background"
        loading="lazy"
      />
      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 text-sm leading-[2.75rem] text-primary underline">{openLabel}</a>
    </div>
  )
}
