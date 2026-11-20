'use client'

// DIY 自定义配色方案编辑器（V8 外观体系）：自设计配色 + 导出 JSON 分享 + 导入他人方案
// - 字段：方案名称 / 主色（灵感预设 + 取色器）/ 浅色底三选 / 深色底三选
// - 实时预览：浅色与深色双迷你面板（品牌点、按钮、文字、LED 全部走 color-mix 派生）
// - 保存并应用：写入 localStorage + 立即 setSkin('custom')（vars 落 <html>，data-skin='custom'）
// - 导入：由宿主（theme-toggle / settings-dialog）传 parsed scheme 进来复用同一保存流程

import { useEffect, useRef, useState } from 'react'
import { Check, Download, Loader2, Palette, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/lib/i18n/provider'
import { useToast } from '@/hooks/use-toast'
import { useSkin } from '@/hooks/use-skin'
import { cn } from '@/lib/utils'
import {
  BG_DARK_PRESETS,
  BG_LIGHT_PRESETS,
  PRIMARY_PRESETS,
  deleteCustomScheme,
  exportCustomScheme,
  saveCustomScheme,
  type CustomSkinScheme,
} from '@/lib/client/custom-skin'

export interface CustomSkinDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 编辑既有方案（null = 新建） */
  scheme: CustomSkinScheme | null
  /** 保存/删除/应用后通知宿主刷新列表 */
  onChanged: () => void
}

const DEFAULT_FORM = { name: '', primary: '#b7674c', bgLight: '#f8f6f2', bgDark: '#25231f' }

