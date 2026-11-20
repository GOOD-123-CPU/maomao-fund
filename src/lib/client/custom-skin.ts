'use client'

// DIY 自定义配色方案（V8 外观体系）：用户可自设计配色（主色 + 浅色底 + 深色底），
// 保存为本地方案列表（localStorage 持久化），支持应用 / 删除 / 导出 JSON / 导入他人方案。
// CSS 侧：data-skin='custom' 的 token 组（globals.css）从三个用户变量经 color-mix 派生全色板——
//   --custom-primary / --custom-bg-light / --custom-bg-dark（写在 <html> 内联 style 上）。
// 首帧防闪：layout.tsx 内联脚本在 HTML 解析阶段同步应用同款逻辑。

export interface CustomSkinScheme {
  /** 稳定 id（cuid 样式随机串即可） */
  id: string
  /** 方案名称（用户起名） */
  name: string
  /** 主色（#RRGGBB） */
  primary: string
  /** 浅色底（#RRGGBB） */
  bgLight: string
  /** 深色底（#RRGGBB） */
  bgDark: string
  createdAt: number
}

const LIST_KEY = 'mm.custom-skins'
const ACTIVE_KEY = 'mm.custom-active'

/** 浅色底预设（纸白 / 暖米 / 冷灰） */
export const BG_LIGHT_PRESETS: { id: string; value: string }[] = [
  { id: 'paper', value: '#ffffff' },
  { id: 'warm', value: '#f8f6f2' },
  { id: 'cool', value: '#f4f6f8' },
]

/** 深色底预设（暖墨 / 石墨 / 曜黑） */
export const BG_DARK_PRESETS: { id: string; value: string }[] = [
  { id: 'ink', value: '#25231f' },
  { id: 'graphite', value: '#1f2124' },
  { id: 'ebony', value: '#17181a' },
]

/** 主色灵感预设 */
export const PRIMARY_PRESETS: string[] = [
  '#d97706',
  '#0e9f6e',
  '#db2777',
  '#7c3aed',
  '#0ea5e9',
  '#e11d48',
]

const HEX_RE = /^#[0-9a-fA-F]{6}$/

function isHex(v: unknown): v is string {
  return typeof v === 'string' && HEX_RE.test(v)
}

function normalizeHex(v: string): string {
  return v.trim().toLowerCase()
}

export function isValidSchemeInput(v: unknown): v is { name: string; primary: string; bgLight: string; bgDark: string } {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.name === 'string' && o.name.trim().length > 0 && o.name.trim().length <= 24 &&
    isHex(o.primary) && isHex(o.bgLight) && isHex(o.bgDark)
  )
}

export function listCustomSkins(): CustomSkinScheme[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(LIST_KEY)
    const arr = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(arr)) return []
    return arr.filter(isValidSchemeRecord)
  } catch {
    return []
  }
}

function isValidSchemeRecord(v: unknown): v is CustomSkinScheme {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.id === 'string' && o.id.length > 0 &&
    typeof o.name === 'string' && o.name.length > 0 &&
    isHex(o.primary) && isHex(o.bgLight) && isHex(o.bgDark) &&
    typeof o.createdAt === 'number'
  )
}

function persist(list: CustomSkinScheme[]): void {
  try {
    window.localStorage.setItem(LIST_KEY, JSON.stringify(list))
  } catch {
    /* 隐私模式等场景下降级为仅当前会话生效 */
  }
}

function newId(): string {
  return `cs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 新建 / 更新方案（按 id upsert；无 id 则新建），返回存储后的完整方案 */
export function saveCustomScheme(input: { id?: string; name: string; primary: string; bgLight: string; bgDark: string }): CustomSkinScheme {
  const list = listCustomSkins()
  const scheme: CustomSkinScheme = {
    id: input.id ?? newId(),
    name: input.name.trim().slice(0, 24),
    primary: normalizeHex(input.primary),
    bgLight: normalizeHex(input.bgLight),
    bgDark: normalizeHex(input.bgDark),
    createdAt: input.id ? (list.find((s) => s.id === input.id)?.createdAt ?? Date.now()) : Date.now(),
  }
  const next = input.id ? list.map((s) => (s.id === scheme.id ? scheme : s)) : [...list, scheme]
  persist(next)
  return scheme
}

export function deleteCustomScheme(id: string): void {
  persist(listCustomSkins().filter((s) => s.id !== id))
  if (getActiveCustomId() === id) {
    try {
      window.localStorage.removeItem(ACTIVE_KEY)
    } catch {
      /* noop */
    }
  }
}

export function getActiveCustomId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

export function getActiveCustomScheme(): CustomSkinScheme | null {
  const id = getActiveCustomId()
  if (!id) return null
  return listCustomSkins().find((s) => s.id === id) ?? null
}

/** 把方案写入 <html> 内联样式变量（globals.css 的 data-skin='custom' token 组读取这三个变量） */
export function applyCustomSchemeVars(scheme: CustomSkinScheme): void {
  if (typeof document === 'undefined') return
  const el = document.documentElement
  el.style.setProperty('--custom-primary', scheme.primary)
  el.style.setProperty('--custom-bg-light', scheme.bgLight)
  el.style.setProperty('--custom-bg-dark', scheme.bgDark)
}

/** 切走自定义皮肤时清除内联变量（不必须，但保持 DOM 干净） */
export function clearCustomSchemeVars(): void {
  if (typeof document === 'undefined') return
  const el = document.documentElement
  el.style.removeProperty('--custom-primary')
  el.style.removeProperty('--custom-bg-light')
  el.style.removeProperty('--custom-bg-dark')
}

/** 导出方案为 JSON 文件下载（分享给他人 / 备份） */
export function exportCustomScheme(scheme: CustomSkinScheme): void {
  const payload = {
    kind: 'catlas-skin',
    version: 1,
    name: scheme.name,
    primary: scheme.primary,
    bgLight: scheme.bgLight,
    bgDark: scheme.bgDark,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `catlas-skin-${scheme.name || 'scheme'}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** 解析导入的 JSON 文本 → 方案（校验格式与颜色字段） */
export function parseCustomScheme(text: string): CustomSkinScheme | null {
  try {
    const data = JSON.parse(text) as unknown
    if (!isValidSchemeInput(data)) return null
    const o = data as { name: string; primary: string; bgLight: string; bgDark: string }
    return {
      id: newId(),
      name: o.name.trim().slice(0, 24),
      primary: normalizeHex(o.primary),
      bgLight: normalizeHex(o.bgLight),
      bgDark: normalizeHex(o.bgDark),
      createdAt: Date.now(),
    }
  } catch {
    return null
  }
}
