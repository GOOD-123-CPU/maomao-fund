'use client'

// 猫猫fund · 全局应用框架（App Frame）（Task 2-b：NAV-01 / STATUS-01 壳层协作 / i18n 化）
// 结构：Sidebar（fixed，可折叠 / ≤768px 抽屉）+ 内容列（Topbar h-14 sticky / main + RightRail / Footer mt-auto）
// - 侧栏折叠状态持久化：localStorage 'mm.sidebar'；右侧状态栏独立隐藏：localStorage 'mm.rail'
// - ⌘K / Ctrl+K 打开全局搜索；汉堡按钮 ≤768px 打开抽屉（scrim + Esc + 焦点圈闭）
// - 窗口滚动保持 body 滚动；Topbar 恒为 h-14 sticky top-0 z-40（研究视图 sticky top-14 与之对齐）
// - 设置面板状态提升至 AppShell：顶栏与侧栏底部均可打开（NAV-01 §4.2 底部固定账户 + 设置）
// - 全局搜索「研究草稿」动作：写入 sessionStorage 'mm.pending-query' 并回首页/聚焦输入框，
//   只预填草稿、绝不自动启动真实研究（另派发 mm:composer-draft 事件供首页草稿组件消费）
// - RTL：侧栏与抽屉使用逻辑属性（start-/ps-/border-e），<html dir="rtl"> 时自动镜像

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-provider'
import type { OpenSessionFn } from '@/lib/client-utils'
import type { SessionListItem } from '@/lib/types'
import { SidebarInner, type SidebarRecentItem, type AppView } from '@/components/shell/sidebar'
import { Topbar } from '@/components/shell/topbar'
import { RightRail, type SessionHint } from '@/components/shell/right-rail'
import { AppFooter } from '@/components/shell/app-footer'
import { GlobalSearchDialog, type ModuleKey } from '@/components/shell/global-search-dialog'
import { SettingsDialog } from '@/components/shell/settings-dialog'
import { useI18n } from '@/lib/i18n/provider'
import { getGenPrefs } from '@/hooks/use-gen-prefs'
import { cn } from '@/lib/utils'

export interface AppShellProps {
  view: AppView
  breadcrumb: string
  /** 保留兼容：宿主实现（workbench-shell = 暂存问题回首页；page.tsx = 发起研究）。
   *  全局搜索草稿动作不再直接调用此回调，统一走下方 handleDraftResearch，防误启动研究。 */
  onStartResearch?: (query: string) => Promise<void> | void
  onOpenSession: OpenSessionFn
  onRequireAuth: () => void
  onGoHome: () => void
  /** V2 IA：三个独立工作区视图 + QA 会话管理（由宿主页提供） */
  onGoCommittee: () => void
  onGoArchive: () => void
  onOpenArchived: () => void
  onOpenQAChat: (chatId: string) => void
  onNewQAChat: () => void
  /** 研究视图右侧状态栏数据源；工作台视图无此需求（不传即可，右栏整体隐藏） */
  sessionHint?: SessionHint | null
  hintState?: 'loading' | 'ready' | 'unavailable'
  children: React.ReactNode
}

const SIDEBAR_KEY = 'mm.sidebar'
const SIDEBAR_EVENT = 'mm:sidebar-change'
const RAIL_KEY = 'mm.rail'
const RAIL_EVENT = 'mm:rail-change'

/** 折叠状态外部源（localStorage + 自定义事件），useSyncExternalStore 订阅避免 setState-in-effect */
function subscribeSidebar(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(SIDEBAR_EVENT, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(SIDEBAR_EVENT, callback)
  }
}
function getSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

/** 右侧状态栏独立隐藏状态（可独立隐藏，与侧栏折叠互不影响） */
function subscribeRail(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(RAIL_EVENT, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(RAIL_EVENT, callback)
  }
}
function getRailHidden(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) === '1'
  } catch {
    return false
  }
}

/** 平滑滚动到锚点（尊重 prefers-reduced-motion） */
function scrollToId(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  const reduced = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
}

