'use client'

// 根页面：Home / QA / Research / Committee / Archive / Archived 视图状态机（单页面应用）
// 研究视图状态双通道持久化：
//   1) URL ?s=<sessionId>&g=<groupId>（可分享/新标签页恢复，优先）
//   2) sessionStorage 快照（同标签页刷新/误退出恢复）
// V6（V2 设计包对齐）：
//   - 三个独立工作区视图：投委会研究 / 研究档案 / 已归档对话（V2 IA，不再锚点滚动）
//   - 普通对话（QA）本地会话持久化（mm.qa-chats）：侧栏「对话历史 · 按研究模式」可打开/管理
//   - 新建对话：随生成模式路由（qa → 空对话；standard/deep → 首页 composer）
// 刷新/误退出后自动恢复会话，不再被踢回首页

import { useAuth } from '@/components/auth/auth-provider'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PipelineStatus } from '@/lib/types'
import type { GroupSessionLite } from '@/lib/client-utils'
import { AppShell } from '@/components/shell/app-shell'
import type { SessionHint } from '@/components/shell/right-rail'
import { HomeView } from '@/components/home/home-view'
import { ResearchView } from '@/components/research/research-view'
import { QAChatView } from '@/components/home/qa-chat'
import { CommitteeView, ArchiveView, ArchivedChatsView } from '@/components/home/workspace-views'
import { WorkspaceDialogs } from '@/components/home/workspace-dialogs'
import { ViewErrorBoundary } from '@/components/home/error-boundary'
import { useToast } from '@/hooks/use-toast'
import { useI18n } from '@/lib/i18n/provider'
import { getGenPrefs } from '@/hooks/use-gen-prefs'
import { QuestionAnswer } from '@/components/home/question-answer'
import type { QueryResolution } from '@/lib/research/query-intent'
import type { AttachmentMeta } from '@/lib/attachments'
import {
  listQAChats,
  subscribeQAChats,
  getQAChat,
  upsertQAChat,
  deleteQAChat,
  newQAChatId,
  qaTitleFrom,
  type QAMessage,
  type QAChatMeta,
} from '@/lib/client/qa-chats'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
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
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

type View = 'home' | 'qa' | 'research' | 'committee' | 'archive' | 'archived'

const EMPTY_QA: QAChatMeta[] = []

interface StartSessionLite {
  id: string
  stockCode: string | null
  stockName: string | null
  status: PipelineStatus
  intent: string
  groupId: string | null
}

const RESEARCH_VIEW_KEY = 'mm.research.view'

interface ResearchViewSnapshot {
  sessionId: string
  groupId: string | null
  sessions: GroupSessionLite[]
}

function readViewSnapshot(): ResearchViewSnapshot | null {
  try {
    const raw = sessionStorage.getItem(RESEARCH_VIEW_KEY)
    if (!raw) return null
    const snap = JSON.parse(raw) as ResearchViewSnapshot
    if (!snap?.sessionId) return null
    return snap
  } catch {
    return null
  }
}

function writeViewSnapshot(snap: ResearchViewSnapshot | null) {
  try {
    if (!snap) sessionStorage.removeItem(RESEARCH_VIEW_KEY)
    else sessionStorage.setItem(RESEARCH_VIEW_KEY, JSON.stringify(snap))
  } catch {
    /* 隐私模式等场景下 sessionStorage 不可用，静默降级 */
  }
}

/** 创建时间展示（V2 chat 页：MM/DD） */
function shortDate(iso: string): string {
  try {
    const d = new Date(iso)
    return `${d.getMonth() + 1}/${d.getDate()}`
  } catch {
    return ''
  }
}

