'use client'

// 研究报告 Tab — 文档阅读器美学：元信息头 + 状态声明块 + 锚点目录（当前章节高亮）+ 来源登记册 + Markdown 渲染 + 工具栏
// 可核查性（P0-03/P0-04/P1-05/§5.3.7）：
//   1. 元信息头新增 RUN ID（点击复制）/ 研究时点 research_as_of / 快照声明（缺省时整组隐藏，旧调用方零改动）
//   2. 目录 TOC：解析全部 `## ` 标题，锚点 id = toc-{序号}-{slug}，与自定义 h2 组件共用同一 slug 函数；
//      IntersectionObserver 监听正文 h2，当前章节在目录中高亮（aria-current）
//   3. 证据 ID 链接化：正文中的 record.id 替换为 #src-{slug} 站内锚点（保持 **粗体** 形式），点击平滑滚动
//   4. 来源登记册：按 kind 分组的血缘卡片（数据类型 / 核验状态 / 时效 / 原始来源外链），置于附录之前
//   5. 状态声明块（导出/打印头部）：发布状态徽章 + 数据来源 + 时间口径 + 单位与币种 + 局限说明
//   6. 长表格：.report-md 内 table 包一层 overflow 容器（横向 + 纵向滚动，max-h 限高），thead sticky 固定表头
// 元信息头、状态声明块与登记册均位于 .print-report 文档卡内，随打印输出；excerpt 列表打印时截断（print:hidden）。

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy, Download, FileText, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useI18n, type I18nContextValue } from '@/lib/i18n/provider'
import { useToast } from '@/hooks/use-toast'
import { TerminalWait, fmtDateTime } from '@/components/research/bits'
import { PublishStatusBadge } from '@/components/ui/status-badge'
import { cn } from '@/lib/utils'
import { fetchReportMarkdown } from '@/lib/research/report-download'
import { Skeleton } from '@/components/ui/skeleton'
import { safeSourceUrl, type EvidenceRecord } from '@/lib/research-evidence/engine'

interface ReportTabProps {
  reportMd: string | null
  stockName: string | null
  generatedAt?: string | null
  audited?: boolean
  ended?: boolean
  downloadUrl?: string
  methodLabel?: string
  sourceLabel?: string
  /** 来源登记册数据（session.meta.audit.records）；缺省/为空时不渲染登记册、不做证据 ID 链接化 */
  records?: EvidenceRecord[]
  /** run_id / snapshot_id；与 researchAsOf 均缺省时，快照元信息组整体隐藏 */
  runId?: string | null
  /** research_as_of 研究时点；缺省显示「—」 */
  researchAsOf?: string | null
  /** 结论发布状态（detail.decision.publicationStatus）；缺省时状态声明块如实标注「未提供」，不猜测 */
  publicationStatus?: 'PUBLISHED' | 'REVIEW_REQUIRED' | null
}

// ============================================================
// 锚点 slug：同一文本 → 同一 id（TOC 解析与自定义 h2 共用）
// ============================================================
const evidenceSlugOf = (id: string) => id.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]+/g, '-')

const headingSlugOf = (text: string) => {
  const s = text
    .replace(/[*_`]/g, '') // 去掉行内强调记号，使原始 md 文本与渲染后文本同 slug
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return s || 'section'
}

interface TocEntry { id: string; text: string }

function parseToc(md: string | null): TocEntry[] {
  if (!md) return []
  const entries: TocEntry[] = []
  const re = /^##[ \t]+(.+?)[ \t]*$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(md)) !== null) {
    const text = m[1].replace(/[*_`]/g, '').trim()
    if (!text) continue
    entries.push({ id: `toc-${entries.length + 1}-${headingSlugOf(text)}`, text })
  }
  return entries
}

/** 平滑滚动到锚点；尊重 prefers-reduced-motion；附录锚点在 details 内时先展开 */
function jumpToAnchor(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  const container = el.closest('details')
  if (container && !container.open) container.open = true
  const reduced = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
}

