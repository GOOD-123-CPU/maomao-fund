'use client'

// ============================================================
// Catlas V6 · 客户端会话存储层（V2 设计包「对话历史 · 按研究模式」落地）
// - QAChatStore：普通对话（QA）本地持久化 —— V2 原型将对话记录保存在浏览器本地；
//   本项目普通问答为轻量 LLM 直答（不建研究会话），故本地存储与原型语义一致。
// - SessionUiStore：研究会话的界面元数据 overlay（重命名 / 置顶 / 归档 / 分类）。
//   真实会话数据仍以服务端 /api/research 为准，本 store 只存用户偏好层，
//   键 mm.session-ui = Record<sessionId, SessionUiMeta>，不覆盖服务端事实。
// 两者均：localStorage 持久化 + 跨标签页 storage 事件 + 自定义事件广播，
// useSyncExternalStore 可直接订阅。
// ============================================================

/** QA 消息（与视图层共享的最小结构；避免视图 ↔ store 循环依赖） */
export interface QAMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  modelLabel?: string
  strength?: string
  error?: boolean
  /** 用户消息携带的附件元数据（Composer「+」上传后的服务端引用） */
  attachments?: { id: string; name: string; mime: string; size: number; url: string }[]
}

export interface QAChatMeta {
  id: string
  title: string
  mode: 'chat'
  createdAt: string
  updatedAt: string
  messages: QAMessage[]
  /** 置顶（组内排序前置） */
  pinned?: boolean
  /** 归档时间（非空 = 已归档，从活跃分组隐藏） */
  archivedAt?: string | null
}

const QA_KEY = 'mm.qa-chats'
export const QA_CHATS_EVENT = 'mm:qa-chats-change'

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function readChats(): QAChatMeta[] {
  try {
    return safeParse<QAChatMeta[]>(window.localStorage.getItem(QA_KEY), [])
  } catch {
    return []
  }
}

function writeChats(chats: QAChatMeta[]) {
  try {
    window.localStorage.setItem(QA_KEY, JSON.stringify(chats))
  } catch {
    /* 隐私模式等场景静默降级 */
  }
  qaCache = null
  window.dispatchEvent(new Event(QA_CHATS_EVENT))
}

/** useSyncExternalStore getSnapshot 需稳定引用：缓存排序结果，写入时失效 */
let qaCache: QAChatMeta[] | null = null

/** 全部 QA 会话（updatedAt 倒序） */
export function listQAChats(): QAChatMeta[] {
  if (!qaCache) qaCache = [...readChats()].sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1))
  return qaCache
}

export function getQAChat(id: string): QAChatMeta | null {
  return readChats().find((c) => c.id === id) ?? null
}

/** 新建或更新（按 id）；title 由调用方维护（首问截断） */
export function upsertQAChat(chat: QAChatMeta) {
  const chats = readChats()
  const idx = chats.findIndex((c) => c.id === chat.id)
  if (idx >= 0) chats[idx] = chat
  else chats.push(chat)
  writeChats(chats)
}

export function deleteQAChat(id: string) {
  writeChats(readChats().filter((c) => c.id !== id))
}

/** 订阅变更（跨标签页 + 本页广播），返回取消函数 */
export function subscribeQAChats(callback: () => void) {
  const wrapped = () => {
    qaCache = null // 其他标签页 storage 变更后失效缓存
    callback()
  }
  window.addEventListener('storage', wrapped)
  window.addEventListener(QA_CHATS_EVENT, wrapped)
  return () => {
    window.removeEventListener('storage', wrapped)
    window.removeEventListener(QA_CHATS_EVENT, wrapped)
  }
}

export function newQAChatId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  } catch {
    /* 降级 */
  }
  return `qa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 会话标题：取首问前 28 字符 */
export function qaTitleFrom(question: string): string {
  const q = question.replace(/\s+/g, ' ').trim()
  return q.length > 28 ? `${q.slice(0, 28)}…` : q || '新对话'
}

// ============================================================
// SessionUiStore —— 研究会话界面元数据 overlay
// ============================================================

export type SessionUiMode = 'chat' | 'standard' | 'deep'

export interface SessionUiMeta {
  /** 用户自定义标题（重命名） */
  title?: string
  /** 置顶（组内排序前置） */
  pinned?: boolean
  /** 归档时间（null/undefined = 未归档） */
  archivedAt?: string | null
  /** 分类覆盖（对话历史分组；不影响服务端流水线参数） */
  mode?: SessionUiMode
}

const UI_KEY = 'mm.session-ui'
export const SESSION_UI_EVENT = 'mm:session-ui-change'

type SessionUiMap = Record<string, SessionUiMeta>

function readUi(): SessionUiMap {
  try {
    return safeParse<SessionUiMap>(window.localStorage.getItem(UI_KEY), {})
  } catch {
    return {}
  }
}

function writeUi(map: SessionUiMap) {
  try {
    window.localStorage.setItem(UI_KEY, JSON.stringify(map))
  } catch {
    /* 静默降级 */
  }
  uiCache = null
  window.dispatchEvent(new Event(SESSION_UI_EVENT))
}

/** useSyncExternalStore getSnapshot 需稳定引用：缓存，写入时失效 */
let uiCache: SessionUiMap | null = null

export function getSessionUiMap(): SessionUiMap {
  if (!uiCache) uiCache = readUi()
  return uiCache
}

export function getSessionUi(id: string): SessionUiMeta | undefined {
  return readUi()[id]
}

export function updateSessionUi(id: string, patch: SessionUiMeta) {
  const map = readUi()
  map[id] = { ...map[id], ...patch }
  // 全空元数据清理，避免无界增长
  const meta = map[id]
  if (meta.title === undefined && meta.pinned === undefined && meta.archivedAt === undefined && meta.mode === undefined) {
    delete map[id]
  }
  writeUi(map)
}

export function removeSessionUi(id: string) {
  const map = readUi()
  if (map[id]) {
    delete map[id]
    writeUi(map)
  }
}

export function subscribeSessionUi(callback: () => void) {
  const wrapped = () => {
    uiCache = null // 其他标签页 storage 变更后失效缓存
    callback()
  }
  window.addEventListener('storage', wrapped)
  window.addEventListener(SESSION_UI_EVENT, wrapped)
  return () => {
    window.removeEventListener('storage', wrapped)
    window.removeEventListener(SESSION_UI_EVENT, wrapped)
  }
}
