'use client'

// ============================================================
// Catlas V6 · 独立工作区视图（V2 设计包 IA：首页之外的三个独立页面）
// - CommitteeView：投委会研究（指标卡 + 状态页签 + 研究议题卡片网格）
// - ArchiveView：研究档案（正式成果：搜索、类型/公司筛选、行式列表）
// - ArchivedChatsView：已归档对话（侧栏收起的会话，可恢复/打开/删除）
// 数据源：/api/research 会话列表 + QA 本地归档会话；不含演示数据。
// ============================================================

import { useEffect, useMemo, useState } from 'react'
import {
  ChevronRight,
  FileText,
  Inbox,
  MessagesSquare,
  Microscope,
  Plus,
  Search,
  SearchCheck,
  Trash2,
} from 'lucide-react'
import { relTime } from '@/lib/client-utils'
import type { OpenSessionFn, GroupSessionLite } from '@/lib/client-utils'
import type { SessionListItem } from '@/lib/types'
import {
  listQAChats,
  subscribeQAChats,
  upsertQAChat,
  deleteQAChat,
  updateSessionUi,
  getSessionUiMap,
  subscribeSessionUi,
  removeSessionUi,
  type QAChatMeta,
} from '@/lib/client/qa-chats'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'

/** 会话列表拉取（三个视图共用；失败静默为空） */
function useSessionList(refreshKey: number, limit = 60) {
  const [items, setItems] = useState<SessionListItem[]>([])
  useEffect(() => {
    let cancelled = false
    fetch(`/api/research?limit=${limit}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { sessions?: SessionListItem[] } | null) => {
        if (!cancelled) setItems(Array.isArray(d?.sessions) ? d.sessions : [])
      })
      .catch(() => {
        if (!cancelled) setItems([])
      })
    // 删除会话后由侧栏/会话菜单广播刷新
    const onChange = () => {
      fetch(`/api/research?limit=${limit}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { sessions?: SessionListItem[] } | null) => {
          if (!cancelled) setItems(Array.isArray(d?.sessions) ? d.sessions : [])
        })
        .catch(() => undefined)
    }
    window.addEventListener('mm:research-list-changed', onChange)
    return () => {
      cancelled = true
      window.removeEventListener('mm:research-list-changed', onChange)
    }
  }, [refreshKey, limit])
  return items
}

/** 页头（原型 .page-top / .page-heading：eyebrow + 衬线标题 + 副标题） */
function PageHeading({
  eyebrow,
  title,
  subtitle,
  end,
}: {
  eyebrow: string
  title: string
  subtitle: string
  end?: React.ReactNode
}) {
  return (
    <div className="mb-7 mt-5 flex flex-wrap items-start justify-between gap-6">
      <div className="max-w-[620px]">
        <p className="eyebrow text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">{eyebrow}</p>
        <h1 className="font-display mt-2.5 mb-2 text-[clamp(26px,2.6vw,34px)] font-semibold leading-[1.25] tracking-[0.01em] text-foreground">
          {title}
        </h1>
        <p className="text-[13px] leading-6 text-muted-foreground">{subtitle}</p>
      </div>
      {end}
    </div>
  )
}

const TERMINAL = new Set(['completed', 'failed'])

