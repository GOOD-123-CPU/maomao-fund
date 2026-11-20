'use client'

// 表格密度偏好（V3.2 设置面板）：comfortable（舒适，默认）/ compact（紧凑）
// 状态存于 <html data-density>（首帧由 layout 内联脚本写入，无闪烁），
// CSS 侧按 [data-density='compact'] 压缩数据表格与报告段落的纵向节奏。

import { useSyncExternalStore } from 'react'

export type DensityMode = 'comfortable' | 'compact'

const DENSITY_KEY = 'mm.density'
const DENSITY_EVENT = 'mm:density-change'

export function getDensityMode(): DensityMode {
  if (typeof document === 'undefined') return 'comfortable'
  return document.documentElement.dataset.density === 'compact' ? 'compact' : 'comfortable'
}

export function setDensityMode(mode: DensityMode): void {
  if (mode === 'compact') document.documentElement.dataset.density = 'compact'
  else delete document.documentElement.dataset.density
  try {
    localStorage.setItem(DENSITY_KEY, mode)
  } catch {
    /* 隐私模式等场景下降级为仅当前会话生效 */
  }
  window.dispatchEvent(new Event(DENSITY_EVENT))
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(DENSITY_EVENT, callback)
  // storage 事件仅在「其他标签页」修改时触发 —— 跨标签页同步
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(DENSITY_EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}

/** [当前表格密度, 设置函数]；SSR / 首帧默认 comfortable，与内联脚本默认一致避免水合抖动 */
export function useDensityMode(): [DensityMode, (mode: DensityMode) => void] {
  const mode = useSyncExternalStore(subscribe, getDensityMode, () => 'comfortable' as DensityMode)
  return [mode, setDensityMode]
}
