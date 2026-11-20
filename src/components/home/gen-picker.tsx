'use client'

// 生成参数选择器（V5 Claude 风格）：模式菜单（内嵌实时资讯开关）/ 模型菜单（三家族分组）/ 思考开关 / 强度菜单 / 实时资讯开关
// 全部读写同一份 useGenPrefs（localStorage 持久化）。
// - ModePicker：composer 工具行下拉（原型 control-select + menu-item 样式）
// - ModeSegmented：QA 对话页 / 设置弹窗的三段式切换（保留）
// - 触发器 34px 高、9px 圆角、细边框；菜单带 dropdown-label + 选中 ✓

import { Brain, Check, ChevronDown, Gauge, MessagesSquare, Microscope, Newspaper, SearchCheck, Layers2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useGenPrefs } from '@/hooks/use-gen-prefs'
import { useI18n } from '@/lib/i18n/provider'
import {
  MODELS,
  MODEL_FAMILIES,
  STRENGTHS,
  RESEARCH_MODES,
  getModelSpec,
  type ResearchMode,
  type Strength,
} from '@/lib/ai/model-catalog'
import { cn } from '@/lib/utils'

/** 模式图标 */
export function modeIcon(mode: ResearchMode): typeof MessagesSquare {
  if (mode === 'qa') return MessagesSquare
  if (mode === 'deep') return Microscope
  return SearchCheck
}

/** 开关行尾指示（ON/OFF 微章；资讯来源 / 思考共用样式语言） */
function SwitchPill({ on }: { on: boolean }) {
  const { t } = useI18n()
  return (
    <span
      aria-hidden
      className={cn(
        'num shrink-0 rounded-[4px] px-1.5 py-px text-[10px] font-semibold leading-4',
        on ? 'bg-primary/12 text-primary' : 'bg-muted/85 text-muted-foreground',
      )}
    >
      {on ? t('gen.thinking.on') : t('gen.thinking.off')}
    </span>
  )
}

/** 控制器触发器基础样式（原型 .control-select：34px 高 / 9px 圆角 / 细边框） */
const TRIGGER_CLASS =
  'flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-[9px] border border-border bg-transparent px-2.5 text-xs font-medium text-tsec outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60'

/** 菜单项基础样式（原型 .menu-item） */
function MenuItem({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-start text-xs text-foreground outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent/60',
        active && 'bg-accent/40',
      )}
    >
      {children}
      <Check className={cn('size-3.5 shrink-0', active ? 'text-primary' : 'opacity-0')} aria-hidden />
    </button>
  )
}