/** 删除研究议题的共用状态与动作（投委会研究 / 研究档案两个视图复用） */
function useSessionDelete(t: (key: AllKey, params?: Record<string, string | number>) => string) {
  const { toast } = useToast()
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null)
  const [deleting, setDeleting] = useState(false)

  const confirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/research/${deleteTarget.id}`, { method: 'DELETE' })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) throw new Error(data?.error ?? `${res.status}`)
      removeSessionUi(deleteTarget.id)
      window.dispatchEvent(new Event('mm:research-list-changed'))
      toast({ title: t('rail.history.deleted') })
      setDeleteTarget(null)
    } catch (e) {
      toast({
        title: t('rail.history.deleteFailed', { reason: e instanceof Error ? e.message : String(e) }),
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const deleteDialog = (
    <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
      <AlertDialogContent className="max-w-[440px] rounded-2xl p-6">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">{t('rail.history.delete')}</AlertDialogTitle>
          <AlertDialogDescription>
            {deleteTarget ? t('rail.history.deleteConfirm', { name: deleteTarget.title }) : ''}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="h-9 rounded-[9px] border-border bg-secondary text-foreground">
            {t('common.cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={(e) => {
              e.preventDefault()
              void confirmDelete()
            }}
            className="h-9 rounded-[9px] bg-destructive text-white hover:bg-destructive/90"
          >
            {t('common.delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )

  return { deleteTarget, setDeleteTarget, deleting, deleteDialog }
}

// ============================================================
// 投委会研究（V2 committee 页）
// ============================================================

type CommitteeFilter = 'all' | 'active' | 'review' | 'done'

export function CommitteeView({
  refreshKey,
  onNew,
  onOpenSession,
}: {
  refreshKey: number
  onNew: () => void
  onOpenSession: OpenSessionFn
}) {
  const { t } = useI18n()
  const items = useSessionList(refreshKey)
  const { setDeleteTarget, deleteDialog } = useSessionDelete(t)

  const activeCount = items.filter((s) => !TERMINAL.has(s.status)).length
  const reviewCount = items.filter((s) => s.status === 'completed' && s.reviewRequired).length
  const doneCount = items.filter((s) => s.status === 'completed' && !s.reviewRequired).length
  const [filter, setFilter] = useState<CommitteeFilter>('all')

  const filtered = useMemo(() => {
    if (filter === 'active') return items.filter((s) => !TERMINAL.has(s.status))
    if (filter === 'review') return items.filter((s) => s.status === 'completed' && s.reviewRequired)
    if (filter === 'done') return items.filter((s) => s.status === 'completed' && !s.reviewRequired)
    return items
  }, [items, filter])

  const tagFor = (s: SessionListItem): { label: string; cls: string } => {
    if (s.status === 'completed' && s.reviewRequired)
      return { label: t('status.reviewRequired'), cls: 'bg-[color-mix(in_oklab,var(--pending)_16%,transparent)] text-pending' }
    if (s.status === 'completed') return { label: t('status.completed'), cls: 'bg-[color-mix(in_oklab,var(--verified)_16%,transparent)] text-verified' }
    if (s.status === 'failed') return { label: t('status.failed'), cls: 'bg-[color-mix(in_oklab,var(--rejected)_16%,transparent)] text-rejected' }
    return { label: t('status.inProgress'), cls: 'bg-accent-faint text-primary' }
  }

  const tabs: { id: CommitteeFilter; label: string }[] = [
    { id: 'all', label: t('committee.tabAll') },
    { id: 'active', label: t('committee.tabActive') },
    { id: 'review', label: t('committee.tabReview') },
    { id: 'done', label: t('committee.tabDone') },
  ]

  return (
    <div className="mx-auto w-full max-w-[1110px] px-4 pb-24 pt-2 min-[1100px]:px-11 sm:px-8">
      <PageHeading
        eyebrow={t('committee.eyebrow')}
        title={t('committee.title')}
        subtitle={t('committee.subtitle')}
        end={
          <Button
            type="button"
            onClick={onNew}
            className="primary-btn h-9 gap-2 rounded-[9px] bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="size-4" aria-hidden />
            {t('committee.new')}
          </Button>
        }
      />

      {/* 指标卡（原型 .stat-grid / .stat） */}
      <div className="mb-8 grid grid-cols-1 gap-3 min-[640px]:grid-cols-3">
        {[
          { label: t('committee.metric.active'), sub: t('committee.metric.activeSub'), n: activeCount },
          { label: t('committee.metric.review'), sub: t('committee.metric.reviewSub'), n: reviewCount },
          { label: t('committee.metric.done'), sub: t('committee.metric.doneSub'), n: doneCount },
        ].map((st) => (
          <div key={st.label} className="rounded-[14px] border border-border bg-card px-[22px] py-[21px]">
            <p className="text-[11px] text-muted-foreground">{st.label}</p>
            <p className="num mt-1.5 font-display text-[28px] font-medium leading-8">{st.n}</p>
            <p className="mt-0.5 text-[11px] text-subtle">{st.sub}</p>
          </div>
        ))}
      </div>

      {/* 页签（原型 .toolbar / .tabs） */}
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-base font-bold">{t('committee.topicsTitle')}</h2>
        <div className="tabs flex items-center gap-1 rounded-[11px] bg-accent p-1" role="tablist" aria-label={t('committee.topicsTitle')}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={cn(
                'rounded-lg px-3.5 py-[7px] text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
                filter === tab.id
                  ? 'bg-card font-bold text-foreground shadow-[0_2px_5px_rgb(20_10_5/4%)]'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 研究议题卡片网格（原型 .research-grid / .research-card） */}
      {filtered.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          {t('committee.empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 min-[900px]:grid-cols-2">
          {filtered.map((s) => {
            const name = s.stockName ?? s.query
            const tag = tagFor(s)
            const group: GroupSessionLite[] = [{ id: s.id, stockName: s.stockName, stockCode: s.stockCode, status: s.status }]
            return (
              <div
                key={s.id}
                className="group relative flex min-h-[202px] flex-col rounded-[14px] border border-border bg-card p-[21px] shadow-[0_3px_12px_rgb(30_20_10/2%)] transition-colors hover:border-subtle"
              >
                <button
                  type="button"
                  onClick={() => onOpenSession(s.id, group, s.groupId ?? null)}
                  className="flex min-h-[160px] flex-1 flex-col gap-3 rounded-[10px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <span className="flex items-start justify-between gap-4 pe-[52px]">
                    <span className="min-w-0">
                      <span className="block truncate text-base font-bold">
                        <bdi>{name}</bdi>
                      </span>
                      <span className="mt-1 block text-[11px] text-subtle">
                        {s.stockCode ? `${s.stockCode} · ` : ''}
                        {relTime(s.createdAt)}
                      </span>
                    </span>
                    <span className={cn('tag shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium', tag.cls)}>{tag.label}</span>
                  </span>
                  <span className="flex-1 text-xs leading-[1.8] text-muted-foreground">
                    <span className="line-clamp-3">{s.query}</span>
                  </span>
                  {s.mode === 'deep' && (
                    <span className="flex items-center gap-1 text-[10px] font-semibold text-primary">
                      <Microscope className="size-3" aria-hidden />
                      {t('gen.mode.deep')}
                    </span>
                  )}
                  {!TERMINAL.has(s.status) && (
                    <span className="bar -mb-1 block h-1 overflow-hidden rounded-full bg-accent">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(4, s.progress)}%` }} />
                    </span>
                  )}
                  <span className="mt-1 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                      {t('common.viewReport')}
                      <ChevronRight className="size-3.5 rtl:-scale-x-100" aria-hidden />
                    </span>
                    <span className="num text-[10px] text-subtle">{relTime(s.createdAt)}</span>
                  </span>
                </button>
                {/* 随时删除研究议题（终态/进行中均可；二次确认） */}
                <button
                  type="button"
                  aria-label={t('rail.history.delete')}
                  title={t('rail.history.delete')}
                  onClick={() => setDeleteTarget({ id: s.id, title: name })}
                  className="absolute end-3.5 top-3.5 flex size-8 items-center justify-center rounded-lg text-subtle outline-none transition-colors hover:bg-accent hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {deleteDialog}
    </div>
  )
}

