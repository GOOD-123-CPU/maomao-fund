'use client'

// ============================================================
// Catlas V6 · 推荐问题卡（V2 设计包「从这些问题开始」）
// - 20 条投研问题题库（i18n prompt.p1–p20）；每次进入首页随机呈现 3 条
// - 「换一批」：避开上一批随机替换；单卡 × 隐藏（用户偏好，localStorage 持久化）
// - 全部隐藏时出现空态 + 「恢复已隐藏」入口
// 点击卡片仅填入输入框草稿（与原型一致：由用户确认后提交）。
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BookOpenText,
  ChartLine,
  ChartNoAxesCombined,
  ChartPie,
  FileText,
  RotateCw,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useI18n } from '@/lib/i18n/provider'
import { cn } from '@/lib/utils'

const HIDDEN_KEY = 'mm.hidden-prompts'
const LAST_KEY = 'mm.last-prompts'

type PromptIcon = 'chart' | 'file' | 'shield' | 'pie' | 'book'

const ICONS: Record<PromptIcon, LucideIcon> = {
  chart: ChartNoAxesCombined,
  file: FileText,
  shield: ShieldCheck,
  pie: ChartPie,
  book: BookOpenText,
}

/** 题库图标轮转（与原型 PROMPT_POOL 的 icon 字段同构） */
const POOL: { id: string; icon: PromptIcon }[] = [
  { id: 'p1', icon: 'chart' },
  { id: 'p2', icon: 'file' },
  { id: 'p3', icon: 'chart' },
  { id: 'p4', icon: 'file' },
  { id: 'p5', icon: 'shield' },
  { id: 'p6', icon: 'book' },
  { id: 'p7', icon: 'chart' },
  { id: 'p8', icon: 'pie' },
  { id: 'p9', icon: 'chart' },
  { id: 'p10', icon: 'shield' },
  { id: 'p11', icon: 'book' },
  { id: 'p12', icon: 'file' },
  { id: 'p13', icon: 'pie' },
  { id: 'p14', icon: 'chart' },
  { id: 'p15', icon: 'pie' },
  { id: 'p16', icon: 'shield' },
  { id: 'p17', icon: 'book' },
  { id: 'p18', icon: 'file' },
  { id: 'p19', icon: 'chart' },
  { id: 'p20', icon: 'book' },
]

function readIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function writeIdSet(key: string, set: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify([...set]))
  } catch {
    /* 隐私模式静默降级 */
  }
}