// ============================================================
// 证据 ID 链接化：把正文中的已知 record.id 替换为 #src-{slug} 链接
// 按 id 长度降序构造单遍 alternation，避免前缀误伤；**粗体**形式保持粗体在内
// ============================================================
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function linkifyEvidenceIds(md: string, records: EvidenceRecord[]): string {
  const ids = Array.from(new Set(records.map(r => r.id).filter(Boolean)))
  if (ids.length === 0) return md
  ids.sort((a, b) => b.length - a.length)
  const alt = ids.map(escapeRegExp).join('|')
  const re = new RegExp(`\\*\\*(${alt})\\*\\*|(${alt})`, 'g')
  return md.replace(re, (match, boldId: string | undefined, plainId: string | undefined) => {
    const id = boldId ?? plainId
    if (!id) return match
    const target = `#src-${evidenceSlugOf(id)}`
    return boldId ? `[**${id}**](${target})` : `[${id}](${target})`
  })
}

// ============================================================
// Markdown 渲染：自定义 h2（锚点 id）+ a（站内锚点拦截、外链新窗口）
// 表格：外层 overflow 容器（横/纵滚动，max-h 限高）+ sticky 表头（§5.3.7）
// ============================================================
function nodeToText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(child => nodeToText(child as ReactNode)).join('')
  if (typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: ReactNode } }).props
    return nodeToText(props?.children)
  }
  return ''
}

function buildBaseComponents(t: I18nContextValue['t']): Components {
  return {
    img: ({ alt }) => <span>{t('rpt.imgDisabled', { alt: alt ?? t('rpt.imgUnnamed') })}</span>,
    table: ({ children, ...props }) => (
      <div className="report-table nice-scroll max-h-[32rem] max-w-full overflow-auto print:max-h-none">
        <table {...props}>{children}</table>
      </div>
    ),
    thead: ({ children, ...props }) => (
      <thead {...props} className="sticky top-0 z-10 bg-muted">
        {children}
      </thead>
    ),
  }
}

function buildReportComponents(h2Counter?: { n: number } | null, t?: I18nContextValue['t']): Components {
  const components: Components = {
    ...(t ? buildBaseComponents(t) : {}),
    a: ({ node, children, href, ...rest }) => {
      if (typeof href === 'string' && href.startsWith('#')) {
        // 站内锚点：拦截整页跳转，改为展开 details（如需）+ 平滑滚动
        return (
          <a
            {...rest}
            href={href}
            onClick={(event) => {
              event.preventDefault()
              jumpToAnchor(href.slice(1))
            }}
          >
            {children}
          </a>
        )
      }
      if (typeof href === 'string' && /^https?:\/\//i.test(href)) {
        return (
          <a {...rest} href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        )
      }
      return <a {...rest} href={href}>{children}</a>
    },
  }
  if (h2Counter) {
    const counter = h2Counter
    components.h2 = ({ children }) => {
      counter.n += 1
      const text = nodeToText(children).trim()
      return (
        <h2 id={`toc-${counter.n}-${headingSlugOf(text)}`} className="scroll-mt-20">
          {children}
        </h2>
      )
    }
  }
  return components
}

function ReportMarkdown({ children, numberedH2 = false, h2Start = 0 }: { children: string; numberedH2?: boolean; h2Start?: number }) {
  const { t } = useI18n()
  const h2Counter = numberedH2 ? { n: h2Start } : null
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={buildReportComponents(h2Counter, t)}>
      {children}
    </ReactMarkdown>
  )
}

// ============================================================
// 元信息格
// ============================================================
function MetaCell({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <span className="micro-label">{label}</span>
      <p className={cn('mt-1 truncate text-[13px] font-semibold text-foreground/90', mono && 'num')} title={value}>
        {value}
      </p>
    </div>
  )
}