/** 模式下拉（composer 工具行；原型 .dropdown-label + 三模式小字说明） */
export function ModePicker() {
  const { t } = useI18n()
  const [prefs, update] = useGenPrefs()
  const current = RESEARCH_MODES.find((m) => m.id === prefs.mode)
  const CurrentIcon = modeIcon(prefs.mode)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={t('gen.mode.aria')} className={TRIGGER_CLASS}>
          <Layers2 className="size-3.5 text-muted-foreground" aria-hidden />
          <span>{t(current?.labelKey ?? 'gen.mode.standard')}</span>
          <ChevronDown className="size-3 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 rounded-xl p-1.5">
        <DropdownMenuLabel className="px-2 py-1.5 text-[10px] font-medium tracking-[0.06em] text-muted-foreground">
          {t('gen.mode.menuLabel')}
        </DropdownMenuLabel>
        {RESEARCH_MODES.map((m) => {
          const active = m.id === prefs.mode
          const Icon = modeIcon(m.id)
          return (
            <MenuItem key={m.id} active={active} onClick={() => update({ mode: m.id })}>
              <span className="flex min-w-0 items-start gap-2.5">
                <Icon className={cn('mt-0.5 size-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
                <span className="min-w-0">
                  <span className="block text-xs font-medium">{t(m.labelKey)}</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{t(m.descKey)}</span>
                </span>
              </span>
            </MenuItem>
          )
        })}
        {/* 资讯来源：实时资讯开关内嵌在研究方式菜单（用户可选是否联网检索最新资讯） */}
        <DropdownMenuSeparator className="my-1.5" />
        <DropdownMenuLabel className="px-2 py-1.5 text-[10px] font-medium tracking-[0.06em] text-muted-foreground">
          {t('gen.news.menuLabel')}
        </DropdownMenuLabel>
        <button
          type="button"
          role="switch"
          aria-checked={prefs.webNews}
          onClick={() => update({ webNews: !prefs.webNews })}
          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-start text-xs text-foreground outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent/60"
        >
          <span className="flex min-w-0 items-start gap-2.5">
            <Newspaper className={cn('mt-0.5 size-4 shrink-0', prefs.webNews ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
            <span className="min-w-0">
              <span className="block text-xs font-medium">{t('gen.news.label')}</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{t('gen.news.desc')}</span>
            </span>
          </span>
          <SwitchPill on={prefs.webNews} />
        </button>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** 模式分段选择器（QA 对话页 / 设置弹窗保留形态） */
export function ModeSegmented({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n()
  const [prefs, update] = useGenPrefs()
  return (
    <div
      role="radiogroup"
      aria-label={t('gen.mode.aria')}
      className="flex items-center gap-0.5 rounded-[10px] border border-border bg-muted/40 p-0.5"
    >
      {RESEARCH_MODES.map((m) => {
        const active = prefs.mode === m.id
        const Icon = modeIcon(m.id)
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={t(m.descKey)}
            onClick={() => update({ mode: m.id })}
            className={cn(
              'flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
              active ? 'bg-card text-foreground shadow-[0_1px_2px_rgb(0_0_0/12%)]' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className={cn('size-3.5', active && 'text-primary')} aria-hidden />
            <span>{t(m.labelKey)}</span>
            {!compact && active && <span className="micro-label hidden sm:inline">{t(m.descKey)}</span>}
          </button>
        )
      })}
    </div>
  )
}

/**
 * 模型选择菜单（Claude 式重做）：
 * - 每行 = 模型名 + 一句话说明，右侧选中勾；不逐行放家族图标（视觉噪音，Claude/ChatGPT 均无此设计）
 * - 家族仅作分组微标题；思考/推荐为实底微章（不描边）；选中项 = 右侧 Check，不做重背景
 * - 菜单 320px 宽、限高滚动；radix 自带键盘上下 / Home / End / 首字母跳转
 */
const THINKING_BADGE =
  'shrink-0 rounded-[4px] bg-muted/85 px-1 py-px text-[10px] font-medium leading-3.5 text-muted-foreground'
const RECO_BADGE =
  'shrink-0 rounded-[4px] bg-primary/12 px-1 py-px text-[10px] font-semibold leading-3.5 text-primary'

export function ModelPicker() {
  const { t } = useI18n()
  const [prefs, update] = useGenPrefs()
  const spec = getModelSpec(prefs.modelId)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('gen.model.aria')}
          className="flex h-[34px] min-w-0 items-center gap-1 whitespace-nowrap rounded-[9px] bg-transparent px-1.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          {/* 移动端长模型名截断（如 DeepSeek V4 Flash），桌面端完整展示 */}
          <span className="max-w-[104px] truncate min-[640px]:max-w-none">{spec.label}</span>
          <ChevronDown className="size-3 opacity-60" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        collisionPadding={8}
        className="nice-scroll max-h-[min(52vh,470px)] w-80 overflow-y-auto rounded-xl p-1.5 [scrollbar-width:thin]"
      >
        {MODEL_FAMILIES.map((fam, famIdx) => {
          const models = MODELS.filter((m) => m.family === fam.id)
          if (models.length === 0) return null
          return (
            <div key={fam.id} role="group" aria-label={t(fam.labelKey)}>
              {famIdx > 0 && <DropdownMenuSeparator className="my-1.5" />}
              <DropdownMenuLabel className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle">
                {t(fam.labelKey)}
              </DropdownMenuLabel>
              {models.map((m) => {
                const active = m.id === prefs.modelId
                return (
                  <MenuItem key={m.id} active={active} onClick={() => update({ modelId: m.id })}>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium">{m.label}</span>
                        {m.recommended && (
                          <span className={RECO_BADGE}>{t('gen.model.recommendedBadge')}</span>
                        )}
                        {m.thinking && <span className={THINKING_BADGE}>{t('gen.thinking.badge')}</span>}
                      </span>
                      <span className="mt-0.5 block truncate text-xs leading-4 text-muted-foreground">
                        {t(m.taglineKey)}
                      </span>
                    </span>
                  </MenuItem>
                )
              })}
            </div>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * 实时资讯开关：开启后研究/问答先联网检索最新资讯（web_search 原样透传，来源可溯源）
 * - 与思考开关同一形态语言：关闭态纯文字，开启态 accent-faint 底 + accent 字
 * - 三种研究方式通用（qa/standard/deep 均生效，服务端按模式分别注入/跳过）
 */
export function NewsToggle() {
  const { t } = useI18n()
  const [prefs, update] = useGenPrefs()
  const on = prefs.webNews
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={t('gen.news.desc')}
      onClick={() => update({ webNews: !prefs.webNews })}
      className={cn(
        'flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
        on ? 'bg-accent-faint text-primary' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
      )}
    >
      <Newspaper className="size-4" strokeWidth={1.7} aria-hidden />
      <span>{t('gen.news.label')}</span>
    </button>
  )
}

/** 思考模式开关（原型 .thinking-btn：关闭态纯文字，开启态 accent-faint 底 + accent 字） */
export function ThinkingToggle() {
  const { t } = useI18n()
  const [prefs, update] = useGenPrefs()
  const spec = getModelSpec(prefs.modelId)
  const supported = spec.thinking
  const on = prefs.thinking && supported
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={!supported}
      title={!supported ? t('gen.thinking.unsupported') : t('gen.thinking.desc')}
      onClick={() => update({ thinking: !prefs.thinking })}
      className={cn(
        'flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
        on ? 'bg-accent-faint text-primary' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
        !supported && 'cursor-not-allowed opacity-40',
      )}
    >
      <Brain className="size-4" strokeWidth={1.7} aria-hidden />
      <span>{t('gen.thinking.label')}</span>
    </button>
  )
}

/** 强度菜单（低 / 中 / 高 / 最高 / 极致；触发器 Gauge 图标 + 当前档位） */
export function StrengthPicker() {
  const { t } = useI18n()
  const [prefs, update] = useGenPrefs()
  const current = STRENGTHS.find((s) => s.id === prefs.strength)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={t('gen.strength.aria')} className={TRIGGER_CLASS}>
          <Gauge className="size-3.5 text-muted-foreground" aria-hidden />
          <span>{t(current?.labelKey ?? 'gen.strength.high')}</span>
          <ChevronDown className="size-3 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-xl p-1.5">
        <DropdownMenuLabel className="px-2 py-1.5 text-[10px] font-medium tracking-[0.06em] text-muted-foreground">
          {t('gen.strength.title')}
        </DropdownMenuLabel>
        {STRENGTHS.map((s) => {
          const active = s.id === prefs.strength
          return (
            <MenuItem key={s.id} active={active} onClick={() => update({ strength: s.id as Strength })}>
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex items-center gap-1.5">
                  {([0, 1, 2, 3, 4] as const).map((i) => (
                    <span
                      key={i}
                      aria-hidden
                      className={cn(
                        'h-3 w-[3px] rounded-full',
                        i <= STRENGTHS.findIndex((x) => x.id === s.id) ? 'bg-primary/80' : 'bg-border',
                      )}
                    />
                  ))}
                </span>
                <span className="text-xs font-medium">{t(s.labelKey)}</span>
              </span>
            </MenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