// ============================================================
// 研究档案（V2 archive 页：搜索 + 类型/公司筛选 + 行式列表）
// ============================================================

export function ArchiveView({
  refreshKey,
  onOpenSession,
}: {
  refreshKey: number
  onOpenSession: OpenSessionFn
}) {
  const { t } = useI18n()
  const items = useSessionList(refreshKey)
  const { setDeleteTarget, deleteDialog } = useSessionDelete(t)
  const [query, setQuery] = useState('')
  const [type, setType] = useState<'all' | 'standard' | 'deep'>('all')
  const [company, setCompany] = useState('all')

  // 研究档案只收录「已完成且有正式报告」的研究（知识沉淀口径；进行中/未产出报告的见投委会研究）
  const archiveItems = useMemo(() => items.filter((s) => s.status === 'completed' && s.hasReport), [items])

  const companies = useMemo(() => {
    const set = new Set<string>()
    for (const s of archiveItems) if (s.stockName) set.add(s.stockName)
    return [...set].slice(0, 20)
  }, [archiveItems])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return archiveItems.filter((s) => {
      if (type !== 'all' && s.mode !== type) return false
      if (company !== 'all' && s.stockName !== company) return false
      if (q) {
        const hay = `${s.query} ${s.stockName ?? ''} ${s.stockCode ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [archiveItems, query, type, company])

  return (
    <div className="mx-auto w-full max-w-[1110px] px-4 pb-24 pt-2 min-[1100px]:px-11 sm:px-8">
      <PageHeading eyebrow={t('archive.eyebrow')} title={t('archive.title')} subtitle={t('archive.subtitle')} />

      {/* 筛选栏（原型 .filterbar） */}
      <div className="mb-[17px] flex flex-wrap items-center gap-2.5 rounded-[13px] border border-border bg-card px-3.5 py-3">
        <label className="field flex h-[37px] min-w-0 flex-1 items-center gap-2.5 rounded-[9px] border border-border bg-background px-3 text-muted-foreground min-[640px]:max-w-[310px]">
          <Search className="size-4 shrink-0" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('archive.searchPlaceholder')}
            aria-label={t('archive.searchPlaceholder')}
            className="h-full w-full min-w-0 border-0 bg-transparent text-xs text-foreground outline-none placeholder:text-subtle"
          />
        </label>
        <select
          value={type}
          onChange={(e) => setType(e.target.value as 'all' | 'standard' | 'deep')}
          aria-label={t('archive.typeAll')}
          className="h-[37px] rounded-[9px] border border-border bg-background px-3 text-xs text-foreground outline-none"
        >
          <option value="all">{t('archive.typeAll')}</option>
          <option value="standard">{t('archive.typeStandard')}</option>
          <option value="deep">{t('archive.typeDeep')}</option>
        </select>
        <select
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          aria-label={t('archive.companyAll')}
          className="h-[37px] max-w-[180px] rounded-[9px] border border-border bg-background px-3 text-xs text-foreground outline-none"
        >
          <option value="all">{t('archive.companyAll')}</option>
          {companies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <span className="num ms-auto text-[11px] text-subtle">{t('archive.count', { count: filtered.length })}</span>
      </div>

      {archiveItems.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[14px] border border-dashed border-border px-6 py-12 text-center">
          <Inbox className="size-5 text-primary" aria-hidden />
          <p className="text-sm font-semibold">{t('archive.empty')}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          {t('archive.noMatch')}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-[14px] border border-border bg-card">
          {filtered.map((s) => {
            const name = s.stockName ?? s.query
            const group: GroupSessionLite[] = [{ id: s.id, stockName: s.stockName, stockCode: s.stockCode, status: s.status }]
            return (
              <li key={s.id} className="group relative">
                <button
                  type="button"
                  onClick={() => onOpenSession(s.id, group, s.groupId ?? null)}
                  className="flex w-full items-center gap-3.5 border-b border-border px-[18px] py-[17px] text-left outline-none transition-colors last:border-b-0 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60"
                >
                  <span
                    aria-hidden
                    className="flex size-[41px] shrink-0 items-center justify-center rounded-[11px] bg-accent text-primary"
                  >
                    <FileText className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-bold">
                      <bdi>{name}</bdi>
                    </span>
                    <span className="mt-1 block truncate text-[11px] text-muted-foreground">{s.query}</span>
                  </span>
                  <span className="hidden shrink-0 items-center gap-3 text-[11px] text-muted-foreground min-[760px]:flex">
                    <span className={cn('rounded-full px-2.5 py-1', s.mode === 'deep' ? 'bg-accent-faint text-primary' : 'bg-accent text-muted-foreground')}>
                      {s.mode === 'deep' ? t('gen.mode.deep') : t('gen.mode.standard')}
                    </span>
                    <span className="num">{relTime(s.createdAt)}</span>
                  </span>
                  <ChevronRight className="me-10 size-4 shrink-0 text-subtle rtl:-scale-x-100" aria-hidden />
                </button>
                {/* 随时删除档案条目（二次确认） */}
                <button
                  type="button"
                  aria-label={t('rail.history.delete')}
                  title={t('rail.history.delete')}
                  onClick={() => setDeleteTarget({ id: s.id, title: name })}
                  className="absolute end-3.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-subtle outline-none transition-colors hover:bg-accent hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {deleteDialog}
    </div>
  )
}

// ============================================================
// 已归档对话（V2 chat-archive 页：QA 本地归档 + 研究会话归档 overlay）
// ============================================================

export function ArchivedChatsView({
  refreshKey,
  onOpenQAChat,
  onOpenSession,
}: {
  refreshKey: number
  onOpenQAChat: (chatId: string) => void
  onOpenSession: OpenSessionFn
}) {
  const { t } = useI18n()
  const { toast } = useToast()
  const items = useSessionList(refreshKey)
  const [qaChats, setQaChats] = useState<QAChatMeta[]>([])
  const [uiMap, setUiMap] = useState<Record<string, { archivedAt?: string | null; title?: string; pinned?: boolean; mode?: string }>>({})
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'qa' | 'session'; id: string; title: string } | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    const sync = () => {
      setQaChats(listQAChats())
      setUiMap(getSessionUiMap())
    }
    sync()
    const unsubQA = subscribeQAChats(sync)
    const unsubUI = subscribeSessionUi(sync)
    return () => {
      unsubQA()
      unsubUI()
    }
  }, [refreshKey])

  const archivedQA = qaChats.filter((c) => c.archivedAt)
  const archivedSessions = items.filter((s) => !!uiMap[s.id]?.archivedAt)
  const total = archivedQA.length + archivedSessions.length

  const restore = (entry: { kind: 'qa' | 'session'; id: string; chat?: QAChatMeta }) => {
    if (entry.kind === 'qa' && entry.chat) {
      upsertQAChat({ ...entry.chat, archivedAt: null })
    } else {
      updateSessionUi(entry.id, { archivedAt: null })
    }
    toast({ title: t('rail.history.restoredToast') })
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    if (deleteTarget.kind === 'qa') {
      deleteQAChat(deleteTarget.id)
      removeSessionUi(`qa:${deleteTarget.id}`)
      toast({ title: t('rail.history.deleted') })
      setDeleteTarget(null)
      return
    }
    setDeleting(true)
    try {
      const res = await fetch(`/api/research/${deleteTarget.id}`, { method: 'DELETE' })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) throw new Error(data?.error ?? `${res.status}`)
      removeSessionUi(deleteTarget.id)
      window.dispatchEvent(new Event('mm:research-list-changed'))
      toast({ title: t('rail.history.deleted') })
      setDeleteTarget(null)
    } catch (e) {
      toast({
        title: t('rail.history.deleteFailed', { reason: e instanceof Error ? e.message : String(e) }),
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-[900px] px-4 pb-24 pt-2 min-[1100px]:px-11 sm:px-8">
      <PageHeading
        eyebrow={t('chatArchive.eyebrow')}
        title={t('chatArchive.title')}
        subtitle={t('chatArchive.subtitle')}
        end={<span className="tag rounded-full bg-accent px-2.5 py-1 text-[11px] text-muted-foreground">{t('rail.chatArchive.count', { count: total })}</span>}
      />

      <p className="mb-[18px] rounded-[10px] bg-secondary px-4 py-3 text-xs leading-6 text-muted-foreground">
        {t('chatArchive.explainer')}
      </p>

      {total === 0 ? (
        <div className="flex flex-col items-center gap-2.5 px-[18px] py-[52px] text-center">
          <Inbox className="size-6 text-primary" aria-hidden />
          <h3 className="mt-2 text-[15px] font-semibold">{t('chatArchive.emptyTitle')}</h3>
          <p className="max-w-[340px] text-xs leading-5 text-muted-foreground">{t('chatArchive.emptyDesc')}</p>
        </div>
      ) : (
        <ul className="overflow-hidden rounded-[15px] border border-border bg-card">
          {archivedQA.map((c) => (
            <li key={c.id} className="flex items-center gap-2.5 border-b border-border px-4 py-3 last:border-b-0">
              <button
                type="button"
                onClick={() => onOpenQAChat(c.id)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <span
                  aria-hidden
                  className="flex size-[35px] shrink-0 items-center justify-center rounded-[9px] bg-accent text-primary"
                >
                  <MessagesSquare className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold">
                    <bdi>{c.title}</bdi>
                  </span>
                  <span className="mt-1 block text-[10px] text-subtle">
                    {t('gen.mode.qa')} · {relTime(c.updatedAt)}
                  </span>
                </span>
              </button>
              <span className="flex shrink-0 items-center gap-1.5">
                <Button variant="ghost" size="sm" className="h-8 rounded-lg px-2.5 text-[11px]" onClick={() => restore({ kind: 'qa', id: c.id, chat: c })}>
                  {t('chatArchive.restore')}
                </Button>
                <Button variant="ghost" size="sm" className="h-8 rounded-lg px-2.5 text-[11px] text-destructive hover:text-destructive" onClick={() => setDeleteTarget({ kind: 'qa', id: c.id, title: c.title })}>
                  {t('common.delete')}
                </Button>
              </span>
            </li>
          ))}
          {archivedSessions.map((s) => {
            const name = uiMap[s.id]?.title ?? s.stockName ?? s.query
            const group: GroupSessionLite[] = [{ id: s.id, stockName: s.stockName, stockCode: s.stockCode, status: s.status }]
            return (
              <li key={s.id} className="flex items-center gap-2.5 border-b border-border px-4 py-3 last:border-b-0">
                <button
                  type="button"
                  onClick={() => onOpenSession(s.id, group, s.groupId ?? null)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <span
                    aria-hidden
                    className="flex size-[35px] shrink-0 items-center justify-center rounded-[9px] bg-accent text-primary"
                  >
                    {s.mode === 'deep' ? <Microscope className="size-4" aria-hidden /> : <SearchCheck className="size-4" aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold">
                      <bdi>{name}</bdi>
                    </span>
                    <span className="mt-1 block text-[10px] text-subtle">
                      {s.mode === 'deep' ? t('gen.mode.deep') : t('gen.mode.standard')} · {relTime(s.createdAt)}
                    </span>
                  </span>
                </button>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg px-2.5 text-[11px]" onClick={() => { updateSessionUi(s.id, { archivedAt: null }); toast({ title: t('rail.history.restoredToast') }) }}>
                    {t('chatArchive.restore')}
                  </Button>
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg px-2.5 text-[11px] text-destructive hover:text-destructive" onClick={() => setDeleteTarget({ kind: 'session', id: s.id, title: name })}>
                    {t('common.delete')}
                  </Button>
                </span>
              </li>
            )
          })}
        </ul>
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <AlertDialogContent className="max-w-[440px] rounded-2xl p-6">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">{t('rail.history.delete')}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget ? t('rail.history.deleteConfirm', { name: deleteTarget.title }) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-9 rounded-[9px] border-border bg-secondary text-foreground">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault()
                void confirmDelete()
              }}
              className="h-9 rounded-[9px] bg-destructive text-white hover:bg-destructive/90"
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