export function AppShell({
  view,
  breadcrumb,
  onOpenSession,
  onRequireAuth,
  onGoHome,
  onGoCommittee,
  onGoArchive,
  onOpenArchived,
  onOpenQAChat,
  onNewQAChat,
  sessionHint,
  hintState,
  children,
}: AppShellProps) {
  const router = useRouter()
  const { t } = useI18n()
  const { user, revision } = useAuth()
  const uid = user?.id ?? null
  // 右侧状态栏独立隐藏（SSR 首帧展示；仅桌面 ≥1100px 相关）
  const railHidden = useSyncExternalStore(subscribeRail, getRailHidden, () => false)
  // 右侧状态栏仅在研究详情视图展示（V4 极简首页无右栏，ChatGPT 式留白）；工作台路由保持宽内容版式
  const showRail = view === 'research' && !railHidden

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [recent, setRecent] = useState<SidebarRecentItem[]>([])
  const drawerRef = useRef<HTMLElement | null>(null)
  const hamburgerRef = useRef<HTMLButtonElement | null>(null)
  // 未登录时侧栏不展示最近研究（避免展示上一账户残留数据）
  const displayRecent = uid ? recent : []

  // 折叠状态持久化（SSR 首帧展开，客户端读取 localStorage；跨标签页同步）
  const collapsed = useSyncExternalStore(subscribeSidebar, getSidebarCollapsed, () => false)

  const toggleCollapse = useCallback(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, getSidebarCollapsed() ? '0' : '1')
    } catch {
      /* 隐私模式忽略 */
    }
    window.dispatchEvent(new Event(SIDEBAR_EVENT))
  }, [])

  const toggleRail = useCallback(() => {
    try {
      localStorage.setItem(RAIL_KEY, getRailHidden() ? '0' : '1')
    } catch {
      /* 隐私模式忽略 */
    }
    window.dispatchEvent(new Event(RAIL_EVENT))
  }, [])

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false)
    hamburgerRef.current?.focus()
  }, [])

  // 抽屉打开：焦点移入 + Esc 关闭 + 简易焦点圈闭
  useEffect(() => {
    if (!drawerOpen) return
    drawerRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeDrawer()
      }
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [drawerOpen, closeDrawer])

  // ⌘K / Ctrl+K 全局搜索
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setSearchOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 侧栏「最近研究」：GET /api/research?limit=24（项目分组与完整列表共用；未登录不拉取；失败时整体省略）
  // 「对话历史 · 按研究模式」分组共用同一份数据；删除/新建会话后由 mm:research-list-changed 触发重拉
  useEffect(() => {
    if (!uid) return
    let cancelled = false
    const load = () => {
      fetch('/api/research?limit=24', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { sessions?: SessionListItem[] } | null) => {
          if (!cancelled) setRecent(Array.isArray(d?.sessions) ? d.sessions : [])
        })
        .catch(() => {
          /* 省略最近研究区块 */
        })
    }
    load()
    window.addEventListener('mm:research-list-changed', load)
    return () => {
      cancelled = true
      window.removeEventListener('mm:research-list-changed', load)
    }
  }, [uid, revision])

  /** 回首页后执行（研究视图打开首页锚点 / 弹层时先切回首页） */
  const afterHome = useCallback(
    (fn: () => void, delay = 400) => {
      if (view !== 'home') {
        onGoHome()
        window.setTimeout(fn, delay)
      } else {
        fn()
      }
    },
    [view, onGoHome],
  )

  const focusComposer = useCallback(() => {
    afterHome(() => {
      scrollToId('research-desk')
      window.dispatchEvent(new CustomEvent('mm:focus-composer'))
    })
  }, [afterHome])

  /** 新建对话（V2）：随当前生成模式路由 —— qa → 空对话；standard/deep → 首页 composer */
  const handleNewChat = useCallback(() => {
    if (getGenPrefs().mode === 'qa') {
      onNewQAChat()
      return
    }
    focusComposer()
  }, [onNewQAChat, focusComposer])

  /** 全局搜索「研究草稿」：只预填首页草稿，绝不自动启动真实研究。
   *  - 非 home 视图：暂存 mm.pending-query 后由宿主 onGoHome 回首页（page.tsx 挂载时消费预填）
   *  - home 视图：派发 mm:composer-draft（detail.query）+ mm:focus-composer 供输入框草稿/聚焦使用 */
  const handleDraftResearch = useCallback(
    (query: string) => {
      try {
        sessionStorage.setItem('mm.pending-query', query)
      } catch {
        /* 隐私模式忽略 */
      }
      if (view !== 'home') {
        onGoHome()
      } else {
        scrollToId('research-desk')
      }
      window.dispatchEvent(new CustomEvent('mm:composer-draft', { detail: { query } }))
      window.dispatchEvent(new CustomEvent('mm:focus-composer'))
    },
    [view, onGoHome],
  )

  /** 模块入口：路由 / 首页弹层事件（登录态由事件监听方最终裁决） */
  const openModule = useCallback(
    (key: ModuleKey) => {
      switch (key) {
        case 'filings':
          void router.push('/filings')
          break
        case 'forecast':
          void router.push('/forecast')
          break
        case 'evidence':
          void router.push('/evidence')
          break
        case 'portfolio':
          if (!uid) {
            onRequireAuth()
            break
          }
          afterHome(() => window.dispatchEvent(new CustomEvent('mm:open-portfolio')))
          break
        case 'slang':
          afterHome(() => window.dispatchEvent(new CustomEvent('mm:open-slang')))
          break
        case 'market':
          afterHome(() => window.dispatchEvent(new CustomEvent('mm:open-market')))
          break
        case 'watchlist':
          // 登录态由弹层宿主裁决（未登录先触发登录）
          if (!uid) {
            onRequireAuth()
            break
          }
          afterHome(() => window.dispatchEvent(new CustomEvent('mm:open-watchlist')))
          break
        case 'news':
          afterHome(() => window.dispatchEvent(new CustomEvent('mm:open-news')))
          break
        case 'pipeline':
          afterHome(() => scrollToId('pipeline'))
          break
      }
    },
    [router, uid, onRequireAuth, afterHome],
  )

  const handleOpenSession: OpenSessionFn = useCallback(
    (id, group, gid) => {
      setDrawerOpen(false)
      setSearchOpen(false)
      onOpenSession(id, group, gid)
    },
    [onOpenSession],
  )

  const openSettings = useCallback(() => setSettingsOpen(true), [])

  const sidebarCommon = {
    collapsed: false,
    variant: 'drawer' as const,
    onClose: closeDrawer,
    recent: displayRecent,
    loggedIn: !!uid,
    view,
    onGoHome: () => {
      closeDrawer()
      onGoHome()
    },
    onGoComposer: focusComposer,
    onGoCommittee: () => {
      closeDrawer()
      onGoCommittee()
    },
    onGoArchive: () => {
      closeDrawer()
      onGoArchive()
    },
    onOpenArchived: () => {
      closeDrawer()
      onOpenArchived()
    },
    onOpenQAChat: (chatId: string) => {
      closeDrawer()
      onOpenQAChat(chatId)
    },
    onNewChat: () => {
      closeDrawer()
      handleNewChat()
    },
    onOpenSearch: () => {
      closeDrawer()
      setSearchOpen(true)
    },
    openModule,
    onOpenSession: handleOpenSession,
    onOpenSettings: () => {
      closeDrawer()
      openSettings()
    },
  }

  return (
    <div className="min-h-screen">
      {/* 桌面固定侧栏（≤768px 隐藏，由抽屉替代；逻辑属性兼容 RTL） */}
      <aside
        aria-label={t('rail.sidebarNav')}
        className={cn(
          'fixed inset-y-0 start-0 z-50 hidden border-e border-sidebar-border bg-sidebar transition-[width] duration-200 min-[768px]:block',
          collapsed ? 'w-[76px]' : 'w-[262px]',
        )}
      >
        <SidebarInner
          {...sidebarCommon}
          variant="rail"
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
        />
      </aside>

      {/* 内容列：padding 跟随侧栏宽度 */}
      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-200',
          collapsed ? 'min-[768px]:ps-[76px]' : 'min-[768px]:ps-[262px]',
        )}
      >
        <Topbar
          breadcrumb={breadcrumb}
          onGoHome={onGoHome}
          onOpenDrawer={() => setDrawerOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          hamburgerRef={hamburgerRef}
          railVisible={showRail}
          onToggleRail={toggleRail}
          onOpenSettings={openSettings}
        />
        <div className="flex flex-1">
          <main className="min-w-0 flex-1">{children}</main>
          {showRail && (
            <RightRail
              view={view === 'research' ? 'research' : 'home'}
              sessionHint={sessionHint ?? null}
              hintState={hintState ?? 'loading'}
              onOpenSession={handleOpenSession}
            />
          )}
        </div>
        <AppFooter className="mt-auto" />
      </div>

      {/* ≤768px 导航抽屉：scrim + Esc + 焦点圈闭 */}
      {drawerOpen && (
        <div className="fixed inset-0 z-[60] min-[768px]:hidden" role="dialog" aria-modal="true" aria-label={t('rail.drawerLabel')}>
          <div className="absolute inset-0 bg-black/60" onClick={closeDrawer} aria-hidden />
          <aside
            ref={drawerRef}
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key !== 'Tab') return
              const root = drawerRef.current
              if (!root) return
              const focusables = Array.from(
                root.querySelectorAll<HTMLElement>(
                  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
                ),
              )
              if (focusables.length === 0) return
              const first = focusables[0]
              const last = focusables[focusables.length - 1]
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault()
                last.focus()
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault()
                first.focus()
              }
            }}
            className="absolute inset-y-0 start-0 flex w-[262px] flex-col border-e border-sidebar-border bg-sidebar shadow-[var(--glow)] outline-none"
          >
            <SidebarInner {...sidebarCommon} />
          </aside>
        </div>
      )}

      <GlobalSearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onDraftResearch={handleDraftResearch}
        onOpenSession={handleOpenSession}
        openModule={openModule}
      />

      {/* 设置面板（状态提升：顶栏与侧栏底部均可打开） */}
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  )
}
