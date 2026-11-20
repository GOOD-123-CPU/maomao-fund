'use client'

// 统一节标题（V3）：单行 CN 标题 + muted EN 微标签 + 一句话说明；无辉光无装饰边线

import type { ReactNode } from 'react'

interface SectionHeadProps {
  /** 中文节标题 */
  zh: string
  /** 英文微标签（如 Evidence Engineering） */
  en?: string
  /** 一句话说明（可选） */
  desc?: string
  /** 右侧操作区（可选） */
  right?: ReactNode
}

export function SectionHead({ zh, en, desc, right }: SectionHeadProps) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-base font-semibold tracking-tight">{zh}</h2>
          {en && <p className="micro-label">{en}</p>}
        </div>
        {desc && <p className="mt-1.5 max-w-2xl text-sm leading-6 text-tsec">{desc}</p>}
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </div>
  )
}
