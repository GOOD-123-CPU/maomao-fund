'use client'

// 猫猫fund · 外观切换（V8 外观体系；i18n 化；aria-label / title 均走 t()）
// - ThemeToggle：完整外观切换器（用户可选全部外观模式）——
//   自绘「新月 + 星芒」月亮符号触发浮层：配色方案（Claude 陶土 / ChatGPT 青绿 / DeepSeek 蓝调
//   + DIY 自定义方案列表）× 外观主题（浅色 / 深色 / 跟随系统），radix 键盘可达，选中态打勾
// - DIY：自设计配色（主色 + 深浅底色，CustomSkinDialog 编辑器）/ 导入他人方案（JSON 上传）
//   存 localStorage（mm.custom-skins / mm.custom-active），CSS 走 data-skin='custom' token 组
// - 配色方案走 useSkin（<html data-skin>，与亮暗正交）；主题走 next-themes
// - UpdownToggle：红涨绿跌（A 股惯例，默认）/ 绿涨红跌（国际惯例），localStorage 持久化；
//   仅影响多空/行情方向语义（data-updown 翻转），不改证据核验/状态语义色

import { useCallback, useRef, useState, useSyncExternalStore } from 'react'
import { Check, Monitor, Moon, Palette, Sun, Upload } from 'lucide-react'
import { useTheme } from 'next-themes'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { useUpdownMode } from '@/hooks/use-updown'
import { useSkin, type Skin } from '@/hooks/use-skin'
import { useI18n } from '@/lib/i18n/provider'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { CustomSkinDialog } from '@/components/shell/custom-skin-dialog'
import {
  getActiveCustomId,
  listCustomSkins,
  parseCustomScheme,
  saveCustomScheme,
  type CustomSkinScheme,
} from '@/lib/client/custom-skin'

const emptySubscribe = () => () => {}

/** 各配色方案的品牌代表色（静态品牌色，不随主题变） */
const SKIN_SWATCH: Record<Exclude<Skin, 'custom'>, string> = {
  claude: '#c96442',
  chatgpt: '#10a37f',
  deepseek: '#4d6bfe',
}

/** 自绘「新月 + 星芒」月亮符号（V8 重设计：取代 lucide Moon 原始轮廓，线条语言与图标库一致） */
export function CatlasMoonIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
      focusable="false"
    >
      {/* 新月主体（顺时针弧线收口，比例更修长） */}
      <path d="M20.6 13.6A8.6 8.6 0 0 1 10.4 3.4a8.6 8.6 0 1 0 10.2 10.2Z" />
      {/* 四角星芒（实心，悬于月牙右上） */}
      <path
        d="M17.6 2.6l.62 1.78 1.78.62-1.78.62-.62 1.78-.62-1.78-1.78-.62 1.78-.62.62-1.78Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  )
}

/** 菜单项行（外观浮层通用：图标/色板 + 文案 + 右侧选中勾；模块级定义避免渲染期建组件） */
function Row({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <DropdownMenuItem
      asChild
      onSelect={(e) => {
        e.preventDefault()
        onClick()
      }}
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2 py-2 text-start text-xs text-foreground outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent/60"
      >
        {children}
        <Check className={cn('size-3.5 shrink-0', active ? 'text-primary' : 'opacity-0')} aria-hidden />
      </button>
    </DropdownMenuItem>
  )
}

/**
 * 完整外观切换器（首页/顶栏月亮图标升级）：
 * 同一入口支持全部外观模式——
 * 配色方案（Claude / ChatGPT / DeepSeek / DIY 自定义方案）× 主题三选一（浅色 / 深色 / 跟随系统）
 */
