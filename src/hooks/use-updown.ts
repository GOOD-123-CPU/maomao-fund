'use client'

// 涨跌配色偏好（cn = 红涨绿跌，默认 / intl = 绿涨红跌）
// 状态存于 <html data-updown>（首帧由 layout 内联脚本写入，无闪烁），
// 本 hook 通过 useSyncExternalStore 订阅变更；图表等 JS 侧消费者据此重上色。

import { useSyncExternalStore } from 'react'

export type UpdownMode = 'cn' | 'intl'

const UPDOWN_KEY = 'mm.updown'
const UPDOWN_EVENT = 'mm:updown-change'

export function getUpdownMode(): UpdownMode {
  if (typeof document === 'undefined') return 'cn'
  return document.documentElement.dataset.updown === 'intl' ? 'intl' : 'cn'
}

export function setUpdownMode(mode: UpdownMode): void {
  document.documentElement.dataset.updown = mode
  try {
    localStorage.setItem(UPDOWN_KEY, mode)
  } catch {
    /* 隐私模式等场景下降级为仅当前会话生效 */
  }
  window.dispatchEvent(new Event(UPDOWN_EVENT))
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(UPDOWN_EVENT, callback)
  // storage 事件仅在「其他标签页」修改时触发 —— 跨标签页同步
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(UPDOWN_EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}

/** [当前涨跌配色模式, 设置函数]；SSR / 首帧默认 cn（红涨绿跌），与内联脚本默认一致避免水合抖动 */
export function useUpdownMode(): [UpdownMode, (mode: UpdownMode) => void] {
  const mode = useSyncExternalStore(subscribe, getUpdownMode, () => 'cn' as UpdownMode)
  return [mode, setUpdownMode]
}
