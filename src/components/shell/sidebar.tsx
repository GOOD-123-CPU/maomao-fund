'use client'

// Catlas V6 · 侧边栏（V2 设计包对齐重构）
// 结构：品牌行（Catlas 星图方标 + Catlas + 折叠）→ 新建对话 / 搜索
//   → 工作空间（首页 / 投委会研究 / 研究档案）→ 专业工具（可折叠：全球指数监控 / 实时资讯 / 自选池 / 财报 / 预测 / 核对 / 组合 / 黑话）
//   → 对话历史 · 按研究模式（普通对话 / 标准研究 / 深度研究 三组独立折叠，每组只保留最重要 5 条）
//   → 已归档对话 → 研究项目（本地分组折叠）→ 底部账户行
// 会话菜单：重命名 / 置顶 / 调整分类 / 移入项目 / 归档 / 删除（二次确认）。
// - 普通对话 = QA 本地会话（mm.qa-chats）；标准/深度 = 服务端会话（meta.params.mode）
//   叠加本机 UI 偏好 overlay（mm.session-ui：改名/置顶/归档/分类），服务端事实不被覆盖。
// - 选中项：起始侧 3px 陶土竖线 + paper 底（原型 .nav-link.active）
// - 折叠态：图标列；≤768px 抽屉（焦点管理在 AppShell）

import { useMemo, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import {
  Archive,
  BookOpenText,
  Brain,
  ChartNoAxesCombined,
  ChartPie,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  FileChartColumnIncreasing,
  FolderPlus,
  Globe,
  House,
  Layers2,
  LogOut,
  MessagesSquare,
  Microscope,
  MoreHorizontal,
  Newspaper,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PinOff,
  Plus,
  Search,
  SearchCheck,
  Settings2,
  ShieldCheck,
  SquarePen,
  Star,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react'
import type { PipelineStatus } from '@/lib/types'
import type { OpenSessionFn } from '@/lib/client-utils'
import type { SessionListItem } from '@/lib/types'
import { BrandMark } from '@/components/brand-mark'
import { relTime } from '@/lib/client-utils'
import {
  listQAChats,
  subscribeQAChats,
  upsertQAChat,
  deleteQAChat,
  updateSessionUi,
  removeSessionUi,
  getSessionUiMap,
  subscribeSessionUi,
  type QAChatMeta,
  type SessionUiMode,
} from '@/lib/client/qa-chats'
import { useAuth } from '@/components/auth/auth-provider'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useGenPrefs } from '@/hooks/use-gen-prefs'
import { useI18n } from '@/lib/i18n/provider'
import type { AllKey } from '@/lib/i18n/strings'
import { cn } from '@/lib/utils'

/** 全局视图类型：首页/普通对话/研究详情/投委会研究/研究档案/已归档对话 + 三个工作台路由 */
export type AppView =
  | 'home'
  | 'qa'
  | 'research'
  | 'committee'
  | 'archive'
  | 'archived'
  | 'filings'
  | 'forecast'
  | 'evidence'

export interface SidebarRecentItem {
  id: string
  query: string
  stockName: string | null
  stockCode: string | null
  status: PipelineStatus
  intent: string
  groupId: string | null
  createdAt: string
  mode?: 'standard' | 'deep'
}

/** 任务执行轴 → 核心键（title 提示用纯文本） */
const STATUS_TEXT: Record<PipelineStatus, AllKey> = {
  queued: 'status.queued',
  planning: 'status.planning',
  collecting: 'status.collecting',
  analyzing: 'status.analyzing',
  debating: 'status.debating',
  risk_review: 'status.risk_review',
  voting: 'status.voting',
  decision: 'status.decision',
  report: 'status.report',
  completed: 'status.completed',
  failed: 'status.failed',
}

/** intent → 类型标签（i18n 化；未知 intent 原样返回） */
export function intentLabel(intent: string, t: (key: AllKey) => string): string {
  if (intent === 'comparison') return t('rail.intent.comparison')
  if (intent === 'single') return t('rail.intent.single')
  return intent
}

// ---------- 本地分组 / 固定常用（localStorage，仅本机保存） ----------

interface NavGroup {
  id: string
  name: string
  items: string[]
}

const GROUPS_KEY = 'mm.nav-groups'
const GROUPS_EVENT = 'mm:nav-groups-change'
const HISTORY_COLLAPSED_KEY = 'mm.history-collapsed'
const TOOLS_OPEN_KEY = 'mm.tools-open'
const PROJECTS_OPEN_KEY = 'mm.projects-open'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown, event = GROUPS_EVENT) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 隐私模式忽略 */
  }
  window.dispatchEvent(new Event(event))
}

let groupsCache: NavGroup[] | null = null

const EMPTY_GROUPS: NavGroup[] = []
const EMPTY_QA: QAChatMeta[] = []
const EMPTY_UI: Record<string, { title?: string; pinned?: boolean; archivedAt?: string | null; mode?: SessionUiMode }> = {}
const EMPTY_FLAGS: string[] = []

function subscribeGroups(callback: () => void) {
  const wrapped = () => {
    groupsCache = null
    callback()
  }
  window.addEventListener('storage', wrapped)
  window.addEventListener(GROUPS_EVENT, wrapped)
  return () => {
    window.removeEventListener('storage', wrapped)
    window.removeEventListener(GROUPS_EVENT, wrapped)
  }
}

function getGroups(): NavGroup[] {
  if (!groupsCache) groupsCache = readJson<NavGroup[]>(GROUPS_KEY, [])
  return groupsCache
}

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  } catch {
    /* 降级 */
  }
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

