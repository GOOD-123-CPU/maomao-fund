'use client'

// Catlas V5 · 顶栏（Claude 风格原型复刻）
// - 左：移动端汉堡（≤768px 抽屉）+ 面包屑 Catlas / {page}
//   移动端（<768px）按 Claude App 范式：只留 汉堡 + 品牌字标，面包屑整组隐藏
//   （「Catlas > 首..」截断既丑又无信息量；页面名交给抽屉与视图标题）
// - 右：搜索（⌘K，≥900px 展开为胶囊）· 主题切换 · 竖分隔线 · 登录/注册（未登录）或账户菜单
// - 右栏开关仅研究视图出现（右栏功能保留，原型之外的增量能力）
// - 高度：桌面 76px（原型 .topbar），移动 64px；顶部预留 iOS 安全区

import { Menu, Search, ChevronRight, PanelRightClose, PanelRightOpen } from 'lucide-react'
import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { AccountControl } from '@/components/auth/account-control'
import { ThemeToggle } from '@/components/shell/theme-toggle'
import { useI18n } from '@/lib/i18n/provider'

interface TopbarProps {
  breadcrumb: string
  onGoHome: () => void
  onOpenDrawer: () => void
  onOpenSearch: () => void
  /** 关闭抽屉后焦点返回汉堡按钮（焦点管理） */
  hamburgerRef?: RefObject<HTMLButtonElement | null>
  /** 右侧状态栏当前是否可见（≥1100px 才有开关意义） */
  railVisible?: boolean
  /** 切换右侧状态栏显示/隐藏 */
  onToggleRail?: () => void
  /** 打开设置面板（AppShell 托管；顶栏不再放设置入口，由侧栏账户菜单进入） */
  onOpenSettings?: () => void
}

export function Topbar({
  breadcrumb,
  onGoHome,
  onOpenDrawer,
  onOpenSearch,
  hamburgerRef,
  railVisible = true,
  onToggleRail,
}: TopbarProps) {
  const { t } = useI18n()
  const railBtnLabel = railVisible ? t('rail.hideRail') : t('rail.showRail')

  return (
    <header className="sticky top-0 z-40 w-full bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="flex h-16 w-full items-center gap-2 px-3 min-[768px]:h-[76px] min-[768px]:gap-2.5 min-[768px]:px-10">
        <Button
          ref={hamburgerRef}
          variant="ghost"
          size="icon"
          aria-label={t('nav.openDrawer')}
          onClick={onOpenDrawer}
          className="relative size-10 min-[768px]:hidden after:absolute after:-inset-1 after:content-['']"
        >
          <Menu className="size-5" aria-hidden />
        </Button>

        {/* 面包屑：品牌 / {page}（brand 可点击回首页；移动端整组隐藏，Claude App 同款只留字标） */}
        <nav
          aria-label={t('rail.breadcrumbNav')}
          className="flex min-w-0 items-center gap-2.5 whitespace-nowrap text-xs"
        >
          <button
            type="button"
            onClick={onGoHome}
            className="flex min-h-11 shrink-0 items-center rounded-md px-1 font-semibold text-tsec outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            {t('nav.brand')}
          </button>
          <ChevronRight className="hidden size-3 shrink-0 text-subtle rtl:-scale-x-100 min-[768px]:block" aria-hidden />
          <span
            aria-current="page"
            className="hidden truncate font-medium text-muted-foreground min-[768px]:block"
          >
            {breadcrumb}
          </span>
        </nav>

        <div className="ms-auto flex items-center gap-1 min-[768px]:gap-2.5">
          {/* 搜索胶囊（≥900px）/ 图标（<900px） */}
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label={t('nav.searchShortcut')}
            title={t('rail.searchTitle')}
            className="relative hidden h-[33px] min-w-[140px] items-center gap-2 rounded-lg border border-border bg-transparent px-2.5 text-xs text-muted-foreground outline-none transition-colors hover:border-input focus-visible:ring-2 focus-visible:ring-ring/60 min-[900px]:inline-flex after:absolute after:-inset-1.5 after:rounded-lg after:content-['']"
          >
            <Search className="size-3.5" aria-hidden />
            <span>{t('nav.search')}</span>
            <kbd className="num ms-3 rounded border border-border px-1 py-px text-[10px]">⌘ K</kbd>
          </button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('nav.searchShortcut')}
            onClick={onOpenSearch}
            className="relative size-9 min-[900px]:hidden after:absolute after:-inset-1 after:content-['']"
          >
            <Search className="size-4.5" aria-hidden />
          </Button>

          <ThemeToggle />

          {railVisible && onToggleRail && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={railBtnLabel}
              title={railBtnLabel}
              onClick={onToggleRail}
              className="relative hidden size-9 min-[1100px]:inline-flex after:absolute after:-inset-1 after:content-['']"
            >
              {railVisible ? (
                <PanelRightClose className="size-4" aria-hidden />
              ) : (
                <PanelRightOpen className="size-4" aria-hidden />
              )}
            </Button>
          )}

          <span aria-hidden className="hidden h-[19px] w-px bg-border sm:block" />

          {/* 未登录：登录/注册（描边样式）；已登录：账户下拉 */}
          <AccountControl />
        </div>
      </div>
    </header>
  )
}
