'use client'

// V6 首屏（V2 设计包对齐）：
// eyebrow（✦ + 品牌主张，accent 陶土色）→ 衬线主标题 → 副标题 → Composer 卡片
//   （textarea + 工具行：[+ 添加照片和文件] [模式菜单] | [模型菜单] [强度] [思考] [发送]）
//   → 合规 assurance 行。推荐问题卡 / 最近研究已移至 home-view 的 home-sections。
// ChatGPT 式附件：「+」仅用于添加照片和文件（点击选文件 / 拖拽 / 粘贴截图），
//   提交时先上传至 /api/uploads，元数据随研究/问答请求下发；
//   研究工具（投资黑话词典）入口已移至侧边栏「专业工具」与全局搜索。
// 保留原有核心行为：双层标的联想（本地快照库 + /api/universe）、键盘导航、
// 生成参数真实切换（读写 mm.gen-prefs）、mm:focus-composer / mm:composer-draft 事件。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { searchStocks } from '@/lib/data/stocks'
import { currencySymbol, formatPct } from '@/lib/client-utils'
import { useToast } from '@/hooks/use-toast'
import { useI18n } from '@/lib/i18n/provider'
import { SlangDialog } from '@/components/home/slang-dialog'
import { ModePicker, ModelPicker, NewsToggle, StrengthPicker, ThinkingToggle } from '@/components/home/gen-picker'
import { VoiceInputButton } from '@/components/voice/voice-input-button'
import { useGenPrefs } from '@/hooks/use-gen-prefs'
import {
  ATTACH_ACCEPT_ATTR,
  MAX_ATTACHMENTS,
  checkAttachments,
  formatBytes,
  isImageMime,
  type AttachmentMeta,
} from '@/lib/attachments'
import { cn } from '@/lib/utils'

interface SuggestRow {
  code: string
  name: string
  market: string
  industry: string
  currency?: string
  price?: number
  changePct?: number
  fromUniverse?: boolean
}

function ChangePill({ value }: { value: number }) {
  const up = value >= 0
  return (
    <span
      className={cn(
        'num inline-flex shrink-0 items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-xs font-semibold',
        up ? 'bg-bull/10 text-bull' : 'bg-bear/10 text-bear',
      )}
    >
      {up ? '▲' : '▼'}
      {formatPct(value)}
    </span>
  )
}