// ---------- 行组件 ----------

/** 工作空间导航行（原型 .nav-link：38px 高 + 起始侧 3px 激活竖线 + paper 底） */
function SideLink({
  icon: Icon,
  label,
  active,
  collapsed,
  onClick,
  hint,
}: {
  icon: LucideIcon
  label: string
  active?: boolean
  collapsed: boolean
  onClick: () => void
  hint?: string
}) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? (hint ?? label) : undefined}
      className={cn(
        'relative flex h-[38px] w-full items-center gap-3 rounded-[9px] px-3 text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring/60',
        collapsed && 'justify-center px-0',
        active
          ? 'bg-card font-bold text-foreground shadow-[0_2px_5px_rgb(38_29_20/4%)] before:absolute before:inset-y-[9px] before:start-0 before:h-5 before:w-[3px] before:rounded-e-full before:bg-primary before:content-[""]'
          : 'font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      <Icon className="size-4.5 shrink-0" strokeWidth={1.7} aria-hidden />
      <span className={cn('min-w-0 flex-1 truncate text-left', collapsed && 'sr-only')}>{label}</span>
      {!collapsed && active && <span className="sr-only">{t('nav.currentIndicator')}</span>}
    </button>
  )
}

function SectionLabel({ label, end, className }: { label: string; end?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between', className)}>
      <p className="group-label px-0">{label}</p>
      {end}
    </div>
  )
}

// ---------- 对话历史条目（QA 会话 / 研究会话统一形态） ----------

interface HistoryEntry {
  kind: 'qa' | 'session'
  id: string
  title: string
  meta: string
  pinned: boolean
  createdAt: string
  chat?: QAChatMeta
  session?: SidebarRecentItem
}

interface ModeGroupDef {
  id: SessionUiMode
  labelKey: string
  emptyKey: string
  icon: LucideIcon
}

const MODE_GROUPS: ModeGroupDef[] = [
  { id: 'chat', labelKey: 'rail.history.groupChat', emptyKey: 'rail.history.emptyChat', icon: MessagesSquare },
  { id: 'standard', labelKey: 'rail.history.groupStandard', emptyKey: 'rail.history.emptyResearch', icon: SearchCheck },
  { id: 'deep', labelKey: 'rail.history.groupDeep', emptyKey: 'rail.history.emptyResearch', icon: Microscope },
]

/** 每个模式分组最多展示的条数（置顶优先 + 最新在前，取最重要前 N 条；全量历史见「研究档案」） */
const HISTORY_PREVIEW = 5

export interface SidebarInnerProps {
  collapsed: boolean
  /** drawer = 移动端抽屉（始终展开内容） */
  variant?: 'rail' | 'drawer'
  onClose?: () => void
  recent: SidebarRecentItem[]
  loggedIn: boolean
  view: AppView
  onGoHome: () => void
  onGoComposer: () => void
  onGoCommittee: () => void
  onGoArchive: () => void
  onOpenArchived: () => void
  onOpenQAChat: (chatId: string) => void
  onNewChat: () => void
  onOpenSearch: () => void
  openModule: (key: 'portfolio' | 'slang' | 'market' | 'news' | 'watchlist') => void
  onOpenSession: OpenSessionFn
  onToggleCollapse?: () => void
  onOpenSettings: () => void
}

