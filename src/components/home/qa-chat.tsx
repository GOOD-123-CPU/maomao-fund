'use client'

// 普通对话视图（V6 · V2 设计包 chat-page 对齐版）
// - 头部：eyebrow「CATLAS / CONVERSATION」+ 衬线标题 + 模式 chip（普通对话）+ 置顶/归档 soft chip
//   + 右侧动作（转为投委会研究议题 / 更多操作菜单）
// - 消息流：用户右（surface2 气泡，16px 圆角收尾角）/ 助手左（paper 气泡）；角色标签「你 / 助手」
//   用户消息内附附件 chips（ChatGPT 式「+」上传，缩略图/文件名）
// - 底部 composer：paper 卡片 + 「+」添加照片和文件 + Ctrl/⌘+Enter 发送提示 + 发送按钮（文字+箭头）
// - 无流水线阶段条；秒级对话（与标准/深度研究的流水线视图显著区分）

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Archive,
  Cpu,
  FileText,
  Loader2,
  MoreHorizontal,
  PencilLine,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useI18n } from '@/lib/i18n/provider'
import { useGenPrefs } from '@/hooks/use-gen-prefs'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ModelPicker, NewsToggle, ThinkingToggle } from '@/components/home/gen-picker'
import { VoiceInputButton } from '@/components/voice/voice-input-button'
import { getModelSpec, STRENGTHS } from '@/lib/ai/model-catalog'
import {
  ATTACH_ACCEPT_ATTR,
  MAX_ATTACHMENTS,
  checkAttachments,
  formatBytes,
  isImageMime,
  type AttachmentMeta,
} from '@/lib/attachments'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import type { QAMessage } from '@/lib/client/qa-chats'

export type { QAMessage }

