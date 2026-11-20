'use client'

/**
 * BrandMark — Catlas 品牌标识（V4「猫耳星图球」）
 *
 * 命名即构图：Catlas = Cat + Atlas。
 * - 白色经纬球（Atlas 星图：外环 + 赤道 + 子午线）
 * - 从球环两侧生长出的一对猫耳（Cat），与环同宽、圆角衔接，浑然一体
 * - 右上角一颗四芒北极星（研究洞察 / 导航）
 * - 底徽为品牌渐变圆角方，颜色走 --brand-a / --brand-b token：
 *   默认陶土（Claude 配色），切换 ChatGPT / DeepSeek 配色时随之换色。
 * variant / animated 仅保留 API 兼容。
 */

import { cn } from '@/lib/utils'

interface BrandMarkProps {
  className?: string
  /** 兼容保留：统一使用全彩 Catlas 标识 */
  variant?: 'mono' | 'duotone'
  /** 兼容保留：静态图形，无动画 */
  animated?: boolean
}

export function BrandMark(props: BrandMarkProps) {
  const { className } = props
  return (
    <span
      className={cn('block shrink-0 select-none leading-none', className)}
      role="img"
      aria-label="Catlas"
    >
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" className="size-full">
        <defs>
          {/* 徽标底渐变：跟随配色方案 token（默认陶土） */}
          <linearGradient id="catlas-bg" x1="6" y1="4" x2="42" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0" style={{ stopColor: 'var(--brand-a, #c1795c)' }} />
            <stop offset="1" style={{ stopColor: 'var(--brand-b, #94503a)' }} />
          </linearGradient>
          {/* 顶部高光：玻璃质感，颜色固定不随主题 */}
          <linearGradient id="catlas-sheen" x1="24" y1="2" x2="24" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.28" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* 底徽 */}
        <rect x="1.5" y="1.5" width="45" height="45" rx="13.5" fill="url(#catlas-bg)" />
        <rect x="1.5" y="1.5" width="45" height="45" rx="13.5" fill="url(#catlas-sheen)" />
        <rect x="2.25" y="2.25" width="43.5" height="43.5" rx="12.75" stroke="#ffffff" strokeOpacity="0.26" strokeWidth="1" />

        {/* Atlas 球环 */}
        <circle cx="24" cy="26.8" r="10.6" stroke="#ffffff" strokeWidth="4.6" />

        {/* 经纬：赤道 + 子午线（球体感） */}
        <g stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" opacity="0.92">
          <path d="M 13.6 26.8 H 34.4" />
          <ellipse cx="24" cy="26.8" rx="5" ry="10.6" />
        </g>

        {/* 猫耳：从球环两侧生长（与环同宽，圆角衔接） */}
        <g stroke="#ffffff" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M 13.4 22.2 L 15 11.2 L 22.8 16.4" />
          <path d="M 34.6 22.2 L 33 11.2 L 25.2 16.4" />
        </g>

        {/* 北极星：研究洞察 */}
        <path
          d="M 39.4 6.4 C 39.8 7.9 40.3 8.4 41.8 8.8 C 40.3 9.2 39.8 9.7 39.4 11.2 C 39 9.7 38.5 9.2 37 8.8 C 38.5 8.4 39 7.9 39.4 6.4 Z"
          fill="#ffffff"
          opacity="0.92"
        />
      </svg>
    </span>
  )
}
