// ============================================================
// Catlas · 附件共享常量与客户端校验（composer「+」添加照片和文件）
// - 客户端/服务端共用同一份白名单与上限，前后端口径一致
// - 服务端仍做权威校验（API 层），此处仅为前端预检与展示
// ============================================================

export const MAX_ATTACHMENTS = 6
export const MAX_FILE_BYTES = 8 * 1024 * 1024 // 8MB（与财报工作台 MAX_PDF_BYTES 口径一致）

/** 图片（走视觉模型转写）+ PDF（文本层抽取）+ 纯文本类（UTF-8 解码） */
export const ATTACH_MIME_WHITELIST = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
])

/** 无扩展名/浏览器未给出 mime 时按扩展名兑底 */
const EXT_MIME_FALLBACK: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
}

/** 文件选择器 accept 属性（同时用于拖拽提示文案） */
export const ATTACH_ACCEPT_ATTR =
  '.png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.md,.markdown,.csv,.json,image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/markdown,text/csv,application/json'

export function effectiveMime(file: { name: string; type: string }): string {
  if (file.type && ATTACH_MIME_WHITELIST.has(file.type)) return file.type
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const guess = EXT_MIME_FALLBACK[ext]
  return guess && ATTACH_MIME_WHITELIST.has(guess) ? guess : ''
}

export type AttachErrorCode = 'too_many' | 'too_large' | 'unsupported'

export interface AttachCheckError {
  code: AttachErrorCode
  name: string
}

export interface AttachCheckResult {
  accepted: File[]
  errors: AttachCheckError[]
}

/**
 * 追加校验：在既有附件基础上再添加一批文件
 * （超出数量/大小/白名单的文件分别给出错误码，由调用方转 i18n 文案）
 */
export function checkAttachments(existing: readonly File[], incoming: readonly File[]): AttachCheckResult {
  const accepted: File[] = []
  const errors: AttachCheckError[] = []
  let slots = MAX_ATTACHMENTS - existing.length
  for (const f of incoming) {
    if (slots <= 0) {
      errors.push({ code: 'too_many', name: f.name })
      continue
    }
    if (f.size > MAX_FILE_BYTES) {
      errors.push({ code: 'too_large', name: f.name })
      continue
    }
    if (!effectiveMime(f)) {
      errors.push({ code: 'unsupported', name: f.name })
      continue
    }
    accepted.push(f)
    slots -= 1
  }
  return { accepted, errors }
}

/** 服务端返回的附件元数据（会话/消息内引用的最小结构） */
export interface AttachmentMeta {
  id: string
  name: string
  mime: string
  size: number
  url: string
}

/** 字节数人性化（chips 展示用；zh 口径） */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function isImageMime(mime: string): boolean {
  return mime.startsWith('image/')
}