export default function Page() {
  const {user,loading:authLoading,setOpen:openAuth,revision}=useAuth()
  const [view, setView] = useState<View>('home')
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [groupSessions, setGroupSessions] = useState<GroupSessionLite[]>([])
  const [groupId, setGroupId] = useState<string | null>(null)
  // 从研究视图返回首页时 +1，触发自选池 / 最近研究重新拉取
  const [homeRefreshKey, setHomeRefreshKey] = useState(0)
  // 工作台全局搜索「发起研究」暂存的问题（lazy 初始化：首次渲染即消费，早于一切 effect，
  // 避免与首页 composer / 会话快照恢复的时序竞争； SSR 下无 sessionStorage → null）
  const [pendingQuery] = useState<string | null>(() => {
    try {
      const q = window.sessionStorage.getItem('mm.pending-query')
      if (q) window.sessionStorage.removeItem('mm.pending-query')
      return q
    } catch {
      return null
    }
  })
  const { toast } = useToast()
  const { t } = useI18n()
  // §8.4 研究输出语言随任务参数传递（服务端记录到 ResearchSession.outputLang）
  const { resolvedOutputLang } = useI18n()
  // 普通对话（qa 模式）：多轮对话 + 本地会话持久化（侧栏「对话历史 · 按研究模式」）
  const [qaMessages, setQaMessages] = useState<QAMessage[]>([])
  const [qaChatId, setQaChatId] = useState<string | null>(null)
  const [qaBusy, setQaBusy] = useState(false)
  const qaMessagesRef = useRef<QAMessage[]>([])
  useEffect(() => { qaMessagesRef.current = qaMessages }, [qaMessages])
  const qaChatIdRef = useRef<string | null>(null)
  useEffect(() => { qaChatIdRef.current = qaChatId }, [qaChatId])
  // QA 会话列表（订阅本地存储；侧栏与管理弹层共用数据源）
  const qaChats = useSyncExternalStore(subscribeQAChats, listQAChats, () => EMPTY_QA)
  const currentChat = qaChatId ? qaChats.find((c) => c.id === qaChatId) ?? null : null
  // QA 会话管理弹层（重命名 / 删除确认）
  const [qaRenameOpen, setQaRenameOpen] = useState(false)
  const [qaRenameValue, setQaRenameValue] = useState('')
  const [qaDeleteOpen, setQaDeleteOpen] = useState(false)
  const [questionResolution,setQuestionResolution]=useState<QueryResolution|null>(null)
  // 每次挂载只尝试恢复一次研究视图快照（登录校验通过后）；按用户去重（登录后重新尝试）
  const restoreAttemptedRef = useRef<string | null>(null)
  // URL ?s= 恢复流程是否已结束（成功→进入研究视图；失败→允许剥离参数）。
  // 挂载时 view 默认 'home'，若不守卫，剥离 effect 会抢在 auth 完成前把 ?s= 剥掉，
  // 导致分享链接/刷新恢复永远失效（回归：刷新丢状态踢回首页）。
  const restoreDoneRef = useRef(false)

  // 普通对话：单次 LLM 直接作答（不建研究会话、不启动流水线）；会话记录持久化到本地
  // 附件：元数据（/api/uploads 返回）随请求下发，内容在服务端经视觉转写/文本抽取注入
  const sendQA = useCallback(
    async (q: string, attachments?: AttachmentMeta[]) => {
      const prefs = getGenPrefs()
      if (!user) { openAuth(true); return }
      const history = qaMessagesRef.current
        .filter((m) => !m.error)
        .map((m) => ({ role: m.role, content: m.content }))
      const userMsg: QAMessage = { id: `u${Date.now()}`, role: 'user', content: q, ...(attachments?.length ? { attachments } : {}) }
      const nextMessages = [...qaMessagesRef.current, userMsg]
      setQaMessages(nextMessages)
      // 会话记录：新对话取首问作标题
      let chatId = qaChatIdRef.current
      if (!chatId) {
        chatId = newQAChatId()
        qaChatIdRef.current = chatId
        setQaChatId(chatId)
      }
      const now = new Date().toISOString()
      const existing = getQAChat(chatId)
      upsertQAChat({
        id: chatId,
        title: existing?.title || qaTitleFrom(q),
        mode: 'chat',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        messages: nextMessages,
        pinned: existing?.pinned,
        archivedAt: existing?.archivedAt ?? null,
      })
      setQaBusy(true)
      try {
        const res = await fetch('/api/qa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q, history, modelId: prefs.modelId, thinking: prefs.thinking, strength: prefs.strength, webNews: prefs.webNews, outputLang: resolvedOutputLang, ...(attachments?.length ? { attachments: attachments.map((a) => ({ id: a.id })) } : {}) }),
        })
        const data = (await res.json().catch(() => null)) as { answer?: string; model?: { id: string; label: string }; strength?: string; error?: string } | null
        if (res.status === 401) { await fetch('/api/auth/me'); openAuth(true); return }
        if (!res.ok || !data?.answer) throw new Error(data?.error ?? `问答失败 (${res.status})`)
        const answerMsg: QAMessage = { id: `a${Date.now()}`, role: 'assistant', content: data.answer!, modelLabel: data.model?.label, strength: data.strength }
        setQaMessages((prev) => {
          const merged = [...prev, answerMsg]
          const chat = getQAChat(chatId!)
          if (chat) upsertQAChat({ ...chat, messages: merged, updatedAt: new Date().toISOString() })
          return merged
        })
      } catch (e) {
        const errMsg: QAMessage = { id: `e${Date.now()}`, role: 'assistant', content: e instanceof Error ? e.message : '问答失败，请稍后重试', error: true }
        setQaMessages((prev) => [...prev, errMsg])
      } finally {
        setQaBusy(false)
      }
    },
    [user, openAuth, resolvedOutputLang],
  )

  const startResearch = useCallback(
    async (query: string, attachments?: AttachmentMeta[]) => {
      // 模式路由：qa → 对话视图；standard/deep → 投委会流水线（服务端按 mode 放大旋钮）
      const prefs = getGenPrefs()
      if (prefs.mode === 'qa') {
        if (!user) { openAuth(true); return }
        setView('qa')
        window.scrollTo({ top: 0 })
        void sendQA(query, attachments)
        return
      }
      try {
        const interpretation=await fetch('/api/questions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query})})
        const resolved=await interpretation.json()
        if(!interpretation.ok) throw new Error(resolved.error ?? '问题解析失败')
        if(resolved.kind!=='research') {setQuestionResolution(resolved as QueryResolution);return}
        setQuestionResolution(null)
        if(!user){openAuth(true);return}
        const res = await fetch('/api/research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, outputLang: resolvedOutputLang, mode: prefs.mode, modelId: prefs.modelId, thinking: prefs.thinking, strength: prefs.strength, webNews: prefs.webNews, ...(attachments?.length ? { attachments: attachments.map((a) => ({ id: a.id })) } : {}) }),
        })
        const data = (await res
          .json()
          .catch(() => null)) as { sessions?: StartSessionLite[]; groupId?: string | null; error?: string } | null
        if(res.status===401){await fetch('/api/auth/me');openAuth(true)}
        if (!res.ok || !data?.sessions?.length) {
          throw new Error(data?.error ?? `发起研究失败 (${res.status})`)
        }
        const sessions = data.sessions
        const group: GroupSessionLite[] = sessions.map((s) => ({ id: s.id, stockName: s.stockName, stockCode: s.stockCode, status: s.status }))
        const gid = data.groupId ?? sessions[0].groupId ?? null
        setGroupSessions(group)
        setGroupId(gid)
        setSessionId(sessions[0].id)
        writeViewSnapshot({ sessionId: sessions[0].id, groupId: gid, sessions: group })
        setView('research')
        window.scrollTo({ top: 0 })
        // 侧栏「对话历史 · 按研究模式」立即纳入新会话
        window.dispatchEvent(new Event('mm:research-list-changed'))
      } catch (e) {
        toast({
          title: '发起研究失败',
          description: e instanceof Error ? e.message : '请稍后重试',
          variant: 'destructive',
        })
      }
    },
    [toast,user,openAuth,sendQA,resolvedOutputLang],
  )

  useEffect(()=>{if(!authLoading&&!user){setView('home');setSessionId(null);setGroupSessions([]);setGroupId(null);setQaMessages([]);setQaChatId(null);writeViewSnapshot(null)}},[authLoading,user])

  // 刷新/误退出/分享链接恢复研究视图：优先 URL ?s= 参数，其次 sessionStorage 快照
  useEffect(() => {
    if (authLoading || !user) return
    if (restoreAttemptedRef.current === user.id) return
    restoreAttemptedRef.current = user.id
    // 通道 1：URL 参数（可分享链接）
    const urlSid = new URLSearchParams(window.location.search).get('s')
    if (urlSid) {
      let cancelled = false
      void (async () => {
        try {
          // 优先走最近列表一次拿到会话存在性 + group 兄弟；不在列表的老会话回退详情接口确认
          const listRes = await fetch('/api/research?limit=24', { cache: 'no-store' })
          if (!listRes.ok) throw new Error('list failed')
          const listData = await listRes.json().catch(() => null) as { sessions?: Array<{ id: string; stockName: string | null; stockCode: string | null; status: PipelineStatus; groupId: string | null }> } | null
          const sessions = listData?.sessions ?? []
          const target = sessions.find(s => s.id === urlSid)
          let group: GroupSessionLite[] = []
          let gid: string | null = null
          if (target) {
            gid = target.groupId
            if (gid) group = sessions.filter(s => s.groupId === gid).map(s => ({ id: s.id, stockName: s.stockName, stockCode: s.stockCode, status: s.status }))
          } else {
            const d = await fetch(`/api/research/${urlSid}`, { cache: 'no-store' })
            if (!d.ok) { window.history.replaceState(null, '', window.location.pathname); return }
            const detail = await d.json().catch(() => null) as { session?: { id: string; stockName: string | null; stockCode: string | null; status: PipelineStatus; groupId: string | null } } | null
            const s = detail?.session
            if (!s) { window.history.replaceState(null, '', window.location.pathname); return }
            group = [{ id: s.id, stockName: s.stockName, stockCode: s.stockCode, status: s.status }]
            gid = s.groupId
          }
          if (cancelled) return
          const effectiveGroup = group.length > 0 ? group : [{ id: urlSid, stockName: null, stockCode: null }]
          setSessionId(urlSid)
          setGroupId(gid)
          setGroupSessions(effectiveGroup)
          writeViewSnapshot({ sessionId: urlSid, groupId: gid, sessions: effectiveGroup })
          setView('research')
        } catch {
          if (!cancelled) window.history.replaceState(null, '', window.location.pathname)
        } finally {
          if (!cancelled) restoreDoneRef.current = true
        }
      })()
      return () => { cancelled = true }
    }
    restoreDoneRef.current = true
    // 直接研究意图优先：lazy 初始化已消费 mm.pending-query；存在暂存问题时跳过会话快照恢复
    // （用户明确要发起新研究，而不是回到上一条会话），问题经 initialQuery 传给首页 composer 预填
    if (pendingQuery) return
    // 通道 2：sessionStorage 快照（同标签页刷新）
    const snap = readViewSnapshot()
    if (!snap) return
    void (async () => {
      try {
        const res = await fetch(`/api/research/${snap.sessionId}`, { cache: 'no-store' })
        if (!res.ok) throw new Error('session unavailable')
        setSessionId(snap.sessionId)
        setGroupId(snap.groupId)
        setGroupSessions(snap.sessions?.length ? snap.sessions : [{ id: snap.sessionId, stockName: null, stockCode: null }])
        setView('research')
      } catch {
        writeViewSnapshot(null)
      }
    })()
  }, [authLoading, user, pendingQuery])

  // 前进方向同步：进入/切换会话时把状态写入 URL（replaceState 不产生历史噪音）
  useEffect(() => {
    if (view !== 'research' || !sessionId) return
    const params = new URLSearchParams()
    params.set('s', sessionId)
    if (groupId) params.set('g', groupId)
    const q = `?${params.toString()}`
    if (window.location.search !== q) window.history.replaceState(null, '', `${window.location.pathname}${q}`)
  }, [view, sessionId, groupId])
  useEffect(() => {
    // URL ?s= 恢复未结束前不剥离参数（否则 auth 完成前的窗口期会剥掉分享链接/刷新恢复入口）
    if (view !== 'research' && restoreDoneRef.current && window.location.search) window.history.replaceState(null, '', window.location.pathname)
  }, [view])

  const openSession = useCallback((id: string, group: GroupSessionLite[], gid: string | null) => {
    const effectiveGroup = group.length > 0 ? group : [{ id, stockName: null, stockCode: null }]
    setSessionId(id)
    setGroupSessions(effectiveGroup)
    setGroupId(gid)
    writeViewSnapshot({ sessionId: id, groupId: gid, sessions: effectiveGroup })
    setView('research')
    window.scrollTo({ top: 0 })
  }, [])

  const goHome = useCallback(() => {
    setView('home')
    setSessionId(null)
    setGroupSessions([]) 
    setGroupId(null)
    writeViewSnapshot(null)
    setHomeRefreshKey((k) => k + 1)
    window.scrollTo({ top: 0 })
  }, [])

  // ---- V2 IA：三个独立工作区视图 + QA 会话管理 ----

  const goCommittee = useCallback(() => {
    setView('committee')
    window.scrollTo({ top: 0 })
  }, [])

  const goArchivePage = useCallback(() => {
    setView('archive')
    window.scrollTo({ top: 0 })
  }, [])

  const goArchivedChats = useCallback(() => {
    setView('archived')
    window.scrollTo({ top: 0 })
  }, [])

  const openQAChat = useCallback((chatId: string) => {
    const chat = getQAChat(chatId)
    if (!chat) return
    setQaChatId(chatId)
    qaChatIdRef.current = chatId
    setQaMessages(chat.messages)
    setView('qa')
    window.scrollTo({ top: 0 })
  }, [])

  const newQAChat = useCallback(() => {
    setQaChatId(null)
    qaChatIdRef.current = null
    setQaMessages([])
    setView('qa')
    window.scrollTo({ top: 0 })
  }, [])

  const archiveQAChat = useCallback(() => {
    const chat = currentChat
    if (!chat) return
    const willArchive = !chat.archivedAt
    upsertQAChat({ ...chat, archivedAt: willArchive ? new Date().toISOString() : null })
    if (willArchive) {
      toast({ title: t('rail.history.archivedToast') })
      // 归档后回到首页（当前对话已收起）
      goHome()
    } else {
      toast({ title: t('rail.history.restoredToast') })
    }
  }, [currentChat, toast, t, goHome])

  const deleteQAChatConfirmed = useCallback(() => {
    if (!qaChatId) return
    deleteQAChat(qaChatId)
    setQaChatId(null)
    setQaMessages([])
    setQaDeleteOpen(false)
    toast({ title: t('rail.history.deleted') })
    goHome()
  }, [qaChatId, toast, t, goHome])

  const rerunResearch = useCallback(
    async (query: string) => {
      await startResearch(query)
    },
    [startResearch],
  )

  // 右侧状态栏 sessionHint：研究视图期间每 15s 轻量轮询会话详情（复用现有接口；
  // 切换会话即中止旧轮询；到终态（完成/失败）后停止轮询；失败显示暂不可用）
  const [sessionHint, setSessionHint] = useState<SessionHint | null>(null)
  const [hintState, setHintState] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  useEffect(() => {
    if (view !== 'research' || !sessionId) {
      setSessionHint(null)
      setHintState('loading')
      return
    }
    let cancelled = false
    let timer: number | undefined = undefined
    const load = async () => {
      try {
        const res = await fetch(`/api/research/${sessionId}`, { cache: 'no-store' })
        if (!res.ok) throw new Error('unavailable')
        const d = (await res.json().catch(() => null)) as {
          session?: {
            stockName: string | null
            stockCode: string | null
            status: PipelineStatus
            progress: number
            currentStepLabel: string | null
            query: string
            meta: { audit?: { records?: unknown[] } } | null
          } | null
          decision?: {
            publicationStatus?: string | null
            publicationGaps?: unknown[]
            rating?: string | null
            finalScore?: number | null
            confidence?: number | null
          } | null
        } | null
        if (!d?.session) throw new Error('unavailable')
        if (cancelled) return
        setSessionHint({
          stockName: d.session.stockName,
          stockCode: d.session.stockCode,
          status: d.session.status,
          progress: d.session.progress,
          currentStepLabel: d.session.currentStepLabel,
          publicationStatus: d.decision?.publicationStatus ?? null,
          publicationGaps: Array.isArray(d.decision?.publicationGaps) ? d.decision.publicationGaps.length : 0,
          evidenceCount: Array.isArray(d.session.meta?.audit?.records) ? d.session.meta.audit.records.length : null,
          query: d.session.query,
          stance: d.decision?.rating ?? null,
          finalScore: d.decision?.finalScore ?? null,
          confidence: d.decision?.confidence ?? null,
        })
        setHintState('ready')
        // 终态后停止轮询（结论状态不再变化）
        if ((d.session.status === 'completed' || d.session.status === 'failed') && timer != null) {
          window.clearInterval(timer)
          timer = undefined
        }
      } catch {
        if (!cancelled) setHintState('unavailable')
      }
    }
    void load()
    timer = window.setInterval(() => { void load() }, 15000)
    return () => {
      cancelled = true
      if (timer != null) window.clearInterval(timer)
    }
  }, [view, sessionId])

  // 面包屑（V2 topbar：Catlas > {页面}）
  const breadcrumb =
    view === 'research' ? t('tabs.currentResearch')
    : view === 'qa' ? t('gen.mode.qa')
    : view === 'committee' ? t('committee.title')
    : view === 'archive' ? t('archive.title')
    : view === 'archived' ? t('chatArchive.title')
    : t('nav.home')

  return (
    <>
      <AppShell
        view={view}
        breadcrumb={breadcrumb}
        onOpenSession={openSession}
        onRequireAuth={() => openAuth(true)}
        onGoHome={goHome}
        onGoCommittee={goCommittee}
        onGoArchive={goArchivePage}
        onOpenArchived={goArchivedChats}
        onOpenQAChat={openQAChat}
        onNewQAChat={newQAChat}
        sessionHint={sessionHint}
        hintState={hintState}
      >
        {view === 'research' && sessionId ? (
          <ViewErrorBoundary section="research-view">
            <ResearchView
              sessionId={sessionId}
              groupSessions={groupSessions}
              groupId={groupId}
              onBack={goHome}
              onSelectSession={setSessionId}
              onRerun={rerunResearch}
            />
          </ViewErrorBoundary>
        ) : view === 'qa' ? (
          <ViewErrorBoundary section="qa-view">
            <QAChatView
              messages={qaMessages}
              busy={qaBusy}
              onSend={(q, attachments) => void sendQA(q, attachments)}
              title={currentChat?.title ?? ''}
              createdAt={currentChat ? shortDate(currentChat.createdAt) : undefined}
              pinned={currentChat?.pinned}
              archived={!!currentChat?.archivedAt}
              onNew={newQAChat}
              onRename={() => {
                setQaRenameValue(currentChat?.title ?? '')
                setQaRenameOpen(true)
              }}
              onArchive={archiveQAChat}
              onDelete={() => setQaDeleteOpen(true)}
              onToCommittee={() => {
                // 转为投委会研究议题：取最后一个用户问题发起标准研究
                const lastUser = [...qaMessages].reverse().find((m) => m.role === 'user')
                if (!lastUser) {
                  toast({ title: t('hero.emptyInput'), description: t('hero.emptyInputExample'), variant: 'destructive' })
                  return
                }
                goHome()
                window.setTimeout(() => {
                  void startResearch(lastUser.content)
                }, 350)
              }}
            />
          </ViewErrorBoundary>
        ) : view === 'committee' ? (
          <ViewErrorBoundary section="committee-view">
            <CommitteeView refreshKey={homeRefreshKey + revision} onNew={goHome} onOpenSession={openSession} />
          </ViewErrorBoundary>
        ) : view === 'archive' ? (
          <ViewErrorBoundary section="archive-view">
            <ArchiveView refreshKey={homeRefreshKey + revision} onOpenSession={openSession} />
          </ViewErrorBoundary>
        ) : view === 'archived' ? (
          <ViewErrorBoundary section="archived-view">
            <ArchivedChatsView refreshKey={homeRefreshKey + revision} onOpenQAChat={openQAChat} onOpenSession={openSession} />
          </ViewErrorBoundary>
        ) : (
          <ViewErrorBoundary section="home-view">
            <HomeView
              key={user?.id ?? 'guest'}
              refreshKey={homeRefreshKey + revision}
              onSubmit={startResearch}
              onOpenSession={openSession}
              onGoArchive={goArchivePage}
              initialQuery={pendingQuery ?? undefined}
            />
          </ViewErrorBoundary>
        )}
      </AppShell>

      {/* 工作区弹层宿主（页面级单实例）：全球指数监控 / 自选池 / 数据来源简报 / 研究流水线 / 实时资讯 */}
      <WorkspaceDialogs
        refreshKey={homeRefreshKey + revision}
        onOpenSession={openSession}
        onQuickResearch={(q: string) => {
          goHome()
          window.setTimeout(() => {
            void startResearch(q)
          }, 350)
        }}
      />
      <QuestionAnswer resolution={questionResolution} onClose={()=>setQuestionResolution(null)} onSubmit={startResearch} />

      {/* QA 对话重命名 */}
      <Dialog open={qaRenameOpen} onOpenChange={setQaRenameOpen}>
        <DialogContent className="max-w-[420px] rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base">{t('qa.renamePrompt')}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={qaRenameValue}
            onChange={(e) => setQaRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && currentChat) {
                const title = qaRenameValue.trim()
                if (title) upsertQAChat({ ...currentChat, title })
                setQaRenameOpen(false)
              }
            }}
            className="h-10 rounded-[10px] border-border bg-background"
          />
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={() => setQaRenameOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              disabled={!qaRenameValue.trim() || !currentChat}
              onClick={() => {
                if (!currentChat) return
                upsertQAChat({ ...currentChat, title: qaRenameValue.trim() })
                setQaRenameOpen(false)
              }}
            >
              {t('common.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* QA 对话删除确认 */}
      <AlertDialog open={qaDeleteOpen} onOpenChange={setQaDeleteOpen}>
        <AlertDialogContent className="max-w-[440px] rounded-2xl p-6">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">{t('rail.history.delete')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('rail.history.deleteConfirm', { name: currentChat?.title ?? t('qa.newChat') })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-9 rounded-[9px] border-border bg-secondary text-foreground">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                deleteQAChatConfirmed()
              }}
              className="h-9 rounded-[9px] bg-destructive text-white hover:bg-destructive/90"
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