/** RUN ID 格：mono 读数 + 点击复制（成功 text-success 短暂反馈；after 扩热区至 ≥44px 触控） */
function RunIdCell({ runId, label, ariaLabel }: { runId?: string | null; label: string; ariaLabel: string }) {
  const [copied, setCopied] = useState(false)
  if (!runId) return <MetaCell label={label} value="—" />
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(runId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // 剪贴板不可用时静默失败：run id 本身完整可见，仍可手动选择复制
    }
  }
  return (
    <div className="min-w-0">
      <span className="micro-label">{label}</span>
      <div className="mt-1 flex min-w-0 items-center gap-1">
        <p className="num min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground/90" title={runId}>
          {runId}
        </p>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={ariaLabel}
          className={cn(
            'no-print relative inline-flex size-5 shrink-0 items-center justify-center rounded transition-colors',
            'after:absolute after:-inset-3 after:content-[""]',
            copied ? 'text-success' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        </button>
      </div>
    </div>
  )
}

// ============================================================
// 状态声明块（§5.3.7 导出保留状态、来源、时间、单位和局限）
// 发布状态徽章 + 数据来源 + 时间口径 + 单位与币种 + 局限说明；随打印输出
// ============================================================
function StatusStatement({
  publicationStatus,
  recordsCount,
  audited,
  researchAsOf,
  generatedAt,
  units,
}: {
  publicationStatus?: 'PUBLISHED' | 'REVIEW_REQUIRED' | null
  recordsCount: number
  audited: boolean
  researchAsOf?: string | null
  generatedAt?: string | null
  units: string[]
}) {
  const { t } = useI18n()
  const cells: { label: string; node: ReactNode }[] = [
    {
      label: t('rpt.declPublish'),
      node: publicationStatus ? (
        <PublishStatusBadge state={publicationStatus} />
      ) : (
        <span className="text-xs text-subtle">{t('ov.notProvided')}</span>
      ),
    },
    {
      label: t('rpt.declSource'),
      node: (
        <span className="text-xs leading-4 text-muted-foreground">
          {audited ? t('rpt.declSourceAudited', { count: recordsCount }) : t('rpt.declSourceLegacy')}
        </span>
      ),
    },
    {
      label: t('rpt.declTime'),
      node: (
        <span className="num text-xs leading-4 text-muted-foreground">
          {t('rpt.declTimeBody', { asOf: fmtDateTime(researchAsOf), generated: fmtDateTime(generatedAt) })}
        </span>
      ),
    },
    {
      label: t('rpt.declUnits'),
      node: units.length > 0 ? (
        <span className="num text-xs leading-4 text-muted-foreground [overflow-wrap:anywhere]">{units.join('、')}</span>
      ) : (
        <span className="text-xs text-subtle">{t('ov.notProvided')}</span>
      ),
    },
  ]
  return (
    <section aria-label={t('rpt.declTitle')} className="mb-6 rounded-lg border border-border/60 bg-muted/20 px-4 py-3">
      <span className="micro-label">{t('rpt.declTitle')}</span>
      <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {cells.map((c) => (
          <div key={c.label} className="min-w-0">
            <dt className="micro-label text-[11px] text-muted-foreground/70">{c.label}</dt>
            <dd className="mt-0.5 min-w-0">{c.node}</dd>
          </div>
        ))}
        <div className="min-w-0 sm:col-span-2">
          <dt className="micro-label text-[11px] text-muted-foreground/70">{t('rpt.declLimits')}</dt>
          <dd className="mt-0.5 text-xs leading-4 text-muted-foreground">{t('rpt.declLimitsBody')}</dd>
        </div>
      </dl>
    </section>
  )
}

// ============================================================
// 来源登记册 SOURCE REGISTRY：按 kind 分组的血缘卡片
// ============================================================
const KIND_ORDER = ['filing', 'quote', 'calculation', 'search', 'demo'] as const
type RecordKind = (typeof KIND_ORDER)[number]

/** P0-03 血缘映射：数据类型 chip（REAL / CALCULATED / UNVERIFIED / DEMO） */
const KIND_META: Record<RecordKind, { groupKey: 'rpt.kindFiling' | 'rpt.kindQuote' | 'rpt.kindCalc' | 'rpt.kindSearch' | 'rpt.kindDemo'; chipKey: 'rpt.chipRealChecked' | 'rpt.chipRealQuote' | 'rpt.chipCalculated' | 'rpt.chipUnverified' | 'rpt.chipDemo'; chipClass: string }> = {
  filing: { groupKey: 'rpt.kindFiling', chipKey: 'rpt.chipRealChecked', chipClass: 'text-verified border-verified/40 bg-verified/10' },
  quote: { groupKey: 'rpt.kindQuote', chipKey: 'rpt.chipRealQuote', chipClass: 'text-verified border-verified/40 bg-verified/10' },
  calculation: { groupKey: 'rpt.kindCalc', chipKey: 'rpt.chipCalculated', chipClass: 'text-pending border-pending/40 bg-pending/10' },
  search: { groupKey: 'rpt.kindSearch', chipKey: 'rpt.chipUnverified', chipClass: 'text-pending border-pending/40 bg-pending/10' },
  demo: { groupKey: 'rpt.kindDemo', chipKey: 'rpt.chipDemo', chipClass: 'text-rejected border-rejected/40 bg-rejected/10' },
}

const VERIFICATION_META: Record<EvidenceRecord['verification'], { key: 'rpt.verChecked' | 'rpt.verUnverified' | 'rpt.verDemo'; cls: string }> = {
  source_checked: { key: 'rpt.verChecked', cls: 'text-verified' },
  unverified: { key: 'rpt.verUnverified', cls: 'text-pending' },
  demo: { key: 'rpt.verDemo', cls: 'text-pending' },
}

const SCOPE_KEYS: Record<string, 'rpt.scopeConsolidated' | 'rpt.scopeParent' | 'rpt.scopeAttributable' | 'rpt.scopeSegment'> = {
  consolidated: 'rpt.scopeConsolidated',
  parent_company: 'rpt.scopeParent',
  parent_attributable: 'rpt.scopeAttributable',
  segment: 'rpt.scopeSegment',
}

const fmtValue = (value: number) => (Number.isFinite(value) ? value.toLocaleString('en-US') : '—')

function RegistryCard({ record: r }: { record: EvidenceRecord }) {
  const { t } = useI18n()
  const kind = KIND_META[r.kind]
  const ver = VERIFICATION_META[r.verification]
  const scopeKey = r.reportingScope ?? r.scope
  const scopeLabel = scopeKey ? t(SCOPE_KEYS[scopeKey]) : undefined
  const url = safeSourceUrl(r.sourceUrl)
  return (
    <article className="rounded border border-border/60 p-3 text-xs leading-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {/* 锚点目标：正文证据 ID 链接 #src-{slug} 跳到此处 */}
        <span
          id={`src-${evidenceSlugOf(r.id)}`}
          className="scroll-mt-20 num text-xs font-bold text-foreground"
          title={r.id}
        >
          {r.id}
        </span>
        <span className={cn('rounded border px-1.5 py-0.5 text-xs font-semibold', kind.chipClass)}>
          {t(kind.chipKey)}
        </span>
        <span className={cn('rounded border border-border/60 px-1.5 py-0.5 text-xs', ver.cls)}>
          {t(ver.key)}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-foreground/90">
        <span className="font-semibold">{r.label}</span>
        {r.value !== null && (
          <span className="num">
            {fmtValue(r.value)}
            {r.unit ? ` ${r.unit}` : ''}
            {r.currency ? ` · ${r.currency}` : ''}
          </span>
        )}
        <span>{t('rpt.regPeriod', { period: r.period || '—' })}</span>
        {scopeLabel && <span>{t('rpt.regScope', { scope: scopeLabel })}</span>}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
        <span>{t('rpt.regSource', { source: r.source || '—' })}</span>
        <span>
          {t('rpt.regLocator', { locator: r.locator || '—' })}
          {r.page != null ? ` · ${t('rpt.regPage', { page: r.page })}` : ''}
        </span>
        <span>{t('rpt.regPublished', { time: r.publishedAt ? fmtDateTime(r.publishedAt) : '—' })}</span>
        <span>{t('rpt.regCaptured', { time: fmtDateTime(r.capturedAt) })}</span>
        <span>{t('rpt.regValid', { time: r.validUntil ? fmtDateTime(r.validUntil) : '—' })}</span>
      </div>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="mt-1.5 inline-block min-h-11 text-primary underline underline-offset-4 hover:text-foreground"
        >
          {t('rpt.regOpenSource')}
        </a>
      )}
      {r.excerpt && (
        <p className="mt-1.5 border-s-2 border-border ps-2 text-xs text-muted-foreground line-clamp-2 print:hidden">
          {r.excerpt}
        </p>
      )}
    </article>
  )
}

