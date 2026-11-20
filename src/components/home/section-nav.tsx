'use client'

// 首页分区锚点导航条：sticky 吸顶（桌面紧贴 Header，移动端在移动导航之下）
// - scroll-spy：IntersectionObserver 检测视口中部分区带，高亮当前分区（金色下划线，与终端 Tabs 语言一致）
// - 点击平滑滚动（尊重 prefers-reduced-motion），同步 history hash（不触发默认跳转）
// - 登录/未登录分区不同：登录后展示 自选池/研究档案，未登录展示 档案价值

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

interface NavItem {
  id: string
  label: string
  /** 仅登录后展示 */
  authOnly?: boolean
  /** 仅未登录展示 */
  guestOnly?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { id: 'research-desk', label: '研究台' },
  { id: 'markets', label: '全球指数' },
  { id: 'evidence-brief', label: '证据工程' },
  { id: 'watchlist', label: '自选池', authOnly: true },
  { id: 'recent', label: '研究档案', authOnly: true },
  { id: 'archive', label: '档案价值', guestOnly: true },
  { id: 'pipeline', label: '核心流程' },
]

export function SectionNav({ loggedIn }: { loggedIn: boolean }) {
  // memo：避免每渲染新引用导致 scroll-spy effect 每帧重建（IO 反复 observe）
  const items = useMemo(() => NAV_ITEMS.filter((i) => (loggedIn ? !i.guestOnly : !i.authOnly)), [loggedIn])
  const [active, setActive] = useState<string>('research-desk')
  // 点击锁定：平滑滚动期间 IO 会途经中间分区，锁定期内不抢占高亮
  const lockUntilRef = useRef(0)

  // scroll-spy：观察各分区与视口中段区带（38%~42%）的交叠 + 滚到底时高亮最后分区
  useEffect(() => {
    const sections = items
      .map((i) => document.getElementById(i.id))
      .filter((el): el is HTMLElement => el != null)
    if (sections.length === 0) return

    const visible = new Map<string, boolean>()
    const io = new IntersectionObserver(
      (entries) => {
        if (Date.now() < lockUntilRef.current) return
        for (const e of entries) {
          const id = e.target.id
          if (e.isIntersecting) visible.set(id, true)
          else visible.delete(id)
        }
        if (visible.size > 0) {
          // 取视口中带内最靠上的分区为当前（DOM 顺序）
          const first = items.find((i) => visible.has(i.id))
          if (first) setActive(first.id)
        }
      },
      { rootMargin: '-38% 0px -58% 0px', threshold: 0 },
    )
    for (const s of sections) io.observe(s)

    // 尾部边界：最后分区（核心流程）可能永远够不到视口中带 —— 滚到底时高亮最后一个可达分区
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        if (Date.now() < lockUntilRef.current) return
        const doc = document.documentElement
        if (window.scrollY + window.innerHeight >= doc.scrollHeight - 4) {
          setActive(items[items.length - 1]!.id)
        }
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      io.disconnect()
      window.removeEventListener('scroll', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [loggedIn, items])

  const jump = useCallback(
    (id: string) => {
      const el = document.getElementById(id)
      if (!el) return
      setActive(id)
      // 滚动动画期间锁定 IO 抢占（长距离平滑滚动 ~1s + 余量）
      lockUntilRef.current = Date.now() + 1400
      const reduced = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
      // 同步 hash（不产生默认跳转，保持可分享深链）
      try {
        history.replaceState(null, '', `#${id}`)
      } catch {
        /* 隐私模式等场景忽略 */
      }
    },
    [],
  )

  return (
    <nav
      aria-label="页面分区导航"
      className="sticky top-[100px] z-30 border-b border-border/60 bg-background/85 backdrop-blur-md lg:top-14"
    >
      <div className="nice-scroll mx-auto flex h-10 w-full max-w-7xl items-stretch gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
        <span className="micro-label mr-1 hidden shrink-0 items-center pr-3 text-[10px] sm:flex" aria-hidden>
          Sections
        </span>
        {items.map((i) => {
          const isActive = active === i.id
          return (
            <button
              key={i.id}
              type="button"
              onClick={() => jump(i.id)}
              aria-current={isActive ? 'true' : undefined}
              className={cn(
                'relative shrink-0 px-3 text-xs font-medium outline-none transition-colors first:pl-0 sm:px-4',
                isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="flex min-h-10 items-center">{i.label}</span>
              <span
                aria-hidden
                className={cn(
                  'absolute inset-x-2 bottom-0 h-[2px] transition-all duration-200 sm:inset-x-3',
                  isActive ? 'bg-gold opacity-100' : 'opacity-0',
                )}
              />
            </button>
          )
        })}
      </div>
    </nav>
  )
}