export function SidebarInner({
  collapsed,
  variant = 'rail',
  onClose,
  recent,
  loggedIn,
  view,
  onGoHome,
  onGoComposer,
  onGoCommittee,
  onGoArchive,
  onOpenArchived,
  onOpenQAChat,
  onNewChat,
  onOpenSearch,
  openModule,
  onOpenSession,
  onToggleCollapse,
  onOpenSettings,
}: SidebarInnerProps) {
  const router = useRouter()
  const { t } = useI18n()
  const { toast } = useToast()
  const { user, setOpen: setAuthOpen, logout, setAdminOpen } = useAuth()
  const [, setPrefs] = useGenPrefs()
  const iconOnly = collapsed && variant === 'rail'

  // 数据源：QA 本地会话 / 会话 UI overlay / 项目分组
  const qaChats = useSyncExternalStore(subscribeQAChats, listQAChats, () => EMPTY_QA)
  const uiMap = useSyncExternalStore(subscribeSessionUi, getSessionUiMap, () => EMPTY_UI)
  const groups = useSyncExternalStore(subscribeGroups, getGroups, () => EMPTY_GROUPS)
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<string[]>(() => readJson<string[]>(HISTORY_COLLAPSED_KEY, []))
  const [toolsOpen, setToolsOpen] = useState<boolean>(() => readJson<boolean>(TOOLS_OPEN_KEY, true))
  const [projectsOpen, setProjectsOpen] = useState<boolean>(() => readJson<boolean>(PROJECTS_OPEN_KEY, true))
  const [openGroupIds, setOpenGroupIds] = useState<string[]>([])
  const [renameTarget, setRenameTarget] = useState<{ kind: 'qa' | 'session'; id: string; title: string } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<HistoryEntry | null>(null)
  const [categoryTarget, setCategoryTarget] = useState<HistoryEntry | null>(null)
  const [deleting, setDeleting] = useState(false)
  // 分组弹窗（新建/重命名走同一张 Aurora 卡片式 Dialog，替换原生 prompt）
  const [groupDialog, setGroupDialog] = useState<{ mode: 'create' | 'rename'; groupId?: string; name: string } | null>(null)
  const [groupDeleteTarget, setGroupDeleteTarget] = useState<NavGroup | null>(null)

  const toggleHistoryGroup = (id: string) => {
    setCollapsedGroupIds((ids) => {
      const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
      writeJson(HISTORY_COLLAPSED_KEY, next, 'mm:history-collapsed-change')
      return next
    })
  }
  const toggleTools = () => {
    setToolsOpen((v) => {
      writeJson(TOOLS_OPEN_KEY, !v, 'mm:tools-open-change')
      return !v
    })
  }
  const toggleProjectsOpen = () => {
    setProjectsOpen((v) => {
      writeJson(PROJECTS_OPEN_KEY, !v, 'mm:projects-open-change')
      return !v
    })
  }

  const mutateGroups = (next: NavGroup[]) => writeJson(GROUPS_KEY, next)

  // ---------- 分组数据组装 ----------

  const effectiveMode = (item: SidebarRecentItem): SessionUiMode => uiMap[item.id]?.mode ?? item.mode ?? 'standard'
  const isArchivedSession = (item: SidebarRecentItem) => !!uiMap[item.id]?.archivedAt

  const entriesForGroup = (mode: SessionUiMode): HistoryEntry[] => {
    if (mode === 'chat') {
      return qaChats
        .filter((c) => !c.archivedAt)
        .map((c) => ({
          kind: 'qa' as const,
          id: c.id,
          title: c.title,
          meta: relTime(c.updatedAt),
          pinned: !!c.pinned,
          createdAt: c.updatedAt,
          chat: c,
        }))
    }
    return recent
      .filter((s) => effectiveMode(s) === mode && !isArchivedSession(s))
      .map((s) => ({
        kind: 'session' as const,
        id: s.id,
        title: uiMap[s.id]?.title ?? s.stockName ?? s.query,
        meta: `${intentLabel(s.intent, t)} · ${relTime(s.createdAt)}`,
        pinned: !!uiMap[s.id]?.pinned,
        createdAt: s.createdAt,
        session: s,
      }))
      .sort(sortEntries)
  }

  const sortEntries = (a: HistoryEntry, b: HistoryEntry) =>
    Number(b.pinned) - Number(a.pinned) || (a.createdAt < b.createdAt ? 1 : -1)

  const archivedCount = useMemo(
    () =>
      qaChats.filter((c) => c.archivedAt).length + recent.filter((s) => isArchivedSession(s)).length,
    [qaChats, recent, uiMap],
  )

  // ---------- 条目操作 ----------

  const openEntry = (entry: HistoryEntry) => {
    onClose?.()
    if (entry.kind === 'qa' && entry.chat) {
      onOpenQAChat(entry.chat.id)
      return
    }
    const item = entry.session!
    const siblings = item.groupId ? recent.filter((s) => s.groupId && s.groupId === item.groupId) : []
    const group =
      siblings.length > 1
        ? siblings.map((s) => ({ id: s.id, stockName: s.stockName, stockCode: s.stockCode, status: s.status }))
        : [{ id: item.id, stockName: item.stockName, stockCode: item.stockCode, status: item.status }]
    onOpenSession(item.id, group, item.groupId ?? null)
  }

  const togglePin = (entry: HistoryEntry) => {
    if (entry.kind === 'qa' && entry.chat) {
      upsertQAChat({ ...entry.chat, pinned: !entry.pinned })
      return
    }
    updateSessionUi(entry.id, { pinned: !entry.pinned })
  }

  const archiveEntry = (entry: HistoryEntry, archived: boolean) => {
    if (entry.kind === 'qa' && entry.chat) {
      upsertQAChat({ ...entry.chat, archivedAt: archived ? new Date().toISOString() : null })
    } else {
      updateSessionUi(entry.id, { archivedAt: archived ? new Date().toISOString() : null })
    }
    toast({ title: t(archived ? 'rail.history.archivedToast' : 'rail.history.restoredToast') })
  }

  const applyRename = () => {
    if (!renameTarget) return
    const title = renameTarget.title.trim()
    if (!title) return
    if (renameTarget.kind === 'qa') {
      const chat = qaChats.find((c) => c.id === renameTarget.id)
      if (chat) upsertQAChat({ ...chat, title })
      else {
        const raw = { title }
        updateSessionUi(`qa:${renameTarget.id}`, raw as { title: string })
      }
    } else {
      updateSessionUi(renameTarget.id, { title })
    }
    setRenameTarget(null)
  }

  const deleteEntry = async () => {
    if (!deleteTarget) return
    const entry = deleteTarget
    if (entry.kind === 'qa') {
      deleteQAChat(entry.id)
      removeSessionUi(`qa:${entry.id}`)
      setDeleteTarget(null)
      toast({ title: t('rail.history.deleted') })
      return
    }
    setDeleting(true)
    try {
      const res = await fetch(`/api/research/${entry.id}`, { method: 'DELETE' })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) throw new Error(data?.error ?? `${res.status}`)
      removeSessionUi(entry.id)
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

  const applyCategory = (entry: HistoryEntry, mode: SessionUiMode) => {
    if (entry.kind === 'session') updateSessionUi(entry.id, { mode })
    setCategoryTarget(null)
  }

  const moveItem = (sessionId: string, groupId: string | null) => {
    const next = groups.map((g) => {
      const items = g.items.filter((id) => id !== sessionId)
      if (g.id === groupId) items.push(sessionId)
      return { ...g, items }
    })
    mutateGroups(next)
  }

  const createGroup = () => setGroupDialog({ mode: 'create', name: '' })

  const renameGroup = (g: NavGroup) => setGroupDialog({ mode: 'rename', groupId: g.id, name: g.name })

  const submitGroupDialog = () => {
    if (!groupDialog) return
    const name = groupDialog.name.trim()
    if (!name) return
    if (groupDialog.mode === 'create') {
      const id = newId()
      mutateGroups([...groups, { id, name, items: [] }])
      // 新分组自动展开，用户立刻看到它出现在列表里
      setOpenGroupIds((ids) => (ids.includes(id) ? ids : [...ids, id]))
    } else if (groupDialog.groupId) {
      mutateGroups(groups.map((x) => (x.id === groupDialog.groupId ? { ...x, name } : x)))
    }
    setGroupDialog(null)
  }

  const deleteGroup = (g: NavGroup) => setGroupDeleteTarget(g)

  const confirmDeleteGroup = () => {
    if (!groupDeleteTarget) return
    const target = groupDeleteTarget
    mutateGroups(groups.filter((x) => x.id !== target.id))
    setOpenGroupIds((ids) => ids.filter((id) => id !== target.id))
    setGroupDeleteTarget(null)
    toast({ title: t('rail.history.deleted') })
  }

  // ---------- 渲染 ----------

  const renderEntryRow = (entry: HistoryEntry) => {
    return (
      <div key={`${entry.kind}-${entry.id}`} className="history-row group/hitem relative flex items-center pr-[3px]">
        <button
          type="button"
          onClick={() => openEntry(entry)}
          title={entry.session ? `${entry.title} · ${t(STATUS_TEXT[entry.session.status])}` : entry.title}
          className={cn(
            'flex h-[44px] min-w-0 flex-1 items-center rounded-[9px] py-1.5 pe-1 ps-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
            'hover:bg-accent',
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1">
              {entry.pinned && <Pin className="size-3 shrink-0 text-primary" aria-hidden />}
              <span className="truncate text-[11.5px] font-medium leading-4 text-foreground">
                <bdi>{entry.title}</bdi>
              </span>
            </span>
            <span className="mt-0.5 block truncate text-[10px] leading-3.5 text-subtle">{entry.meta}</span>
          </span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t('rail.history.itemMenu', { name: entry.title })}
              className="flex size-[26px] shrink-0 items-center justify-center rounded-[7px] text-subtle outline-none opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/60 group-hover/hitem:opacity-100 max-lg:opacity-100"
            >
              <MoreHorizontal className="size-3.5" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
            <DropdownMenuLabel className="truncate px-2 py-1 text-[10px] font-medium text-subtle">
              <bdi>{entry.title}</bdi>
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => setRenameTarget({ kind: entry.kind, id: entry.id, title: entry.title })} className="rounded-lg text-xs">
              <SquarePen className="me-2 size-4 text-muted-foreground" aria-hidden />
              {t('rail.history.rename')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => togglePin(entry)} className="rounded-lg text-xs">
              {entry.pinned ? (
                <>
                  <PinOff className="me-2 size-4 text-muted-foreground" aria-hidden />
                  {t('rail.history.unpin')}
                </>
              ) : (
                <>
                  <Pin className="me-2 size-4 text-muted-foreground" aria-hidden />
                  {t('rail.history.pin')}
                </>
              )}
            </DropdownMenuItem>
            {entry.kind === 'session' && (
              <DropdownMenuItem onClick={() => setCategoryTarget(entry)} className="rounded-lg text-xs">
                <Layers2 className="me-2 size-4 text-muted-foreground" aria-hidden />
                {t('rail.history.recategorize')}
              </DropdownMenuItem>
            )}
            {entry.kind === 'session' && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="rounded-lg text-xs">
                  <FolderPlus className="me-2 size-4 text-muted-foreground" aria-hidden />
                  {t('rail.history.moveToGroup')}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="nice-scroll max-h-64 overflow-y-auto">
                  {groups.length === 0 && (
                    <DropdownMenuItem disabled className="text-muted-foreground">
                      {t('rail.groups.empty')}
                    </DropdownMenuItem>
                  )}
                  {groups.map((g) => (
                    <DropdownMenuItem key={g.id} onClick={() => moveItem(entry.id, g.id)}>
                      {t('rail.recent.moveToGroup', { name: g.name })}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => archiveEntry(entry, true)} className="rounded-lg text-xs">
              <Archive className="me-2 size-4 text-muted-foreground" aria-hidden />
              {t('rail.history.archive')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDeleteTarget(entry)} className="rounded-lg text-destructive focus:text-destructive">
              <X className="me-2 size-4" aria-hidden />
              {t('rail.history.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  const renderHistoryGroup = (def: ModeGroupDef) => {
    const entries = entriesForGroup(def.id)
    const isCollapsed = collapsedGroupIds.includes(def.id)
    // V7：每组只保留最重要前 5 条（置顶优先 + 最新在前），不再提供「查看全部」展开；
    // 完整历史走「研究档案」独立视图，避免侧栏长列表喧夺主。
    const visible = entries.slice(0, HISTORY_PREVIEW)
    const GroupIcon = def.icon
    return (
      <div key={def.id} className="history-mode mt-1">
        {/* 组头：折叠箭头 + 模式名 + 新建 */}
        <div className="history-heading flex min-h-[33px] items-center gap-1">
          <button
            type="button"
            onClick={() => toggleHistoryGroup(def.id)}
            aria-expanded={!isCollapsed}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-[7px] text-left text-xs font-bold text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <span className={cn('flex items-center text-subtle transition-transform duration-150', isCollapsed && '-rotate-90 rtl:rotate-90')}>
              <ChevronDown className="size-3" aria-hidden />
            </span>
            <GroupIcon className="size-3.5 shrink-0 text-subtle" aria-hidden />
            <span className="min-w-0 truncate">{t(def.labelKey as AllKey)}</span>
          </button>
          <button
            type="button"
            title={def.id === 'chat' ? t('rail.history.newChatAria') : def.id === 'standard' ? t('rail.history.newStandard') : t('rail.history.newDeep')}
            aria-label={def.id === 'chat' ? t('rail.history.newChatAria') : def.id === 'standard' ? t('rail.history.newStandard') : t('rail.history.newDeep')}
            onClick={() => {
              onClose?.()
              if (def.id !== 'chat') setPrefs({ mode: def.id === 'deep' ? 'deep' : 'standard' })
              if (def.id === 'chat') onNewChat()
              else onGoComposer()
            }}
            className="flex size-[27px] shrink-0 items-center justify-center rounded-lg text-subtle outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <Plus className="size-3.5" aria-hidden />
          </button>
        </div>
        {/* 组体：2 条预览 / 全部 */}
        {!isCollapsed &&
          (entries.length === 0 ? (
            <p className="history-empty px-2.5 pb-2.5 ps-2.5 text-[11px] text-subtle">{t(def.emptyKey as AllKey)}</p>
          ) : (
            <>
              <div className="history-items ms-0.5 flex flex-col gap-0.5">{visible.map(renderEntryRow)}</div>
            </>
          ))}
      </div>
    )
  }

  const avatarChar = (user?.displayName || user?.username || t('nav.brand')).trim().charAt(0).toUpperCase() || 'C'

  // 工作空间三入口（V2 IA：首页 / 投委会研究 / 研究档案 独立页面）
  const spaceRows: { key: string; icon: LucideIcon; label: string; onClick: () => void; active?: boolean }[] = [
    { key: 'home', icon: House, label: t('nav.home'), onClick: () => { onClose?.(); onGoHome() }, active: view === 'home' || view === 'qa' },
    { key: 'committee', icon: BookOpenText, label: t('nav.tools.committee'), onClick: () => { onClose?.(); onGoCommittee() }, active: view === 'committee' || view === 'research' },
    { key: 'archive', icon: Archive, label: t('nav.tools.archive'), onClick: () => { onClose?.(); onGoArchive() }, active: view === 'archive' },
  ]

  // 专业工具（V2：可折叠分组，减少长期占位；投资黑话词典由首页弹层打开）
  const toolRows: { key: string; icon: LucideIcon; label: string; onClick: () => void; active?: boolean }[] = [
    { key: 'market', icon: Globe, label: t('nav.tools.market'), onClick: () => { onClose?.(); openModule('market') } },
    { key: 'news', icon: Newspaper, label: t('nav.tools.news'), onClick: () => { onClose?.(); openModule('news') } },
    { key: 'watchlist', icon: Star, label: t('nav.tools.watchlist'), onClick: () => { onClose?.(); openModule('watchlist') } },
    { key: 'filings', icon: FileChartColumnIncreasing, label: t('nav.tools.filings'), onClick: () => { onClose?.(); void router.push('/filings') }, active: view === 'filings' },
    { key: 'forecast', icon: ChartNoAxesCombined, label: t('nav.tools.forecast'), onClick: () => { onClose?.(); void router.push('/forecast') }, active: view === 'forecast' },
    { key: 'evidence', icon: ShieldCheck, label: t('nav.tools.evidence'), onClick: () => { onClose?.(); void router.push('/evidence') }, active: view === 'evidence' },
    { key: 'portfolio', icon: ChartPie, label: t('nav.tools.portfolio'), onClick: () => { onClose?.(); openModule('portfolio') } },
    { key: 'slang', icon: Brain, label: t('nav.tools.slang'), onClick: () => { onClose?.(); openModule('slang') } },
  ]

  const byId = useMemo(() => new Map(recent.map((r) => [r.id, r])), [recent])
  const groupsWithItems = useMemo(
    () => groups.map((g) => ({ ...g, members: g.items.map((id) => byId.get(id)).filter((x): x is SidebarRecentItem => !!x) })),
    [groups, byId],
  )
  const toggleGroup = (id: string) =>
    setOpenGroupIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))

  return (
    <div className="flex h-full flex-col bg-sidebar px-3 pb-3.5 pt-[18px]">
      {/* 品牌行：C 方标 + 名称 + 折叠（原型 .brand / .mark） */}
      <div className={cn('mb-[18px] flex min-h-[42px] items-center gap-3 px-1', iconOnly && 'justify-center px-0')}>
        {iconOnly ? (
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={onGoHome}
              aria-label={t('rail.brandHome')}
              title={t('rail.brandHome')}
              className="flex size-9 items-center justify-center rounded-xl outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <BrandMark className="size-[33px]" />
            </button>
            {variant === 'rail' && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={t('nav.expandSidebar')}
                title={t('nav.expandSidebar')}
                className="relative flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent/70 hover:text-foreground after:absolute after:-inset-1 after:rounded-md after:content-[''] focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <PanelLeftOpen className="size-4" aria-hidden />
              </button>
            )}
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={onGoHome}
              aria-label={t('rail.brandHome')}
              className="flex min-h-10 min-w-0 flex-1 items-center gap-[11px] rounded-[10px] px-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <BrandMark className="size-[33px] shrink-0" />
              <span className="min-w-0 truncate text-lg font-bold tracking-[0.02em]">{t('nav.brand')}</span>
            </button>
            {variant === 'rail' ? (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={t('nav.collapseSidebar')}
                title={t('nav.collapseSidebar')}
                className="relative flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent/70 hover:text-foreground after:absolute after:-inset-1 after:rounded-md after:content-[''] focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <PanelLeftClose className="size-4" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                aria-label={t('nav.closeDrawer')}
                className="relative flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent/70 hover:text-foreground after:absolute after:-inset-1 after:rounded-md after:content-['']"
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </>
        )}
      </div>

      <nav
        aria-label={t('rail.mainNav')}
        className={cn('nice-scroll flex min-h-0 flex-1 flex-col overflow-y-auto pb-1', iconOnly && 'px-0')}
      >
        {/* 新建对话 / 搜索（原型 .new-btn / .side-search） */}
        <div className={cn('flex flex-col', iconOnly && 'mt-1')}>
          <button
            type="button"
            onClick={() => { onClose?.(); onNewChat() }}
            className={cn(
              'flex h-[42px] items-center gap-2.5 rounded-[11px] border border-border bg-card px-3 text-[13px] font-semibold text-foreground shadow-[0_2px_7px_rgb(0_0_0/2%)] outline-none transition-colors duration-150 hover:border-primary/70 focus-visible:ring-2 focus-visible:ring-ring/60',
              iconOnly && 'justify-center border-transparent bg-transparent px-0 shadow-none hover:bg-accent/70',
            )}
            title={iconOnly ? t('nav.newResearch') : undefined}
          >
            <SquarePen className="size-4 shrink-0" strokeWidth={1.7} aria-hidden />
            {!iconOnly && (
              <>
                <span className="min-w-0 flex-1 truncate text-left">{t('nav.newResearch')}</span>
                <ArrowUpRightTiny />
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => { onClose?.(); onOpenSearch() }}
            className={cn(
              'mt-2 mb-3 flex h-[35px] items-center gap-2.5 rounded-[9px] px-[11px] text-[13px] font-medium text-muted-foreground outline-none transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60',
              iconOnly && 'justify-center px-0',
            )}
            title={iconOnly ? t('nav.search') : undefined}
          >
            <Search className="size-4.5 shrink-0" strokeWidth={1.7} aria-hidden />
            {!iconOnly && (
              <>
                <span className="min-w-0 flex-1 truncate text-left">{t('nav.search')}</span>
                <span className="num rounded-[5px] border border-border px-[5px] text-[10px] leading-[18px] text-subtle">⌘K</span>
              </>
            )}
          </button>
        </div>

        {/* 工作空间（首页 / 投委会研究 / 研究档案） */}
        <div className={cn('flex flex-col gap-[2px]', iconOnly && 'mt-2')}>
          {!iconOnly && <div className="group-label px-[11px] pb-2 pt-1">{t('nav.researchSpace')}</div>}
          {spaceRows.map((r) => (
            <SideLink
              key={r.key}
              icon={r.icon}
              label={r.label}
              active={r.active}
              collapsed={iconOnly}
              onClick={r.onClick}
            />
          ))}
        </div>

        {/* 专业工具（可折叠，原型 .tool-disclosure） */}
        <div className={cn('mt-1', iconOnly && 'mt-2')}>
          <button
            type="button"
            onClick={toggleTools}
            aria-expanded={toolsOpen}
            className={cn(
              'flex h-9 w-full items-center gap-[9px] rounded-lg px-3 text-[11px] font-bold text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60',
              iconOnly && 'justify-center px-0',
            )}
          >
            <Layers2 className="size-4 shrink-0" strokeWidth={1.7} aria-hidden />
            {!iconOnly && (
              <>
                <span className="min-w-0 flex-1 truncate text-left">{t('rail.tools.label')}</span>
                <ChevronDown className={cn('size-3 shrink-0 text-subtle transition-transform duration-200', !toolsOpen && 'rotate-180')} aria-hidden />
              </>
            )}
          </button>
          {(toolsOpen || iconOnly) && (
            <div className="flex flex-col gap-[2px]">
              {toolRows.map((r) => (
                <SideLink
                  key={r.key}
                  icon={r.icon}
                  label={r.label}
                  active={r.active}
                  collapsed={iconOnly}
                  onClick={r.onClick}
                />
              ))}
            </div>
          )}
        </div>

        {/* 对话历史 · 按研究模式 + 已归档对话（V2 核心新增） */}
        {!iconOnly && (
          <>
            <hr className="mx-2.5 my-3 border-t border-border" />
            <div className="px-0.5">
              <div className="group-label px-[11px] pb-1.5 pt-1">{t('rail.history.label')}</div>
              {MODE_GROUPS.map(renderHistoryGroup)}
              <button
                type="button"
                onClick={() => { onClose?.(); onOpenArchived() }}
                className={cn(
                  'mt-2 flex w-full items-center gap-2.5 rounded-[9px] px-[11px] py-[9px] text-left text-[11.5px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60',
                  view === 'archived' && 'bg-card font-semibold text-foreground',
                )}
              >
                <Archive className="size-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t('rail.history.archivedLink')}</span>
                {archivedCount > 0 && <span className="num text-[10px] text-subtle">{archivedCount}</span>}
              </button>
            </div>

            {/* 研究项目（可折叠，V2 projects-disclosure） */}
            <hr className="mx-2.5 my-3 border-t border-border" />
            <button
              type="button"
              onClick={toggleProjectsOpen}
              aria-expanded={projectsOpen}
              className="flex h-9 w-full items-center gap-[9px] rounded-lg px-3 text-[11px] font-bold text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <FolderPlus className="size-3.5 shrink-0" strokeWidth={1.7} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-left">{t('rail.section.projects')}</span>
              <ChevronDown className={cn('size-3 shrink-0 text-subtle transition-transform duration-200', !projectsOpen && 'rotate-180')} aria-hidden />
            </button>
            {projectsOpen && (
              <div className="mt-0.5 px-0.5">
                {groupsWithItems.length === 0 ? (
                  <p className="px-[11px] py-1 text-[11px] leading-5 text-subtle">{t('rail.projects.empty')}</p>
                ) : (
                  groupsWithItems.map((g) => {
                    const open = openGroupIds.includes(g.id)
                    return (
                      <div key={g.id}>
                        <div className="group/grp relative flex items-center">
                          <button
                            type="button"
                            onClick={() => toggleGroup(g.id)}
                            aria-expanded={open}
                            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[9px] px-3 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                          >
                            {open ? (
                              <ChevronDown className="size-3 shrink-0 text-subtle" aria-hidden />
                            ) : (
                              <ChevronRight className="size-3 shrink-0 text-subtle rtl:-scale-x-100" aria-hidden />
                            )}
                            <span className="min-w-0 flex-1 truncate text-left">{g.name}</span>
                            <span className="num shrink-0 text-[10px] text-subtle">{g.members.length}</span>
                          </button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-label={t('rail.groups.menu', { name: g.name })}
                                className="relative flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none opacity-0 transition-opacity hover:bg-accent/70 hover:text-foreground focus-visible:opacity-100 group-hover/grp:opacity-100 max-lg:opacity-100"
                              >
                                <MoreHorizontal className="size-3.5" aria-hidden />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44">
                              <DropdownMenuItem onClick={() => renameGroup(g)}>
                                <SquarePen className="me-2 size-4" aria-hidden />
                                {t('rail.groups.rename')}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => deleteGroup(g)} className="text-destructive focus:text-destructive">
                                <X className="me-2 size-4" aria-hidden />
                                {t('rail.groups.delete')}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                        {open && (
                          <div className="ps-4">
                            {g.members.length === 0 ? (
                              <p className="px-3 py-1.5 text-[11px] text-subtle">{t('rail.groups.empty')}</p>
                            ) : (
                              g.members.map((m) => {
                                const entry: HistoryEntry = {
                                  kind: 'session',
                                  id: m.id,
                                  title: uiMap[m.id]?.title ?? m.stockName ?? m.query,
                                  meta: relTime(m.createdAt),
                                  pinned: !!uiMap[m.id]?.pinned,
                                  createdAt: m.createdAt,
                                  session: m,
                                }
                                return renderEntryRow(entry)
                              })
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
                <button
                  type="button"
                  onClick={createGroup}
                  className="ms-3 mt-0.5 flex h-8 items-center gap-2 rounded-[9px] px-2 text-[11px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <Plus className="size-3.5 shrink-0" aria-hidden />
                  {t('rail.projects.new')}
                </button>
              </div>
            )}
          </>
        )}
      </nav>

      <div className="min-h-3" aria-hidden />

      {/* 底部：foot-note + 账户行（原型 .side-foot / .avatar-row） */}
      <div className="border-t border-border pt-3">
        {!iconOnly && (
          <p className="px-1.5 pb-3 text-[10px] leading-[1.6] text-subtle">
            {t('sidebar.footNote1')}
            <br />
            {t('sidebar.footNote2')}
          </p>
        )}
        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={user.displayName}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-[10px] p-1.5 text-left outline-none transition-colors hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring/60',
                  iconOnly && 'justify-center',
                )}
              >
                <Avatar className="size-[33px]">
                  <AvatarFallback className={cn('text-sm font-bold', user.role === 'ADMIN' ? 'bg-gold/15 text-gold' : 'bg-accent-faint text-primary')}>
                    {avatarChar}
                  </AvatarFallback>
                </Avatar>
                {!iconOnly && (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="min-w-0 truncate text-xs font-bold leading-4">{user.displayName}</span>
                        {user.role === 'ADMIN' && <ShieldCheck className="size-3 shrink-0 text-gold" aria-label={t('acct.admin')} />}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] leading-3.5 text-muted-foreground">
                        @{user.username} · {user.role === 'ADMIN' ? t('acct.admin') : t('acct.member')}
                      </span>
                    </span>
                    <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  </>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-56">
              <DropdownMenuLabel>
                <p className="text-sm font-semibold">{user.displayName}</p>
                <p className="mt-0.5 text-xs font-normal text-muted-foreground">@{user.username}</p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {user.role === 'ADMIN' && (
                <DropdownMenuItem onClick={() => setAdminOpen(true)}>
                  <ShieldCheck className="me-2 size-4 text-gold" aria-hidden />
                  {t('acct.console.title')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={onOpenSettings}>
                <Settings2 className="me-2 size-4" aria-hidden />
                {t('rail.openSettings')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => void logout().catch(() => undefined)}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="me-2 size-4" aria-hidden />
                {t('acct.logout')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button
            type="button"
            onClick={() => { onClose?.(); setAuthOpen(true) }}
            className={cn(
              'flex w-full items-center gap-2.5 rounded-[10px] p-1.5 text-left outline-none transition-colors hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring/60',
              iconOnly && 'justify-center',
            )}
          >
            <span
              aria-hidden
              className="flex size-[33px] shrink-0 items-center justify-center rounded-full bg-accent-faint text-sm font-bold text-primary"
            >
              {t('nav.brand').charAt(0)}
            </span>
            {!iconOnly && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold leading-4">{t('sidebar.guestName')}</span>
                  <span className="mt-0.5 block truncate text-[10px] leading-3.5 text-muted-foreground">
                    {t('sidebar.guestSub')}
                  </span>
                </span>
                <UserRound className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              </>
            )}
          </button>
        )}
      </div>
      {/* 认证页由 AuthProvider 全局单实例托管（顶栏 / 侧栏共用，不再本地渲染） */}

      {/* 重命名弹窗 */}
      <Dialog open={!!renameTarget} onOpenChange={(v) => !v && setRenameTarget(null)}>
        <DialogContent className="max-w-[420px] rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base">{t('rail.history.renamePrompt')}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameTarget?.title ?? ''}
            onChange={(e) => setRenameTarget((prev) => (prev ? { ...prev, title: e.target.value } : prev))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyRename()
            }}
            className="h-10 rounded-[10px] border-border bg-background"
          />
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={() => setRenameTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" onClick={applyRename} disabled={!renameTarget?.title.trim()}>
              {t('common.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认（V2 delete-explainer 语义：删除会话将清除报告与证据） */}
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
                void deleteEntry()
              }}
              className="h-9 rounded-[9px] bg-destructive text-white hover:bg-destructive/90"
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 调整分类弹窗（V2 category-option：三模式卡片选择） */}
      <Dialog open={!!categoryTarget} onOpenChange={(v) => !v && setCategoryTarget(null)}>
        <DialogContent className="max-w-[420px] rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base">{t('rail.history.recategorizeTitle')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {MODE_GROUPS.map((def) => {
              const active = categoryTarget?.session && effectiveMode(categoryTarget.session) === def.id
              const Icon = def.icon
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => categoryTarget && applyCategory(categoryTarget, def.id)}
                  className={cn(
                    'flex items-center gap-3 rounded-xl border border-border bg-card p-3 text-left outline-none transition-colors hover:bg-secondary hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/60',
                    active && 'border-primary/60 bg-secondary',
                  )}
                >
                  <span className="flex size-[35px] shrink-0 items-center justify-center rounded-[9px] bg-accent-faint text-primary">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-xs font-semibold">{t(def.labelKey as AllKey)}</span>
                    <span className="mt-0.5 text-[10px] text-muted-foreground">
                      {t(def.id === 'chat' ? 'rail.history.catChatDesc' : def.id === 'standard' ? 'rail.history.catStandardDesc' : 'rail.history.catDeepDesc')}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setCategoryTarget(null)}>
              {t('common.cancel')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建 / 重命名分组弹窗（Aurora 卡片式 Dialog，替换原生 prompt） */}
      <Dialog open={!!groupDialog} onOpenChange={(v) => !v && setGroupDialog(null)}>
        <DialogContent className="max-w-[420px] rounded-2xl p-6">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-faint text-primary"
              >
                <FolderPlus className="size-5" strokeWidth={1.7} />
              </span>
              <span className="min-w-0">
                <DialogTitle className="text-base">
                  {groupDialog?.mode === 'rename' ? t('rail.groups.renameTitle') : t('rail.groups.createTitle')}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs leading-4">
                  {groupDialog?.mode === 'rename' ? t('rail.groups.renameDesc') : t('rail.groups.createDesc')}
                </DialogDescription>
              </span>
            </div>
          </DialogHeader>
          <Input
            autoFocus
            value={groupDialog?.name ?? ''}
            placeholder={t('rail.groups.namePlaceholder')}
            aria-label={groupDialog?.mode === 'rename' ? t('rail.groups.renameTitle') : t('rail.groups.createTitle')}
            maxLength={40}
            onChange={(e) => setGroupDialog((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && groupDialog?.name.trim()) submitGroupDialog()
              if (e.key === 'Escape') setGroupDialog(null)
            }}
            className="h-10 rounded-[10px] border-border bg-background"
          />
          {groupDialog && !groupDialog.name.trim() && (
            <p className="-mt-1 text-[11px] text-subtle">{t('rail.groups.nameRequired')}</p>
          )}
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={() => setGroupDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" onClick={submitGroupDialog} disabled={!groupDialog?.name.trim()}>
              {t('common.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除分组二次确认（替换原生 confirm：组内研究回到未分组列表） */}
      <AlertDialog open={!!groupDeleteTarget} onOpenChange={(v) => !v && setGroupDeleteTarget(null)}>
        <AlertDialogContent className="max-w-[440px] rounded-2xl p-6">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">{t('rail.groups.delete')}</AlertDialogTitle>
            <AlertDialogDescription>
              {groupDeleteTarget ? t('rail.groups.deleteConfirm', { name: groupDeleteTarget.name }) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-9 rounded-[9px] border-border bg-secondary text-foreground">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                confirmDeleteGroup()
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

function ArrowUpRightTiny() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-3.5 shrink-0 opacity-50"
      aria-hidden
    >
      <path d="M7 17 17 7M7 7h10v10" />
    </svg>
  )
}