export function Hero({
  onSubmit,
  initialQuery,
}: {
  onSubmit: (query: string, attachments?: AttachmentMeta[]) => Promise<void> | void
  /** 工作台全局搜索「发起研究」带回的预填问题（不自动提交） */
  initialQuery?: string
}) {
  const { t } = useI18n()
  const [prefs] = useGenPrefs()
  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)
  const [submitting, setSubmitting] = useState(false)
  const [uniRows, setUniRows] = useState<SuggestRow[]>([])
  const [slangOpen, setSlangOpen] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const { toast } = useToast()
  // 附件（ChatGPT 式「+」）：文件列表 + 本地预览 URL（图片缩略）
  const [files, setFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<Map<File, string>>(new Map())
  const [dragActive, setDragActive] = useState(false)
  const [uploadingFiles, setUploadingFiles] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  const addFiles = useCallback(
    (incoming: FileList | File[] | null) => {
      if (!incoming || incoming.length === 0) return
      const list = Array.from(incoming)
      const { accepted, errors } = checkAttachments(files, list)
      if (errors.length > 0) {
        const first = errors[0]
        const title =
          first.code === 'too_many'
            ? t('hero.attachTooMany', { max: MAX_ATTACHMENTS })
            : first.code === 'too_large'
              ? t('hero.attachTooLarge', { name: first.name.slice(0, 40) })
              : t('hero.attachUnsupported', { name: first.name.slice(0, 40) })
        const rest = errors.length - 1
        toast({ title, description: rest > 0 ? t('hero.attachMoreErrors', { count: rest }) : undefined, variant: 'destructive' })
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
    setFiles((prev) => {
      const idx = prev.indexOf(target)
      return idx >= 0 ? prev.filter((_, i) => i !== idx) : prev
    })
    setPreviews((map) => {
      const url = map.get(target)
      if (url) {
        URL.revokeObjectURL(url)
        const nm = new Map(map)
        nm.delete(target)
        return nm
      }
      return map
    })
  }, [])

  // 卸载时回收预览 object URL
  useEffect(() => {
    return () => {
      previews.forEach((url) => URL.revokeObjectURL(url))
    }
     
  }, [])

  // 侧栏「新建对话 / 投委会研究」→ 回首页并聚焦输入框
  useEffect(() => {
    const onFocus = () => taRef.current?.focus()
    window.addEventListener('mm:focus-composer', onFocus)
    return () => window.removeEventListener('mm:focus-composer', onFocus)
  }, [])

  // 全局搜索「直接研究」→ 预填问题并聚焦（不自动提交）
  useEffect(() => {
    if (!initialQuery) return
    setValue(initialQuery)
    window.setTimeout(() => {
      const el = taRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 120)
  }, [initialQuery])

  // 黑话词典弹层事件
  useEffect(() => {
    const onSlang = () => setSlangOpen(true)
    window.addEventListener('mm:open-slang', onSlang)
    return () => window.removeEventListener('mm:open-slang', onSlang)
  }, [])

  // textarea 自适应高度（82px 起，上限 215px，原型 .question）
  const resize = useCallback(() => {
    const el = taRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(215, Math.max(82, el.scrollHeight))}px`
  }, [])

  // 全球热门标的快照库联想：250ms 防抖；联想失败静默（本地库仍可用）
  useEffect(() => {
    const q = value.trim()
    if (q.length < 2 || q.includes('\n')) {
      setUniRows([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/universe?q=${encodeURIComponent(q)}&limit=6`, { cache: 'no-store' })
        const data = (await res.json().catch(() => null)) as
          | { hits?: { code: string; name: string; market: string; industry: string | null }[] }
          | null
        if (!cancelled && res.ok && data?.hits) {
          setUniRows(
            data.hits.map((h) => ({
              code: h.code,
              name: h.name,
              market: h.market,
              industry: h.industry ?? '热门标的',
              fromUniverse: true,
            })),
          )
        }
      } catch {
        // 联想失败静默：本地快照库联想仍然可用
      }
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [value])

  // 双层合并：本地精选在前，宇宙库按代码去重在后
  const suggestions = useMemo<SuggestRow[]>(() => {
    const q = value.trim()
    if (!q) return []
    const local = searchStocks(q, 6).map((h) => ({
      code: h.code,
      name: h.name,
      market: h.market,
      industry: h.industry,
      currency: h.currency,
      price: h.price,
      changePct: h.changePct,
      fromUniverse: false,
    }))
    const localCodes = new Set(local.map((h) => h.code))
    const remote = uniRows.filter((h) => !localCodes.has(h.code))
    return [...local, ...remote].slice(0, 10)
  }, [value, uniRows])

  const showList = open && suggestions.length > 0

  const fire = useCallback(
    async (q: string) => {
      const query = q.trim()
      if (!query) {
        toast({
          title: t('hero.emptyInput'),
          description: t('hero.emptyInputExample'),
          variant: 'destructive',
        })
        return
      }
      setOpen(false)
      setActiveIdx(-1)
      try {
        setSubmitting(true)
        // 附件先行上传（元数据随研究/问答请求下发）；失败则中止本次提交
        let attachments: AttachmentMeta[] | undefined
        if (files.length > 0) {
          setUploadingFiles(true)
          try {
            const fd = new FormData()
            for (const f of files) fd.append('files', f)
            const res = await fetch('/api/uploads', { method: 'POST', body: fd })
            const data = (await res.json().catch(() => null)) as { attachments?: AttachmentMeta[]; error?: string } | null
            if (!res.ok || !data?.attachments?.length) {
              if (res.status === 401) {
                toast({ title: t('hero.attachLogin'), variant: 'destructive' })
              } else {
                toast({
                  title: t('hero.attachUploadFailed'),
                  description: data?.error ?? t('home.common.retryLater'),
                  variant: 'destructive',
                })
              }
              return
            }
            attachments = data.attachments
          } finally {
            setUploadingFiles(false)
          }
        }
        await onSubmit(query, attachments)
        // 提交成功：清空附件（已随请求落库/下发），回收预览 object URL
        setFiles((prev) => {
          if (prev.length === 0) return prev
          setPreviews((map) => {
            map.forEach((url) => URL.revokeObjectURL(url))
            return new Map()
          })
          return []
        })
      } catch (e) {
        toast({
          title: t('home.composer.submitFailedTitle'),
          description: e instanceof Error ? e.message : t('home.common.retryLater'),
          variant: 'destructive',
        })
      } finally {
        setSubmitting(false)
      }
    },
    [onSubmit, toast, t, files],
  )

  /** 填充草稿并聚焦（推荐问题卡 / 全局搜索共用） */
  const applyDraft = useCallback(
    (q: string) => {
      setValue(q)
      window.setTimeout(() => {
        const el = taRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(q.length, q.length)
        resize()
      }, 0)
    },
    [resize],
  )

  /** 语音转写注入：追加到现有草稿（空格分隔），焦点回到输入框且光标置于末尾 */
  const appendTranscript = useCallback(
    (text: string) => {
      setValue((prev) => (prev.trim() ? `${prev.replace(/\s+$/, '')} ${text}` : text))
      setOpen(false)
      setActiveIdx(-1)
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

  // 推荐问题卡 / 全局搜索「直接研究」→ 预填问题并聚焦（不自动提交）
  useEffect(() => {
    const onDraft = (e: Event) => {
      const q = (e as CustomEvent<{ query: string }>).detail?.query
      if (q) applyDraft(q)
    }
    window.addEventListener('mm:composer-draft', onDraft)
    return () => window.removeEventListener('mm:composer-draft', onDraft)
  }, [applyDraft])
  const fillFromHit = (hit: SuggestRow) => {
    const q = t('home.composer.researchFromHit', { name: hit.name, code: hit.code })
    setValue(q)
    setOpen(false)
    setActiveIdx(-1)
    window.setTimeout(resize, 0)
    return q
  }

  /** 填充并直接发起研究（键盘 Enter 选中） */
  const choose = (hit: SuggestRow) => {
    void fire(fillFromHit(hit))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (suggestions.length > 0) {
        setOpen(true)
        setActiveIdx((i) => Math.min(i + 1, suggestions.length - 1))
      }
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(i - 1, -1))
      return
    }
    if (e.key === 'Enter') {
      if (e.shiftKey) return // Shift+Enter 换行
      e.preventDefault()
      if (showList && activeIdx >= 0 && suggestions[activeIdx]) {
        choose(suggestions[activeIdx])
      } else {
        void fire(value)
      }
      return
    }
    if (e.key === 'Escape') {
      setOpen(false)
      setActiveIdx(-1)
    }
  }

  return (
    <section id="research-desk" className="scroll-mt-[92px]">
      <div className="mx-auto flex w-full max-w-[742px] flex-col px-1 pb-8 pt-[clamp(40px,9vh,110px)] max-[640px]:px-3">
        {/* Hero 文案区 */}
        <div className="text-center">
          <p className="eyebrow flex items-center justify-center gap-2 text-xs font-semibold tracking-[0.02em] text-primary">
            <Sparkles className="size-3.5 shrink-0" aria-hidden />
            {t('hero.kicker')}
          </p>
          <h1 className="font-display mt-4 text-[clamp(30px,3.2vw,43px)] font-semibold leading-[1.4] text-foreground max-[640px]:text-[clamp(28px,7vw,36px)]">
            {t('hero.title')}
          </h1>
        </div>

        {/* Composer：textarea + 工具行（role=combobox，联想列表 listbox）；拖拽/粘贴添加附件 */}
        <div
          className="relative mt-[30px] w-full"
          role="combobox"
          aria-expanded={showList}
          aria-haspopup="listbox"
          aria-controls="composer-suggestions"
          onDragEnter={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            dragDepth.current += 1
            setDragActive(true)
          }}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
          }}
          onDragLeave={(e) => {
            e.preventDefault()
            dragDepth.current = Math.max(0, dragDepth.current - 1)
            if (dragDepth.current === 0) setDragActive(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            dragDepth.current = 0
            setDragActive(false)
            addFiles(e.dataTransfer.files)
          }}
        >
          <div
            className={cn(
              'flex flex-col rounded-[18px] border bg-card p-[15px] shadow-[var(--glow)] transition-[border-color,box-shadow] duration-200 focus-within:border-primary/60 focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_6%,transparent),var(--glow)] max-[640px]:rounded-2xl max-[640px]:p-3',
              dragActive ? 'border-primary/70' : 'border-input',
            )}
          >
            {/* 附件 chips（ChatGPT 式：缩略图/图标 + 名称 + 大小 + 移除） */}
            {files.length > 0 && (
              <ul className="mb-2.5 flex flex-wrap gap-2" aria-label={t('hero.attachListAria')}>
                {files.map((f, i) => {
                  const preview = previews.get(f)
                  return (
                    <li
                      key={`${f.name}-${f.size}-${i}`}
                      className="group relative flex max-w-[220px] items-center gap-2 rounded-[10px] border border-border bg-secondary py-1.5 ps-1.5 pe-7"
                    >
                      {preview ? (
                        // 本地预览 object URL（未上传前）
                         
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
            <label htmlFor="research-question" className="sr-only">
              {t('home.composer.inputAria')}
            </label>
            <textarea
              ref={taRef}
              id="research-question"
              rows={3}
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setOpen(true)
                setActiveIdx(-1)
                resize()
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => {
                // 稍作延迟，避免与下拉点击竞争
                window.setTimeout(() => setOpen(false), 150)
              }}
              onKeyDown={handleKeyDown}
              onPaste={(e) => {
                // 截图/复制文件直接加入附件（ChatGPT 同款）
                const pasted = e.clipboardData?.files
                if (pasted && pasted.length > 0) {
                  e.preventDefault()
                  addFiles(pasted)
                }
              }}
              placeholder={t('hero.placeholder')}
              aria-controls="composer-suggestions"
              aria-autocomplete="list"
              aria-activedescendant={activeIdx >= 0 ? `composer-opt-${activeIdx}` : undefined}
              autoComplete="off"
              disabled={submitting}
              className="min-h-[82px] w-full resize-none border-0 bg-transparent px-0.5 pb-2.5 pt-0.5 text-[15px] leading-7 tracking-[0.01em] text-foreground shadow-none outline-none placeholder:text-muted-foreground/70 focus-visible:ring-0 disabled:opacity-60"
            />

            {/* 工具行：左侧（附件 / 模式） 右侧（模型 / 强度 / 思考 / 发送） */}
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {submitting ? (
                  <span className="micro-label inline-flex items-center gap-1.5 px-1">
                    <span aria-hidden className="led text-pending" />
                    {uploadingFiles ? t('hero.attachUploading') : t('hero.submitting')}
                  </span>
                ) : (
                  <>
                    {/* ChatGPT 式「+」：添加照片和文件（研究工具入口已移至侧边栏专业工具） */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          title={t('hero.attach')}
                          aria-label={t('hero.attach')}
                          className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] border border-border text-tsec outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                        >
                          <Plus className="size-4" aria-hidden />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-64 rounded-xl p-1.5">
                        <DropdownMenuItem
                          onClick={() => fileInputRef.current?.click()}
                          className="items-center gap-2.5 rounded-lg py-2.5 focus:bg-accent/60"
                        >
                          <Paperclip className="me-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
                          <span className="flex min-w-0 flex-col">
                            <span className="text-[13px] font-medium">{t('hero.attach')}</span>
                            <span className="truncate text-[11px] text-muted-foreground">{t('hero.attachHint')}</span>
                          </span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {/* 隐藏文件选择器（点击 + / 菜单项触发；拖拽与粘贴不走此处） */}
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
                        e.target.value = '' // 允许重复选择同一文件
                      }}
                    />
                    <ModePicker />
                  </>
                )}
              </div>
              <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                {!submitting && (
                  <>
                    <ModelPicker />
                    {/* 强度/思考为进阶参数：移动端（<640px）按 Claude App 范式隐藏，
                        保持 composer 工具行单行极简（设置弹窗内仍可调） */}
                    <span className="hidden items-center gap-1.5 min-[640px]:flex">
                      <StrengthPicker />
                    </span>
                    <span className="hidden items-center gap-1.5 min-[640px]:flex">
                      <NewsToggle />
                    </span>
                    <span className="hidden items-center gap-1.5 min-[640px]:flex">
                      <ThinkingToggle />
                    </span>
                  </>
                )}
                {!submitting && <VoiceInputButton onTranscript={appendTranscript} />}
                <button
                  type="button"
                  disabled={submitting || !value.trim()}
                  onClick={() => void fire(value)}
                  title={prefs.mode === 'qa' ? t('gen.submitQA') : t('hero.submit')}
                  aria-label={prefs.mode === 'qa' ? t('gen.submitQA') : t('hero.submit')}
                  className="ms-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-[background,transform,opacity] duration-150 hover:-translate-y-px hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0"
                >
                  {submitting ? (
                    <Loader2 className="size-4.5 animate-spin" aria-hidden />
                  ) : (
                    <ArrowUp className="size-4.5" strokeWidth={2.25} aria-hidden />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* 双层标的联想（保留原行为：点击仅填充，Enter 选中并直接发起） */}
          {showList && (
            <ul
              id="composer-suggestions"
              role="listbox"
              aria-label={t('home.composer.suggestListAria')}
              className="nice-scroll absolute left-0 right-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-[var(--glow)]"
            >
              {suggestions.map((hit, i) => (
                <li
                  key={`${hit.code}-${hit.fromUniverse ? 'u' : 'l'}`}
                  id={`composer-opt-${i}`}
                  role="option"
                  aria-selected={i === activeIdx}
                >
                  <button
                    type="button"
                    // mousedown 先于 textarea blur 触发
                    onMouseDown={(e) => {
                      e.preventDefault()
                      fillFromHit(hit)
                    }}
                    onMouseEnter={() => setActiveIdx(i)}
                    className={cn(
                      'flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-transparent px-3 py-2 text-start transition-colors',
                      i === activeIdx ? 'border-border/60 bg-accent/50' : 'hover:bg-accent/30',
                    )}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="flex items-baseline gap-2">
                        <span className="truncate text-sm font-semibold">{hit.name}</span>
                        <span className="num shrink-0 text-xs text-muted-foreground">{hit.code}</span>
                        <span className="micro-label shrink-0 rounded-sm border border-border/70 px-1 py-px text-xs">
                          {hit.market}
                        </span>
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{hit.industry}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {hit.price != null ? (
                        <>
                          <span className="num text-sm">
                            {currencySymbol(hit.currency ?? 'CNY')}
                            {hit.price}
                          </span>
                          <ChangePill value={hit.changePct ?? 0} />
                        </>
                      ) : (
                        <span className="num text-xs text-muted-foreground/70">{t('home.composer.quoteOnResearch')}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 合规 assurance 行（原型 .helper-note） */}
        <p className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-[11px] tracking-[0.01em] text-subtle max-[640px]:px-4">
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
          <span>{t('home.helperNote')}</span>
        </p>
      </div>

      {/* 股票黑话大词典弹层（侧边栏「专业工具」/ 全局搜索入口共用） */}
      <SlangDialog open={slangOpen} onOpenChange={setSlangOpen} />
    </section>
  )
}