export function ThemeToggle() {
  const { t } = useI18n()
  const { theme, setTheme } = useTheme()
  const [skin, setSkin] = useSkin()
  const { toast } = useToast()
  // 水合完成前不渲染具体图标/选中态，避免 SSR/CSR 不一致
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )
  const isDark = mounted && theme === 'dark'

  // DIY 自定义方案列表（打开浮层时同步一次；编辑器保存后 onChanged 刷新）
  const [schemes, setSchemes] = useState<CustomSkinScheme[]>([])
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<CustomSkinScheme | null>(null)
  const importInputRef = useRef<HTMLInputElement>(null)

  const refreshSchemes = useCallback(() => setSchemes(listCustomSkins()), [])

  /** 点击浮层触发器时同步方案列表（避免每次渲染读 localStorage） */
  const syncOnOpen = useCallback(() => refreshSchemes(), [refreshSchemes])

  const activeCustomId = mounted ? getActiveCustomId() : null

  const applyCustom = (id: string) => {
    try {
      window.localStorage.setItem('mm.custom-active', id)
    } catch {
      /* noop */
    }
    setSkin('custom')
  }

  const handleImportFile = async (file: File | null | undefined) => {
    if (!file) return
    const text = await file.text().catch(() => '')
    const parsed = parseCustomScheme(text)
    if (!parsed) {
      toast({ title: t('settings.customInvalid'), variant: 'destructive' })
      return
    }
    const saved = saveCustomScheme(parsed)
    applyCustom(saved.id)
    refreshSchemes()
    toast({ title: t('settings.customImported', { name: saved.name }) })
  }

  const skins: { id: Exclude<Skin, 'custom'>; labelKey: 'settings.skinClaude' | 'settings.skinChatGPT' | 'settings.skinDeepSeek' }[] = [
    { id: 'claude', labelKey: 'settings.skinClaude' },
    { id: 'chatgpt', labelKey: 'settings.skinChatGPT' },
    { id: 'deepseek', labelKey: 'settings.skinDeepSeek' },
  ]
  const themes: { id: 'light' | 'dark' | 'system'; labelKey: 'settings.themeLight' | 'settings.themeDark' | 'settings.themeSystem'; icon: typeof Sun }[] = [
    { id: 'light', labelKey: 'settings.themeLight', icon: Sun },
    { id: 'dark', labelKey: 'settings.themeDark', icon: Moon },
    { id: 'system', labelKey: 'settings.themeSystem', icon: Monitor },
  ]
  const activeTheme: 'light' | 'dark' | 'system' = !mounted
    ? 'dark'
    : theme === 'system'
      ? 'system'
      : theme === 'light'
        ? 'light'
        : 'dark'

  return (
    <DropdownMenu
      onOpenChange={(o) => {
        // 打开浮层时同步 DIY 方案列表（保存/导入/其他标签页变更后进入即最新）
        if (o) syncOnOpen()
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-10 after:absolute after:-inset-1 after:content-['']"
          aria-label={t('shell.appearanceMenu')}
          title={t('shell.appearanceMenu')}
        >
          {mounted ? (
            isDark ? (
              <Sun className="size-4" />
            ) : (
              <CatlasMoonIcon className="size-4" />
            )
          ) : (
            <span className="size-4" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-64 rounded-xl p-1.5">
        {/* 配色方案：Claude / ChatGPT / DeepSeek + DIY 自定义（与亮暗正交，任意组合） */}
        <DropdownMenuLabel className="px-2 py-1.5 text-[10px] font-medium tracking-[0.06em] text-muted-foreground">
          {t('settings.colorScheme')}
        </DropdownMenuLabel>
        {skins.map((s) => (
          <Row key={s.id} active={mounted && skin === s.id} onClick={() => setSkin(s.id)}>
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden
                className="size-4 shrink-0 rounded-full border border-border/60"
                style={{ backgroundColor: SKIN_SWATCH[s.id] }}
              />
              <span className="truncate">{t(s.labelKey)}</span>
            </span>
          </Row>
        ))}

        {/* DIY 自定义方案列表 */}
        {schemes.map((sc) => (
          <Row key={sc.id} active={mounted && skin === 'custom' && activeCustomId === sc.id} onClick={() => applyCustom(sc.id)}>
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden
                className="size-4 shrink-0 rounded-full border border-border/60"
                style={{ backgroundColor: sc.primary }}
              />
              <span className="truncate">{sc.name}</span>
            </span>
          </Row>
        ))}

        <DropdownMenuSeparator className="my-1.5" />
        {/* DIY 自定义：编辑器 + 导入方案（用户可自设计或上传配色） */}
        <Row
          active={false}
          onClick={() => {
            refreshSchemes()
            const activeId = getActiveCustomId()
            setEditing(schemes.find((s) => s.id === activeId) ?? null)
            setEditorOpen(true)
          }}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Palette className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{t('settings.customManage')}</span>
          </span>
        </Row>
        <Row active={false} onClick={() => importInputRef.current?.click()}>
          <span className="flex min-w-0 items-center gap-2.5">
            <Upload className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{t('settings.customImport')}</span>
          </span>
        </Row>
        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            void handleImportFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        <DropdownMenuSeparator className="my-1.5" />
        {/* 外观主题：浅色 / 深色 / 跟随系统 */}
        <DropdownMenuLabel className="px-2 py-1.5 text-[10px] font-medium tracking-[0.06em] text-muted-foreground">
          {t('settings.appearance')}
        </DropdownMenuLabel>
        {themes.map((th) => {
          const Icon = th.icon
          return (
            <Row key={th.id} active={mounted && activeTheme === th.id} onClick={() => setTheme(th.id)}>
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{t(th.labelKey)}</span>
              </span>
            </Row>
          )
        })}
      </DropdownMenuContent>

      {/* DIY 编辑器（新建 / 编辑既有方案） */}
      <CustomSkinDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        scheme={editing}
        onChanged={refreshSchemes}
      />
    </DropdownMenu>
  )
}

/** 涨跌配色切换：红涨绿跌（A 股惯例，默认）/ 绿涨红跌（国际惯例），localStorage 持久化 */
export function UpdownToggle() {
  const { t } = useI18n()
  const [mode, setUpdownMode] = useUpdownMode()
  const isCn = mode === 'cn'
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-9 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
      onClick={() => setUpdownMode(isCn ? 'intl' : 'cn')}
      title={t('shell.updownTitle')}
      aria-label={isCn ? t('shell.updownToggleCn') : t('shell.updownToggleIntl')}
    >
      <span aria-hidden className="flex -space-x-0.5">
        <span className="size-1.5 rounded-full bg-[var(--hue-red)]" />
        <span className="size-1.5 rounded-full bg-[var(--hue-green)]" />
      </span>
      <span className="micro-label">{isCn ? t('shell.updownShortCn') : t('shell.updownShortIntl')}</span>
    </Button>
  )
}