export function QAChatView({
  messages,
  busy,
  onSend,
  title,
  createdAt,
  pinned,
  archived,
  onNew,
  onRename,
  onArchive,
  onDelete,
  onToCommittee,
}: {
  messages: QAMessage[]
  busy: boolean
  onSend: (q: string, attachments?: AttachmentMeta[]) => void
  /** 会话标题（首问截断；空态用占位标题） */
  title: string
  /** 创建时间（已格式化字符串；空态不显示） */
  createdAt?: string
  pinned?: boolean
  archived?: boolean
  /** 新建对话 */
  onNew: () => void
  /** 重命名（弹窗由宿主页管理） */
  onRename: () => void
  /** 归档 / 恢复 */
  onArchive: () => void
  /** 删除（确认由宿主页管理） */
  onDelete: () => void
  /** 把当前对话的问题转为投委会研究议题（标准研究） */
  onToCommittee: () => void
}) {
  const { t } = useI18n()
  const { toast } = useToast()
  // 生成偏好实时读取：对话中途切换模型/思考/资讯，下一次提问即生效（请求层每次取最新 prefs）
  const [genPrefs] = useGenPrefs()
  const currentModel = getModelSpec(genPrefs.modelId)
  const [value, setValue] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  // 附件（与首页 composer 同款：文件列表 + 本地预览 + 上传在 onSend 侧完成）
  const [files, setFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<Map<File, string>>(new Map())
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const addFiles = useCallback(
    (incoming: FileList | File[] | null) => {
      if (!incoming || incoming.length === 0) return
      const { accepted, errors } = checkAttachments(files, Array.from(incoming))
      if (errors.length > 0) {
        const first = errors[0]
        const title =
          first.code === 'too_many'
            ? t('hero.attachTooMany', { max: MAX_ATTACHMENTS })
            : first.code === 'too_large'
              ? t('hero.attachTooLarge', { name: first.name.slice(0, 40) })
              : t('hero.attachUnsupported', { name: first.name.slice(0, 40) })
        toast({ title, variant: 'destructive' })
      }
      if (accepted.length === 0) return
      setFiles((prev) => {
        const next = [...prev, ...accepted]
        setPreviews((map) => {
          const nm = new Map(map)
          for (const f of accepted) {
            if (isImageMime(f.type)) nm.set(f, URL.createObjectURL(f))
          }
          return nm
        })
        return next
      })
    },
    [files, toast, t],
  )

  const removeFile = useCallback((target: File) => {
    setFiles((prev) => prev.filter((f) => f !== target))
    setPreviews((map) => {
      const url = map.get(target)
      if (!url) return map
      URL.revokeObjectURL(url)
      const nm = new Map(map)
      nm.delete(target)
      return nm
    })
  }, [])

  useEffect(() => {
    return () => {
      previews.forEach((url) => URL.revokeObjectURL(url))
    }
     
  }, [])

  // 新消息自动滚动到底
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, busy])

  // composer 自适应高度
  const resize = useCallback(() => {
    const el = taRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(160, el.scrollHeight)}px`
  }, [])

  /** 语音转写注入：追加到现有草稿（空格分隔），焦点回到输入框且光标置于末尾 */
  const appendTranscript = useCallback(
    (text: string) => {
      setValue((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')} ${text}` : text))
      window.setTimeout(() => {
        const el = taRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
        resize()
      }, 0)
    },
    [resize],
  )

  const fire = async () => {
    const q = value.trim()
    if (!q || busy) return
    let attachments: AttachmentMeta[] | undefined
    if (files.length > 0) {
      setUploading(true)
      try {
        const fd = new FormData()
        for (const f of files) fd.append('files', f)
        const res = await fetch('/api/uploads', { method: 'POST', body: fd })
        const data = (await res.json().catch(() => null)) as { attachments?: AttachmentMeta[]; error?: string } | null
        if (!res.ok || !data?.attachments?.length) {
          toast({
            title: res.status === 401 ? t('hero.attachLogin') : t('hero.attachUploadFailed'),
            description: res.status === 401 ? undefined : (data?.error ?? undefined),
            variant: 'destructive',
          })
          setUploading(false)
          return
        }
        attachments = data.attachments
      } catch {
        toast({ title: t('hero.attachUploadFailed'), variant: 'destructive' })
        setUploading(false)
        return
      }
    }
    setValue('')
    if (taRef.current) taRef.current.style.height = 'auto'
    setFiles((prev) => {
      if (prev.length > 0) {
        setPreviews((map) => {
          map.forEach((url) => URL.revokeObjectURL(url))
          return new Map()
        })
      }
      return []
    })
    setUploading(false)
    onSend(q, attachments)
  }

  return (
    <div className="chat-page mx-auto w-full max-w-[900px] px-4 pb-[26px] max-[760px]:px-4 sm:px-6">
      <div className="chat-shell mx-auto flex min-h-[calc(100vh-160px)] max-w-[760px] flex-col">
        {/* 头部（原型 .chat-header） */}
        <div className="mt-5 mb-[30px] flex flex-wrap items-start justify-between gap-5 max-[760px]:mt-3 max-[760px]:mb-[21px]">
          <div className="min-w-0">
            <p className="eyebrow text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              {t('qa.eyebrow')}
            </p>
            <h1 className="font-display mt-2.5 mb-2.5 line-clamp-2 text-[28px] font-semibold leading-[1.3] text-foreground max-[760px]:text-[23px]">
              <bdi>{title || t('qa.newChat')}</bdi>
            </h1>
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-subtle">
              <span className="mode-chip rounded-full bg-accent-faint px-2.5 py-1 text-[11px] font-semibold text-primary">
                {t('gen.mode.qa')}
              </span>
              {/* 当前模型 chip：对话界面模型可见（点击下方工具行中的模型名可随时切换） */}
              <span className="mode-chip inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                <Cpu className="size-3 shrink-0" aria-hidden />
                {currentModel.label}
              </span>
              {pinned && (
                <span className="soft-chip rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
                  {t('qa.pinnedChip')}
                </span>
              )}
              {archived && (
                <span className="soft-chip rounded-full bg-accent px-2 py-0.5 text-[10px] text-muted-foreground">
                  {t('qa.archivedChip')}
                </span>
              )}
              {createdAt && <span>{t('qa.created', { date: createdAt })}</span>}
            </div>
          </div>
          <div className="chat-actions flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onNew}
              disabled={busy}
              className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50"
            >
              {t('qa.newChat')}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t('rail.history.itemMenu', { name: title })}
                  className="flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <MoreHorizontal className="size-4" aria-hidden />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
                <DropdownMenuItem onClick={onRename} className="rounded-lg text-xs">
                  <PencilLine className="me-2 size-4 text-muted-foreground" aria-hidden />
                  {t('rail.history.rename')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onArchive} className="rounded-lg text-xs">
                  <Archive className="me-2 size-4 text-muted-foreground" aria-hidden />
                  {archived ? t('rail.history.restore') : t('rail.history.archive')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onDelete} className="rounded-lg text-xs text-destructive focus:text-destructive">
                  <Trash2 className="me-2 size-4" aria-hidden />
                  {t('rail.history.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* 消息区（原型 .chat-message-stream / .message-row / .message-bubble） */}
        <div
          ref={scrollRef}
          className="nice-scroll mb-[27px] flex min-h-0 flex-1 flex-col gap-[22px] overflow-y-auto pb-4"
          role="log"
          aria-live="polite"
          aria-label={t('qa.logAria')}
        >
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <p className="font-display text-2xl font-semibold tracking-tight">{t('qa.emptyTitle')}</p>
            </div>
          ) : (
            <>
              {messages.map((m) =>
                m.role === 'user' ? (
                  <div key={m.id} className="message-row flex max-w-[88%] flex-col gap-[7px] self-end items-end">
                    <span className="px-0.5 text-[11px] font-semibold text-subtle">{t('qa.roleUser')}</span>
                    {m.attachments && m.attachments.length > 0 && (
                      <ul className="flex flex-wrap justify-end gap-1.5" aria-label={t('hero.attachListAria')}>
                        {m.attachments.map((a) => (
                          <li
                            key={a.id}
                            className="flex max-w-[200px] items-center gap-2 rounded-[10px] border border-border bg-secondary py-1 ps-1 pe-2.5"
                          >
                            {isImageMime(a.mime) ? (
                               
                              <img src={a.url} alt={a.name.slice(0, 40)} className="size-7 shrink-0 rounded-md border border-border object-cover" />
                            ) : (
                              <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground">
                                <FileText className="size-3.5" aria-hidden />
                              </span>
                            )}
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate text-[11px] font-medium text-foreground">{a.name}</span>
                              <span className="num text-[10px] text-subtle">{formatBytes(a.size)}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="whitespace-pre-wrap rounded-[16px] rounded-ee-[4px] border border-border bg-secondary px-[18px] py-[15px] text-[13px] leading-[1.85] [overflow-wrap:anywhere] text-foreground">
                      {m.content}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="message-row flex max-w-[92%] flex-col gap-[7px] self-start items-start">
                    <span className="px-0.5 text-[11px] font-semibold text-subtle">{t('qa.roleAssistant')}</span>
                    <div
                      className={cn(
                        'whitespace-pre-wrap rounded-[16px] rounded-es-[4px] border border-border bg-card px-[18px] py-[15px] text-[13px] leading-[1.85] [overflow-wrap:anywhere] shadow-[0_5px_15px_rgb(0_0_0/2%)]',
                        m.error && 'border-destructive/40 bg-destructive/10',
                      )}
                    >
                      {m.content}
                    </div>
                    {!m.error && (m.modelLabel || m.strength) && (
                      <p className="micro-label ps-2 text-[10px]">
                        {m.modelLabel}
                        {m.strength ? ` · ${m.strength}` : ''}
                      </p>
                    )}
                  </div>
                ),
              )}
              {busy && (
                <div className="flex items-center gap-2 self-start ps-2 text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  <span className="micro-label">{t('qa.thinking')}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* 追问 composer（原型 .chat-compose；「+」添加照片和文件） */}
        <div
          className="chat-compose mt-auto rounded-[17px] border border-border bg-card p-[15px] shadow-[var(--glow)] transition-colors focus-within:border-primary/60"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) e.preventDefault()
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            addFiles(e.dataTransfer.files)
          }}
        >
          {files.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-2" aria-label={t('hero.attachListAria')}>
              {files.map((f, i) => {
                const preview = previews.get(f)
                return (
                  <li
                    key={`${f.name}-${f.size}-${i}`}
                    className="relative flex max-w-[220px] items-center gap-2 rounded-[10px] border border-border bg-secondary py-1.5 ps-1.5 pe-7"
                  >
                    {preview ? (
                       
                      <img src={preview} alt={f.name.slice(0, 40)} className="size-8 shrink-0 rounded-md border border-border object-cover" />
                    ) : (
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground">
                        <FileText className="size-4" aria-hidden />
                      </span>
                    )}
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[11px] font-medium text-foreground">{f.name}</span>
                      <span className="num text-[10px] text-subtle">{formatBytes(f.size)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFile(f)}
                      title={t('hero.attachRemove')}
                      aria-label={`${t('hero.attachRemove')}: ${f.name.slice(0, 40)}`}
                      className="absolute end-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-background/80 text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                    >
                      <X className="size-3" aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <textarea
            ref={taRef}
            rows={2}
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              resize()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void fire()
                return
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void fire()
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData?.files
              if (pasted && pasted.length > 0) {
                e.preventDefault()
                addFiles(pasted)
              }
            }}
            placeholder={t('qa.placeholder')}
            aria-label={t('qa.inputAria')}
            disabled={busy || uploading}
            className="max-h-[160px] min-h-[52px] w-full resize-none border-0 bg-transparent px-0 py-0.5 text-[13px] leading-6 text-foreground shadow-none outline-none placeholder:text-subtle focus-visible:ring-0 disabled:opacity-60"
          />
          {/* 模型工具行：对话进行中可随时切换模型 / 思考 / 实时资讯（每次提问实时读取最新偏好） */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <ModelPicker />
            <ThinkingToggle />
            <NewsToggle />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-subtle">
            <span className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title={t('hero.attach')}
                aria-label={t('hero.attach')}
                disabled={busy || uploading}
                className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border border-border text-tsec outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
              </button>
              <VoiceInputButton disabled={busy || uploading} className="size-8 rounded-[9px]" onTranscript={appendTranscript} />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ATTACH_ACCEPT_ATTR}
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  addFiles(e.target.files)
                  e.target.value = ''
                }}
              />
              <span className="min-w-0 truncate">{uploading ? t('hero.attachUploading') : t('qa.sendWithShortcut')}</span>
            </span>
            <button
              type="button"
              disabled={busy || uploading || !value.trim()}
              onClick={() => void fire()}
              aria-label={t('qa.sendAria')}
              className="primary-btn inline-flex h-9 items-center gap-2 rounded-[9px] bg-primary px-3.5 text-xs font-semibold text-primary-foreground outline-none transition-[background,opacity] hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy || uploading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
              <span>{t('qa.send')}</span>
              <ArrowUp className="size-3.5" strokeWidth={2.25} aria-hidden />
            </button>
          </div>
        </div>
        <p className="mt-2 text-center text-[10px] text-subtle">{t('qa.composeFoot')}</p>
      </div>
    </div>
  )
}

/** 模型/强度标注文案（page 层组装用） */
export function qaMetaLabel(modelId: string, strength: string, tLabel: (key: string) => string): string {
  const spec = getModelSpec(modelId)
  const s = STRENGTHS.find((x) => x.id === strength)
  return `${spec.label} · ${s ? tLabel(s.labelKey) : ''}`
}
