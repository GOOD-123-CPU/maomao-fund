'use client'

// 配色方案偏好（V8 外观体系）：claude（默认陶土）/ chatgpt（青绿）/ deepseek（蓝调）/ custom（DIY 自定义）
// 状态存于 <html data-skin>（首帧由 layout 内联脚本写入，无闪烁），
// CSS 侧按 [data-skin='chatgpt' | 'deepseek' | 'custom'] 覆盖完整色板 token（globals.css）。
// custom 皮肤额外从 localStorage 读取激活方案（mm.custom-active）并写入三个 CSS 变量
//（--custom-primary/--custom-bg-light/--custom-bg-dark，见 src/lib/client/custom-skin.ts）。
// 亮暗主题（next-themes）与配色方案正交：两者可任意组合。

import { useSyncExternalStore } from 'react'
import { applyCustomSchemeVars, clearCustomSchemeVars, getActiveCustomScheme } from '@/lib/client/custom-skin'

export type Skin = 'claude' | 'chatgpt' | 'deepseek' | 'custom'

const SKIN_KEY = 'mm.skin'
const SKIN_EVENT = 'mm:skin-change'

const SKINS: Skin[] = ['claude', 'chatgpt', 'deepseek', 'custom']

export function getSkin(): Skin {
  if (typeof document === 'undefined') return 'claude'
  const raw = document.documentElement.dataset.skin as Skin | undefined
  return raw && SKINS.includes(raw) ? raw : 'claude'
}

export function setSkin(skin: Skin): void {
  if (skin === 'custom') {
    // 应用当前激活的自定义方案变量；无激活方案时回落到列表第一个，仍没有则用默认 token（CSS 回退值）
    const active = getActiveCustomScheme()
    if (active) {
      applyCustomSchemeVars(active)
    } else {
      clearCustomSchemeVars()
    }
    document.documentElement.dataset.skin = 'custom'
  } else {
    clearCustomSchemeVars()
    if (skin === 'claude') delete document.documentElement.dataset.skin
    else document.documentElement.dataset.skin = skin
  }
  try {
    localStorage.setItem(SKIN_KEY, skin)
  } catch {
    /* 隐私模式等场景下降级为仅当前会话生效 */
  }
  window.dispatchEvent(new Event(SKIN_EVENT))
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(SKIN_EVENT, callback)
  // storage 事件仅在「其他标签页」修改时触发 —— 跨标签页同步
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(SKIN_EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}

/** [当前配色方案, 设置函数]；SSR / 首帧默认 claude，与内联脚本默认一致避免水合抖动 */
export function useSkin(): [Skin, (skin: Skin) => void] {
  const skin = useSyncExternalStore(subscribe, getSkin, () => 'claude' as Skin)
  return [skin, setSkin]
}
