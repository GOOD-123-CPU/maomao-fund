'use client'

// ============================================================
// LanguagePicker · 带搜索的语言选择器（只列完整覆盖语言）
// - 弹出式列表；每项展示语言自称 + 当前界面语言下的名称
// - 地区变体明确标识；支持自称 / 名称 / 代码检索；不使用国旗
// - 键盘可达（↑↓ Enter Esc）；选中立即回调并保留焦点在触发器
// ============================================================

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { DEFAULT_LANG, LANGUAGES, type LangEntry } from '@/lib/i18n/catalog'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'

export interface LanguagePickerProps {
  /** 当前选中语言代码（'' 表示未设置，例如「跟随界面语言」） */
  value: string
  onChange: (code: string) => void
  /** 顶部追加的「跟随界面语言」选项（输出语言/地区格式选择器使用） */
  followOption?: string
  /** 触发器附加说明（如地区格式跟随提示） */
  triggerHint?: string
  ariaLabel: string
}

/** 简易模糊匹配：自称 / 中文名 / 代码（大小写不敏感） */
function matchLang(l: LangEntry, q: string): boolean {
  const s = q.trim().toLowerCase()
  if (!s) return true
  return (
    l.native.toLowerCase().includes(s) ||
    l.name.toLowerCase().includes(s) ||
    l.code.toLowerCase().includes(s) ||
    l.tag.toLowerCase().includes(s)
  )
}

export function LanguagePicker({ value, onChange, followOption, triggerHint, ariaLabel }: LanguagePickerProps) {
  const { t, lang } = useI18n()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const rows = useMemo(() => {
    const list = LANGUAGES.filter((l) => matchLang(l, query))
    if (followOption) {
      return [
        { code: '', native: followOption, name: '', dir: 'ltr' as const },
        ...list,
      ]
    }
    return list
  }, [query, followOption])

  // 打开时聚焦搜索框；外部点击 / Esc 关闭（焦点返回触发器）
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])


  const current = LANGUAGES.find((l) => l.code === value)
  const triggerLabel = value === '' && followOption ? followOption : (current?.native ?? t('settings.followUi'))

  const commit = (code: string) => {
    onChange(code)
    setOpen(false)
    // 焦点留在设置区域（§8.2），屏幕阅读器可感知触发器上的新值
    window.setTimeout(() => triggerRef.current?.focus(), 10)
  }

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => Math.min(i + 1, rows.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const row = rows[activeIdx]
      if (row) commit(row.code)
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  // 滚动到活动项
  useEffect(() => {
    if (!open || !listRef.current) return
    listRef.current
      .querySelector(`[data-idx="${activeIdx}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx, open])

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery('')
          setOpen((v) => !v)
        }}
        className="flex min-h-10 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 text-left text-sm outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/60 sm:w-[240px]"
      >
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{triggerLabel}</span>
          {triggerHint ? <span className="ml-1.5 text-xs text-muted-foreground">{triggerHint}</span> : null}
        </span>
        {current?.regional || (value && value !== DEFAULT_LANG && value !== lang && LANGUAGES.find((l) => l.code === value)?.regional) ? (
          <span className="micro-label shrink-0 rounded-sm border border-border px-1 py-px text-xs">R</span>
        ) : null}
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel}
          className="absolute right-0 top-full z-50 mt-2 w-[320px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover shadow-[var(--glow)]"
        >
          {/* 搜索框（§8.2：按自称 / 名称 / 代码检索） */}
          <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActiveIdx(0) // 过滤后活动项收敛（事件内重置，避免 effect 级联渲染）
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  onListKeyDown(e)
                } else if (e.key === 'Enter') {
                  onListKeyDown(e)
                }
              }}
              placeholder={t('settings.langSearch')}
              aria-label={t('settings.langSearch')}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              autoComplete="off"
            />
          </div>

          {rows.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t('search.noResults')}</p>
          ) : (
            <ul ref={listRef} role="listbox" aria-label={ariaLabel} onKeyDown={onListKeyDown} className="nice-scroll max-h-72 overflow-y-auto p-1.5">
              {rows.map((row, idx) => {
                const entry = row.code ? LANGUAGES.find((l) => l.code === row.code) : null
                const selected = row.code === value
                return (
                  <li key={row.code || '__follow__'} role="option" aria-selected={selected} data-idx={idx}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commit(row.code)}
                      onMouseEnter={() => setActiveIdx(idx)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left outline-none transition-colors',
                        idx === activeIdx ? 'bg-muted/60' : 'hover:bg-muted/40',
                        selected && 'bg-accent/60',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{row.native}</span>
                        {row.name && row.name !== row.native ? (
                          <span className="block truncate text-xs text-muted-foreground">
                            {row.name}
                            {entry?.regional ? ' · ' + langNameSuffix(lang) : ''}
                          </span>
                        ) : null}
                      </span>
                      <span className="num shrink-0 rounded-sm border border-border/70 px-1 py-px text-[11px] leading-4 text-muted-foreground">
                        {row.code || 'auto'}
                      </span>
                      {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** 地区变体后缀（当前界面语言下的「地区变体」说明，不做国旗） */
function langNameSuffix(uiLang: string): string {
  // 简中界面直接用中文后缀；其余语言用通用英文缩写，避免为每个语言再扩展键集
  return uiLang === 'zh-Hans' ? '地区变体' : 'regional variant'
}