export function CustomSkinDialog({ open, onOpenChange, scheme, onChanged }: CustomSkinDialogProps) {
  const { t } = useI18n()
  const { toast } = useToast()
  const [, setSkin] = useSkin()
  const [form, setForm] = useState(DEFAULT_FORM)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const colorInputRef = useRef<HTMLInputElement>(null)

  // 打开时以编辑对象（或默认值）初始化表单
  useEffect(() => {
    if (!open) return
    setConfirmDelete(false)
    setForm(
      scheme
        ? { name: scheme.name, primary: scheme.primary, bgLight: scheme.bgLight, bgDark: scheme.bgDark }
        : { ...DEFAULT_FORM, name: t('settings.customDefaultName') },
    )
  }, [open, scheme, t])

  const invalid = !form.primary || !form.bgLight || !form.bgDark

  const handleSave = () => {
    if (invalid || saving) return
    setSaving(true)
    try {
      const saved = saveCustomScheme({ id: scheme?.id, ...form, name: form.name.trim() || t('settings.customDefaultName') })
      // 立即激活：先写激活 id（首帧脚本按 id 匹配），再应用变量并切换皮肤
      try {
        window.localStorage.setItem('mm.custom-active', saved.id)
      } catch {
        /* noop */
      }
      setSkin('custom')
      toast({ title: t('settings.customSaved', { name: saved.name }) })
      onChanged()
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = () => {
    if (!scheme) return
    deleteCustomScheme(scheme.id)
    toast({ title: t('settings.customDeleted', { name: scheme.name }) })
    onChanged()
    onOpenChange(false)
  }

  const handleExport = () => {
    if (invalid) return
    // 导出当前表单（允许未保存直接分享）
    const draft = scheme
      ? { id: scheme.id, name: form.name.trim() || scheme.name, primary: form.primary, bgLight: form.bgLight, bgDark: form.bgDark, createdAt: scheme.createdAt }
      : { id: 'draft', name: form.name.trim() || t('settings.customDefaultName'), primary: form.primary, bgLight: form.bgLight, bgDark: form.bgDark, createdAt: Date.now() }
    exportCustomScheme(draft)
  }

  /** 迷你预览面板：以所选底色+主色派生核心元素 */
  function Preview({ dark }: { dark: boolean }) {
    const bg = dark ? form.bgDark : form.bgLight
    const cardBg = dark ? mixBg(bg, dark) : '#ffffff'
    const fg = dark ? '#edeae4' : '#26231f'
    const primary = dark ? mixPrimary(form.primary) : form.primary
    const border = dark ? mixBorder(bg) : mixBorderLight(bg)
    return (
      <div
        className="flex-1 rounded-[10px] border p-2.5"
        style={{ backgroundColor: bg, borderColor: border }}
      >
        <div className="flex items-center gap-1.5">
          <span className="size-3.5 rounded-[5px]" style={{ backgroundColor: primary }} aria-hidden />
          <span className="text-[10px] font-semibold" style={{ color: fg }}>
            Catlas
          </span>
          <span className="ms-auto size-1.5 rounded-full" style={{ backgroundColor: primary }} aria-hidden />
        </div>
        <div className="mt-2 rounded-md border px-2 py-1.5" style={{ backgroundColor: cardBg, borderColor: border }}>
          <p className="text-[10px] leading-4" style={{ color: fg }}>
            {t('settings.customPreview')}
          </p>
          <p className="mt-0.5 text-[9px]" style={{ color: mixMuted(fg, bg) }}>
            +2.35% · 猫眼知微
          </p>
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <span
            className="rounded-md px-2 py-1 text-[9px] font-semibold"
            style={{ backgroundColor: primary, color: '#ffffff' }}
          >
            {t('qa.send')}
          </span>
          <span
            className="rounded-md px-2 py-1 text-[9px] font-semibold"
            style={{ backgroundColor: dark ? mixFaintDark(form.primary, bg) : mixFaint(form.primary), color: primary }}
          >
            {t('gen.news.label')}
          </span>
        </div>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Palette className="size-4 text-primary" aria-hidden />
            {t('settings.customTitle')}
          </DialogTitle>
          <DialogDescription>{t('settings.customDesc')}</DialogDescription>
        </DialogHeader>

        {/* 方案名称 */}
        <div className="field flex h-[42px] items-center gap-2.5 rounded-[10px] border border-border bg-background px-3">
          <label htmlFor="custom-skin-name" className="shrink-0 text-xs font-medium text-tsec">
            {t('settings.customName')}
          </label>
          <input
            id="custom-skin-name"
            value={form.name}
            maxLength={24}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder={t('settings.customNamePlaceholder')}
            className="h-full w-full min-w-0 border-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-subtle"
          />
        </div>

        {/* 主色：灵感预设 + 自定义取色器 */}
        <div>
          <p className="mb-1.5 flex items-center justify-between text-xs font-medium text-foreground">
            <span>{t('settings.customPrimary')}</span>
            <span className="text-[10px] font-normal text-subtle">{t('settings.customPrimaryHint')}</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {PRIMARY_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                aria-label={`${t('settings.customPrimary')}: ${c}`}
                onClick={() => setForm((f) => ({ ...f, primary: c }))}
                className={cn(
                  'relative flex size-8 items-center justify-center rounded-full border border-border/70 outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring/60',
                  form.primary === c && 'ring-2 ring-ring/70',
                )}
                style={{ backgroundColor: c }}
              >
                {form.primary === c && <Check className="size-3.5 text-white drop-shadow" strokeWidth={2.5} aria-hidden />}
              </button>
            ))}
            <button
              type="button"
              onClick={() => colorInputRef.current?.click()}
              title={form.primary}
              className="relative flex size-8 items-center justify-center overflow-hidden rounded-full border border-dashed border-border outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring/60"
              style={{ backgroundColor: form.primary }}
            >
              <input
                ref={colorInputRef}
                type="color"
                value={form.primary}
                onChange={(e) => setForm((f) => ({ ...f, primary: e.target.value }))}
                aria-label={t('settings.customPrimary')}
                className="absolute inset-0 cursor-pointer opacity-0"
                tabIndex={-1}
              />
            </button>
            <span className="num ms-1 text-[11px] text-muted-foreground">{form.primary.toUpperCase()}</span>
          </div>
        </div>

        {/* 底色选择：浅色 / 深色 */}
        <div className="grid gap-3 sm:grid-cols-2">
          <BgGroup
            label={t('settings.customBgLight')}
            presets={BG_LIGHT_PRESETS}
            value={form.bgLight}
            onPick={(v) => setForm((f) => ({ ...f, bgLight: v }))}
          />
          <BgGroup
            label={t('settings.customBgDark')}
            presets={BG_DARK_PRESETS}
            value={form.bgDark}
            onPick={(v) => setForm((f) => ({ ...f, bgDark: v }))}
          />
        </div>

        {/* 实时预览：浅色 + 深色双面板 */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-foreground">{t('settings.customPreview')}</p>
          <div className="flex gap-2.5">
            <Preview dark={false} />
            <Preview dark />
          </div>
        </div>

        <DialogFooter className="flex flex-wrap items-center gap-2 sm:justify-between">
          <div className="flex items-center gap-2">
            {scheme && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={confirmDelete ? handleDelete : () => setConfirmDelete(true)}
                className="gap-1.5 text-destructive hover:text-destructive"
              >
                <Trash2 className="size-3.5" aria-hidden />
                {confirmDelete ? `${t('settings.customDelete')}?` : t('settings.customDelete')}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={handleExport} disabled={invalid} className="gap-1.5">
              <Download className="size-3.5" aria-hidden />
              {t('settings.customExport')}
            </Button>
          </div>
          <Button type="button" onClick={handleSave} disabled={invalid || saving} className="primary-btn gap-1.5 rounded-[9px] px-3.5 text-xs font-semibold">
            {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
            {t('settings.customSave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** 底色预设组（三选一卡片） */
function BgGroup({
  label,
  presets,
  value,
  onPick,
}: {
  label: string
  presets: { id: string; value: string }[]
  value: string
  onPick: (v: string) => void
}) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-foreground">{label}</p>
      <div className="flex gap-1.5">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.value}
            onClick={() => onPick(p.value)}
            aria-pressed={value === p.value}
            className={cn(
              'flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-[10px] border p-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60',
              value === p.value ? 'border-primary bg-accent/50' : 'border-border hover:bg-accent/40',
            )}
          >
            <span className="h-5 w-full rounded-md border border-border/60" style={{ backgroundColor: p.value }} aria-hidden />
            <span className="truncate text-[10px] text-muted-foreground">{p.value.toUpperCase()}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------- 预览派生色（与 globals.css data-skin='custom' 的 color-mix 口径一致） ----------

function clamp(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('')}`
}

/** color-mix(in oklab, c x%, other) 的简化 RGB 近似（仅预览用） */
function mix(c: string, other: string, weight: number): string {
  const [r1, g1, b1] = hexToRgb(c)
  const [r2, g2, b2] = hexToRgb(other)
  return rgbToHex(r1 * weight + r2 * (1 - weight), g1 * weight + g2 * (1 - weight), b1 * weight + b2 * (1 - weight))
}

function mixBg(bg: string, dark: boolean): string {
  return dark ? mix(bg, '#ffffff', 0.14) : '#ffffff'
}

function mixPrimary(primary: string): string {
  return mix(primary, '#ffffff', 0.8)
}

function mixBorder(bg: string): string {
  return mix(bg, '#ffffff', 0.68)
}

function mixBorderLight(bg: string): string {
  return mix(bg, '#6b6257', 0.2)
}

function mixMuted(fg: string, bg: string): string {
  return mix(fg, bg, 0.56)
}

function mixFaint(primary: string): string {
  return mix(primary, '#ffffff', 0.13)
}

function mixFaintDark(primary: string, bg: string): string {
  return mix(primary, bg, 0.24)
}