function SourceRegistry({ records }: { records: EvidenceRecord[] }) {
  const { t } = useI18n()
  const groups = KIND_ORDER
    .map(kind => ({ kind, items: records.filter(r => r.kind === kind) }))
    .filter(group => group.items.length > 0)
  if (groups.length === 0) return null
  return (
    <section aria-label={t('rpt.registryTitle')} className="mt-8">
      <div className="panel-flat rounded-lg p-4 sm:p-5">
        <span className="micro-label">{t('rpt.registryTitle')}</span>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {t('rpt.registryNote')}
        </p>
        <div className="nice-scroll mt-4 max-h-[36rem] space-y-5 overflow-y-auto pe-1">
          {groups.map(({ kind, items }) => (
            <div key={kind}>
              <h3 className="micro-label text-foreground/70">{t(KIND_META[kind].groupKey)}</h3>
              <div className="mt-2 grid gap-2">
                {items.map((r, i) => (
                  <RegistryCard key={`${r.id}-${i}`} record={r} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

// ============================================================
// 主组件
// ============================================================
export function ReportTab({ reportMd, stockName, generatedAt, audited=false, ended=false, downloadUrl, methodLabel, sourceLabel, records, runId, researchAsOf, publicationStatus }: ReportTabProps) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [activeTocId, setActiveTocId] = useState<string | null>(null)
  const { toast } = useToast()
  // 附录切分：按「## 五、」章节标题匹配（不锁定完整标题文案，后端改措辞不致静默失效）
  const appendixAt = useMemo(() => (reportMd ? reportMd.search(/^## 五、/m) : -1), [reportMd])
  const mainReport = appendixAt >= 0 ? reportMd!.slice(0, appendixAt) : reportMd
  const appendix = appendixAt >= 0 ? reportMd!.slice(appendixAt) : null

  const hasRecords = !!records && records.length > 0
  const hasSnapshotMeta = !!(runId || researchAsOf)
  const toc = useMemo(() => parseToc(reportMd), [reportMd])
  const mainH2Count = useMemo(() => parseToc(mainReport).length, [mainReport])
  // 状态声明块：单位与币种从登记记录血缘推导（缺登记时不猜测）
  const units = useMemo(() => {
    if (!records || records.length === 0) return []
    const out: string[] = []
    for (const r of records) {
      const combo = [r.unit, r.currency].filter(Boolean).join(' · ')
      if (combo && !out.includes(combo)) out.push(combo)
    }
    return out
  }, [records])
  // 展示用：证据 ID 链接化（复制 / 下载仍用原始 reportMd，不污染导出内容）
  const linkify = (md: string) => (records && records.length > 0 ? linkifyEvidenceIds(md, records) : md)
  const linkedMain = mainReport ? linkify(mainReport) : ''
  const linkedAppendix = appendix ? linkify(appendix) : null

  // TOC 当前章节高亮：IntersectionObserver 监听正文 h2（§5.3.7）
  useEffect(() => {
    if (!reportMd || toc.length === 0) return
    const els = toc
      .map((e) => document.getElementById(e.id))
      .filter((el): el is HTMLElement => !!el)
    if (els.length === 0) return
    const hits = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) hits.add(en.target.id)
          else hits.delete(en.target.id)
        }
        setActiveTocId((prev) => {
          const first = toc.find((e) => hits.has(e.id))
          return first ? first.id : prev
        })
      },
      { rootMargin: '-72px 0px -55% 0px', threshold: [0, 0.2] },
    )
    els.forEach((el) => observer.observe(el))
    return () => {
      observer.disconnect()
      hits.clear()
    }
  }, [reportMd, toc])

  const copyReport = async () => {
    if (!reportMd) return
    try {
      await navigator.clipboard.writeText(reportMd)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
      toast({ title: t('rpt.copyOk') })
    } catch {
      toast({ title: t('rpt.copyFail'), description: t('rpt.copyFailDesc'), variant: 'destructive' })
    }
  }

  const downloadReport = async () => {
    if (!reportMd || downloading) return
    setDownloading(true)
    try {
      const markdown = downloadUrl ? await fetchReportMarkdown(downloadUrl) : reportMd
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = t('rpt.downloadFile', { name: stockName ?? 'research' })
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast({ title: t('rpt.downloadOk'), description: t('rpt.downloadFile', { name: stockName ?? 'research' }) })
    } catch (error) {
      toast({ title: t('rpt.downloadFail'), description: error instanceof Error ? error.message : t('rpt.copyFailDesc'), variant: 'destructive' })
    } finally { setDownloading(false) }
  }

  return (
    <div className="space-y-4">
      {/* 工具条：复制、下载 Markdown、打印 PDF 集中放置（§5.3.7） */}
      <div className="no-print panel-flat flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <p className="micro-label flex items-center gap-2">
          <FileText className="size-3.5 text-primary" aria-hidden />
          {t('rpt.title')}
        </p>
        <div className="flex gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="min-h-8 gap-1.5 border-border/70 bg-transparent text-xs"
            onClick={() => void copyReport()}
            disabled={!reportMd}
            aria-label={t('rpt.copyAria')}
          >
            {copied ? <Check className="size-3.5 text-success" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
            {t('rpt.copy')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-8 gap-1.5 border-border/70 bg-transparent text-xs"
            onClick={downloadReport}
            disabled={!reportMd || downloading}
            aria-label={t('rpt.downloadAria')}
          >
            <Download className="size-3.5" aria-hidden />
            {downloading ? t('rpt.downloading') : t('rpt.download')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-8 gap-1.5 border-border/70 bg-transparent text-xs"
            onClick={() => window.print()}
            disabled={!reportMd}
            aria-label={t('rpt.printAria')}
          >
            <Printer className="size-3.5" aria-hidden />
            {t('rpt.print')}
          </Button>
        </div>
      </div>

      {/* 文档正文 */}
      <div className="panel print-report mx-auto max-w-4xl px-6 py-8 sm:px-10 sm:py-10">
        {reportMd ? (
          <>
            {/* 报告元信息头 */}
            <div className="mb-6 grid gap-x-6 gap-y-3 border-b border-border/60 pb-5 sm:grid-cols-2 lg:grid-cols-4">
              <MetaCell label={t('rpt.metaSubject')} value={stockName ?? '—'} mono={false} />
              <MetaCell label={t('rpt.metaGenerated')} value={fmtDateTime(generatedAt)} />
              <MetaCell label={t('rpt.metaMethod')} value={methodLabel ?? (audited ? t('rpt.metaMethodAudited') : t('rpt.metaMethodLegacy'))} mono={false} />
              <MetaCell label={t('rpt.metaSources')} value={sourceLabel ?? (audited ? t('rpt.metaSourcesAudited') : t('rpt.metaSourcesLegacy'))} mono={false} />
              {hasSnapshotMeta && <RunIdCell runId={runId} label={t('rpt.metaRunId')} ariaLabel={t('rpt.metaRunIdAria')} />}
              {hasSnapshotMeta && <MetaCell label={t('rpt.metaResearchAsOf')} value={fmtDateTime(researchAsOf)} />}
              {hasSnapshotMeta && (
                <div className="sm:col-span-2 lg:col-span-2">
                  <span className="micro-label">{t('rpt.metaSnapshot')}</span>
                  <p className="mt-1 text-xs leading-4 text-muted-foreground">
                    {t('rpt.metaSnapshotNote')}
                  </p>
                </div>
              )}
            </div>

            {/* 状态声明块（§5.3.7）：发布状态徽章 + 数据来源 + 时间口径 + 单位与币种 + 局限说明，随打印输出 */}
            <StatusStatement
              publicationStatus={publicationStatus}
              recordsCount={records?.length ?? 0}
              audited={audited}
              researchAsOf={researchAsOf}
              generatedAt={generatedAt}
              units={units}
            />

            {/* 锚点目录：当前章节高亮（IntersectionObserver + aria-current） */}
            {toc.length > 0 && (
              <nav aria-label={t('rpt.tocAria')} className="mb-7">
                <span className="micro-label">{t('rpt.toc')}</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {toc.map((entry, i) => {
                    const active = entry.id === activeTocId
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => jumpToAnchor(entry.id)}
                        title={entry.text}
                        aria-current={active ? 'true' : undefined}
                        aria-label={active ? `${t('rpt.tocActive')} · ${entry.text}` : entry.text}
                        className={cn(
                          'relative max-w-[17rem] truncate rounded border px-2 py-1 text-left text-xs text-muted-foreground',
                          'transition-colors after:absolute after:-inset-x-1 after:-inset-y-2.5 after:content-[""]',
                          active
                            ? 'border-primary/70 bg-primary/10 font-semibold text-foreground'
                            : 'border-border/60 hover:border-primary/60 hover:text-foreground',
                        )}
                      >
                        <span className="num me-1 text-xs text-muted-foreground/70">{i + 1}</span>
                        {entry.text}
                      </button>
                    )
                  })}
                </div>
              </nav>
            )}

            <div className="report-md [overflow-wrap:anywhere]">
              <ReportMarkdown numberedH2>{linkedMain}</ReportMarkdown>
            </div>

            {/* 来源登记册：置于附录之前；records 为空时整块跳过 */}
            {hasRecords && records && <SourceRegistry records={records} />}

            {appendix && (
              <div className="report-md [overflow-wrap:anywhere]">
                <details className="no-print mt-6 border-t border-border pt-4">
                  <summary className="cursor-pointer text-sm font-medium">{t('rpt.appendixSummary')}</summary>
                  <div className="mt-4">
                    <ReportMarkdown numberedH2 h2Start={mainH2Count}>{linkedAppendix ?? ''}</ReportMarkdown>
                  </div>
                </details>
                {/* A print-only copy includes the appendix even when details is closed, including Ctrl+P. */}
                <div className="report-appendix-print"><ReportMarkdown>{appendix}</ReportMarkdown></div>
              </div>
            )}
          </>
        ) : ended ? (
          <p className="p-5 text-sm text-muted-foreground">{t('rpt.endedNoReport')}</p>
        ) : (
          <div className="space-y-4">
            <TerminalWait label={t('rpt.generating')} model={t('rpt.modelReport')} />
            <div className="space-y-3" aria-hidden>
              <Skeleton className="h-6 w-1/2 rounded" />
              <Skeleton className="h-3.5 w-full rounded" />
              <Skeleton className="h-3.5 w-11/12 rounded" />
              <Skeleton className="h-3.5 w-full rounded" />
              <Skeleton className="h-3.5 w-3/4 rounded" />
            </div>
            <p className="num flex items-center gap-1.5 pt-1 text-xs text-muted-foreground/70">
              {t('rpt.writing')}
              <span className="caret-blink inline-block h-3 w-[7px] bg-primary/70" aria-hidden />
            </p>
          </div>
        )}
      </div>

      <p className="micro-label no-print text-center">
        {t('rpt.reviewNote')}
      </p>
    </div>
  )
}
