'use client'

// V4 · 设置面板（ChatGPT 式：左侧导航 + 右侧内容区）
// - 常规：界面语言 / 研究输出语言 / 地区格式
// - 外观：主题 / 涨跌配色 / 表格密度
// - 研究模型（新增）：默认研究模式 / 生成模型 / 思考模式 / 模型强度
//   与主页 composer 读写同一份 mm.gen-prefs，设置即全局默认。
// 偏好保存在本机浏览器（localStorage / next-themes）；账户同步待后端支持（§16.5）。

import { useTheme } from 'next-themes'
import { useSyncExternalStore, useState } from 'react'
import { Brain, Gauge, MessagesSquare, Palette } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useUpdownMode } from '@/hooks/use-updown'
import { useDensityMode } from '@/hooks/use-density'
import { useSkin, type Skin } from '@/hooks/use-skin'
import { LanguagePicker } from '@/components/shell/language-picker'
import { setOutputLang, setRegionFormat, setUiLang, useI18nPrefs } from '@/lib/i18n/provider'
import { useI18n } from '@/lib/i18n/provider'
import { STRINGS, ZH_ALL } from '@/lib/i18n/strings'
import { useToast } from '@/hooks/use-toast'
import { useGenPrefs } from '@/hooks/use-gen-prefs'
import { ModeSegmented, ModelPicker, NewsToggle, StrengthPicker, ThinkingToggle } from '@/components/home/gen-picker'
import { CustomSkinDialog } from '@/components/shell/custom-skin-dialog'
import { getActiveCustomScheme, type CustomSkinScheme } from '@/lib/client/custom-skin'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const emptySubscribe = () => () => {}

interface SegOption<T extends string> {
  value: T
  label: string
}