function shuffled<T>(arr: T[]): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function PromptSuggestions({
  onPick,
  disabled,
}: {
  /** 点击卡片：填入输入框草稿（不自动提交） */
  onPick: (prompt: string) => void
  disabled?: boolean
}) {
  const { t } = useI18n()
  // 首帧渲染空（SSR/水合一致），挂载后随机抽取 3 条
  const [shown, setShown] = useState<string[]>([])
  const [hiddenCount, setHiddenCount] = useState(0)
  const [hydrated, setHydrated] = useState(false)

  const available = useMemo(
    () => POOL.filter((p) => !readIdSet(HIDDEN_KEY).has(p.id)),
    // hiddenCount 变化时重算可用池
    [hiddenCount],
  )

  const roll = useCallback((avoid: Set<string>) => {
    const hidden = readIdSet(HIDDEN_KEY)
    const pool = POOL.filter((p) => !hidden.has(p.id))
    let candidates = pool.filter((p) => !avoid.has(p.id))
    if (candidates.length < 3) candidates = pool
    const picks = shuffled(candidates).slice(0, Math.min(3, pool.length))
    setShown(picks.map((p) => p.id))
    writeIdSet(LAST_KEY, new Set(picks.map((p) => p.id)))
    setHiddenCount(hidden.size)
  }, [])

  useEffect(() => {
    // 进入首页：随机 3 条，避开上一批（延迟一帧执行，避免水合期 setState；SSR 首帧渲染空网格）
    const id = window.setTimeout(() => {
      roll(readIdSet(LAST_KEY))
      setHydrated(true)
    }, 0)
    return () => window.clearTimeout(id)
  }, [roll])

  const hidePrompt = (id: string) => {
    const hidden = readIdSet(HIDDEN_KEY)
    hidden.add(id)
    writeIdSet(HIDDEN_KEY, hidden)
    setHiddenCount(hidden.size)
    // 从当前批剔除，从剩余池补位
    const pool = POOL.filter((p) => !hidden.has(p.id) && !shown.includes(p.id))
    const fill = shuffled(pool).slice(0, Math.max(0, 3 - shown.filter((s) => s !== id).length))
    const next = [...shown.filter((s) => s !== id), ...fill.map((p) => p.id)].slice(0, 3)
    setShown(next)
    writeIdSet(LAST_KEY, new Set(next))
  }

  const restoreHidden = () => {
    writeIdSet(HIDDEN_KEY, new Set())
    setHiddenCount(0)
    roll(new Set())
  }

  const rotate = () => roll(new Set(shown))

  return (
    <section className="mt-[52px] w-full" aria-label={t('hero.examplesTitle')}>
      <div className="mb-3.5 flex items-center justify-between px-0.5">
        <h2 className="text-sm font-bold tracking-[0.01em] text-foreground">{t('hero.examplesTitle')}</h2>
        <div className="flex items-center gap-3">
          {hydrated && hiddenCount > 0 && (
            <button
              type="button"
              onClick={restoreHidden}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              {t('home.prompts.restoreHidden')}
            </button>
          )}
          <button
            type="button"
            onClick={rotate}
            disabled={disabled || shown.length === 0}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50"
          >
            <RotateCw className="size-3" aria-hidden />
            {t('home.prompts.refresh')}
          </button>
        </div>
      </div>

      {hydrated && shown.length === 0 ? (
        <div className="grid grid-cols-1">
          <div className="flex flex-col items-center gap-1.5 rounded-[13px] border border-dashed border-border px-6 py-6 text-center text-muted-foreground">
            <BookOpenText className="size-4 text-primary" aria-hidden />
            <strong className="text-[13px] font-semibold text-foreground">{t('home.prompts.empty')}</strong>
            <button type="button" onClick={restoreHidden} className="text-[11px] text-primary underline-offset-2 hover:underline">
              {t('home.prompts.restoreHidden')}
            </button>
          </div>
        </div>
      ) : (
        <div className="prompt-grid grid grid-cols-1 gap-2 min-[640px]:grid-cols-3 min-[640px]:gap-2.5">
          {shown.map((id) => {
            const def = POOL.find((p) => p.id === id)
            if (!def) return null
            const Icon = ICONS[def.icon]
            return (
              <div
                key={id}
                className="prompt-card group relative rounded-[13px] border border-border bg-card shadow-[0_3px_9px_rgb(42_23_12/2%)] transition-[border-color,transform] duration-150 hover:-translate-y-px hover:border-primary/60"
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(t(`prompt.${id}Draft` as never))}
                  className="prompt-hit flex min-h-[104px] w-full flex-col items-start gap-3 rounded-[13px] p-4 pe-[35px] text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 max-[640px]:min-h-[56px] max-[640px]:flex-row max-[640px]:items-center max-[640px]:gap-2.5 max-[640px]:py-3 max-[640px]:pe-[38px]"
                >
                  <span
                    aria-hidden
                    className="mini-icon flex size-[29px] shrink-0 items-center justify-center rounded-[9px] bg-accent-faint text-primary max-[640px]:size-[27px]"
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="text-xs leading-[1.55] text-foreground transition-colors group-hover:text-primary max-[640px]:flex-1 max-[640px]:text-[12.5px]">
                    {t(`prompt.${id}` as never)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={t('home.prompts.dismiss')}
                  title={t('home.prompts.dismiss')}
                  disabled={disabled}
                  onClick={() => hidePrompt(id)}
                  className="absolute end-2.5 top-2.5 z-[2] flex size-[26px] items-center justify-center rounded-lg text-subtle opacity-45 outline-none transition-opacity hover:bg-accent hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/60 group-hover:opacity-100 max-[640px]:end-2 max-[640px]:top-1/2 max-[640px]:-translate-y-1/2"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
