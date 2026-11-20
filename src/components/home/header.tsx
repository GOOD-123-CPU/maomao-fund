'use client'

// 兼容 shim：旧「终端命令栏 Header」已在 V3 重设计中删除（逻辑迁移至 src/components/shell/）。
// research/workbench-shell.tsx（冻结文件）仍引用本文件，此处保留同名导出并适配为 V3 顶栏。

import { useRouter } from 'next/navigation'
import { BrandMark } from '@/components/brand-mark'
import { AccountControl } from '@/components/auth/account-control'
import { ThemeToggle, UpdownToggle } from '@/components/shell/theme-toggle'

interface HeaderProps {
  /** 兼容保留：V3 顶栏不再区分视图形态 */
  view?: 'home' | 'research'
  onLogoClick?: () => void
}

export function Header({ onLogoClick }: HeaderProps) {
  const router = useRouter()
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
        <button
          type="button"
          onClick={onLogoClick ?? (() => void router.push('/'))}
          aria-label="Catlas 首页"
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg px-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <BrandMark className="size-8 shrink-0" />
          <span className="text-[15px] font-bold tracking-tight">Catlas</span>
        </button>

        <nav className="ml-6 hidden items-center gap-5 text-xs text-muted-foreground lg:flex" aria-label="工作台导航">
          <a href="/filings" className="transition-colors hover:text-foreground">财报核验</a>
          <a href="/forecast" className="transition-colors hover:text-foreground">预测实验</a>
          <a href="/evidence" className="transition-colors hover:text-foreground">证据工程</a>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <AccountControl />
          <UpdownToggle />
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}