/** 行式分段选择器（键盘可达：radiogroup + radio 语义） */
function SegRow<T extends string>({
  label,
  desc,
  options,
  value,
  onChange,
}: {
  label: string
  desc: string
  options: SegOption<T>[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <div
          role="radiogroup"
          aria-label={label}
          className="flex max-w-full shrink-0 flex-wrap items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5"
        >
          {options.map((opt) => {
            const active = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange(opt.value)}
                className={cn(
                  'min-h-8 rounded-[5px] px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
                  active
                    ? 'bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0/12%)]'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">{desc}</p>
    </div>
  )
}

/** 语言选择行（LanguagePicker 承载语言检索；触发器焦点留在设置区域） */
function LangRow({
  label,
  desc,
  value,
  onChange,
  followOption,
}: {
  label: string
  desc: string
  value: string
  onChange: (v: string) => void
  followOption?: string
}) {
  return (
    <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <div className="max-w-full sm:shrink-0">
          <LanguagePicker value={value} onChange={onChange} followOption={followOption} ariaLabel={label} />
        </div>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">{desc}</p>
    </div>
  )
}

type SettingsSection = 'general' | 'appearance' | 'genModel'

/** ChatGPT 式设置弹窗：左侧导航 + 右侧内容 */
export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { theme, setTheme } = useTheme()
  // 水合完成前不渲染具体选中态，避免 SSR/CSR 不一致
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )
  const [updown, setUpdown] = useUpdownMode()
  const [density, setDensity] = useDensityMode()
  const [skin, setSkin] = useSkin()
  const prefs = useI18nPrefs()
  const [genPrefs] = useGenPrefs()
  const { t } = useI18n()
  const { toast } = useToast()
  const [section, setSection] = useState<SettingsSection>('general')
  const [skinEditorOpen, setSkinEditorOpen] = useState(false)
  const [editingScheme, setEditingScheme] = useState<CustomSkinScheme | null>(null)
  const activeCustom = mounted ? getActiveCustomScheme() : null

  const changeUiLang = (code: string) => {
    setUiLang(code)
    // 轻量反馈（§8.2：选中后立即更新界面并给出轻量反馈，不刷新丢失研究草稿）。
    // 直接按新语言代码解析文案：setUiLang 后 prefs 尚未传播，闭包里的 t 仍是旧语言。
    const msg = STRINGS[code]?.['settings.langChanged'] ?? ZH_ALL['settings.langChanged']
    toast({ description: msg })
  }

  const sections: { id: SettingsSection; label: string; icon: typeof Brain }[] = [
    { id: 'general', label: t('settings.nav.general'), icon: MessagesSquare },
    { id: 'appearance', label: t('settings.nav.appearance'), icon: Brain },
    { id: 'genModel', label: t('settings.nav.genModel'), icon: Gauge },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader className="border-b border-border/60 px-5 py-4">
          <DialogTitle className="text-base font-semibold">{t('settings.title')}</DialogTitle>
          <DialogDescription className="text-xs leading-5">
            {t('settings.subtitle')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-[380px]">
          {/* 左侧导航（ChatGPT 式分区） */}
          <nav aria-label={t('settings.title')} className="w-36 shrink-0 border-e border-border/60 bg-muted/20 p-2 sm:w-44">
            {sections.map((s) => {
              const active = section === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => setSection(s.id)}
                  className={cn(
                    'mb-0.5 flex min-h-10 w-full items-center gap-2.5 rounded-md px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
                    active ? 'bg-accent/70 font-semibold text-foreground' : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground',
                  )}
                >
                  <s.icon className={cn('size-4 shrink-0', active && 'text-primary')} aria-hidden />
                  <span className="truncate">{s.label}</span>
                </button>
              )
            })}
          </nav>

          {/* 右侧内容区 */}
          <div className="nice-scroll max-h-[60vh] min-w-0 flex-1 divide-y divide-border/60 overflow-y-auto px-4 py-2 sm:px-5">
            {section === 'general' && (
              <>
                <LangRow
                  label={t('settings.uiLanguage')}
                  desc={t('settings.uiLanguageDesc')}
                  value={prefs.lang}
                  onChange={changeUiLang}
                />
                <LangRow
                  label={t('settings.outputLanguage')}
                  desc={t('settings.outputLangNote')}
                  value={prefs.outputLang}
                  onChange={(v) => setOutputLang(v)}
                  followOption={t('settings.followUi')}
                />
                <LangRow
                  label={t('settings.regionFormat')}
                  desc={t('settings.regionFormatNote')}
                  value={prefs.region}
                  onChange={(v) => setRegionFormat(v)}
                  followOption={t('settings.followUi')}
                />
              </>
            )}

            {section === 'appearance' && (
              <>
                <SegRow
                  label={t('settings.colorScheme')}
                  desc={t('settings.colorSchemeDesc')}
                  options={[
                    { value: 'claude', label: t('settings.skinClaude') },
                    { value: 'chatgpt', label: t('settings.skinChatGPT') },
                    { value: 'deepseek', label: t('settings.skinDeepSeek') },
                    { value: 'custom', label: t('settings.skinCustom') },
                  ]}
                  value={mounted ? skin : 'claude'}
                  onChange={(v) => {
                    if (v === 'custom') {
                      setEditingScheme(getActiveCustomScheme())
                      setSkinEditorOpen(true)
                      return
                    }
                    setSkin(v as Skin)
                  }}
                />
                {skin === 'custom' && (
                  <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                          <Palette className="size-3.5 shrink-0 text-primary" aria-hidden />
                          <span className="min-w-0 truncate">
                            {activeCustom
                              ? t('settings.customActiveHint', { name: activeCustom.name })
                              : t('settings.skinCustom')}
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{t('settings.customDesc')}</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => {
                          setEditingScheme(getActiveCustomScheme())
                          setSkinEditorOpen(true)
                        }}
                      >
                        <Palette className="size-3.5" aria-hidden />
                        {t('settings.customManage')}
                      </Button>
                    </div>
                  </div>
                )}
                <SegRow
                  label={t('settings.appearance')}
                  desc={t('settings.appearanceDesc')}
                  options={[
                    { value: 'light', label: t('settings.themeLight') },
                    { value: 'dark', label: t('settings.themeDark') },
                    { value: 'system', label: t('settings.themeSystem') },
                  ]}
                  value={mounted ? (theme === 'system' ? 'system' : theme === 'light' ? 'light' : 'dark') : 'dark'}
                  onChange={(v) => setTheme(v)}
                />
                <SegRow
                  label={t('settings.updown')}
                  desc={t('settings.updownDesc')}
                  options={[
                    { value: 'cn', label: t('settings.updownCN') },
                    { value: 'intl', label: t('settings.updownIntl') },
                  ]}
                  value={updown}
                  onChange={setUpdown}
                />
                <SegRow
                  label={t('settings.density')}
                  desc={t('settings.densityDesc')}
                  options={[
                    { value: 'comfortable', label: t('settings.densityComfort') },
                    { value: 'compact', label: t('settings.densityCompact') },
                  ]}
                  value={density}
                  onChange={setDensity}
                />
              </>
            )}

            {section === 'genModel' && (
              <>
                <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <p className="text-sm font-medium text-foreground">{t('settings.genMode')}</p>
                    <ModeSegmented compact />
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">{t('settings.genModeDesc')}</p>
                </div>
                <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <p className="text-sm font-medium text-foreground">{t('settings.genModel')}</p>
                    <ModelPicker />
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {t('settings.genModelDesc')}
                    {mounted ? ` ${t('settings.genModelCurrent')}: ${genPrefs.modelId}` : ''}
                  </p>
                </div>
                <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <p className="text-sm font-medium text-foreground">{t('settings.genThinking')}</p>
                    <ThinkingToggle />
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">{t('settings.genThinkingDesc')}</p>
                </div>
                <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <p className="text-sm font-medium text-foreground">{t('settings.genNews')}</p>
                    <NewsToggle />
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">{t('settings.genNewsDesc')}</p>
                </div>
                <div className="flex min-h-14 flex-col justify-center gap-1.5 py-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <p className="text-sm font-medium text-foreground">{t('settings.genStrength')}</p>
                    <StrengthPicker />
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">{t('settings.genStrengthDesc')}</p>
                </div>
              </>
            )}
          </div>
        </div>

        <p className="border-t border-border/60 px-5 py-2.5 text-xs leading-5 text-subtle">
          ⌘/Ctrl + K — {t('nav.searchShortcut')}
        </p>

        {/* DIY 自定义配色编辑器（新建 / 编辑激活方案） */}
        <CustomSkinDialog
          open={skinEditorOpen}
          onOpenChange={setSkinEditorOpen}
          scheme={editingScheme}
          onChanged={() => setEditingScheme(getActiveCustomScheme())}
        />
      </DialogContent>
    </Dialog>
  )
}
