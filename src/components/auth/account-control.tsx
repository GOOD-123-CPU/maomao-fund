'use client'

// 猫猫fund · 账户控制 v3（Claude/ChatGPT 式账户区）
// - 未登录：登录/注册按钮 → AuthDialog（全屏认证页）
// - 已登录：头像下拉菜单（身份信息 + 角色徽章 + 管理员「管理控制台」入口 + 退出登录）
// - 管理员与普通用户的界面差异（对标 ChatGPT Workspace / Claude Organization）：
//   ① 顶栏头像旁常驻角色徽章（管理员 = 金色盾牌 chip，普通用户 = 中性 chip）
//   ② 菜单内管理员独占「管理控制台」入口 → AdminConsoleDialog（全局托管于 AuthProvider）
//   ③ 控制台：统计 + 搜索 + 账户列表 + 停用/启用（停用即时撤销会话）

import { useState } from 'react'
import { LogOut, ShieldCheck } from 'lucide-react'
import { useAuth } from './auth-provider'
import { RoleChip } from './admin-console'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/lib/i18n/provider'

/** 头像首字（显示名 > 用户名首字符） */
function avatarText(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?'
}

export function AccountControl() {
  const { t } = useI18n()
  const { user, loading, open, setOpen, logout, setAdminOpen } = useAuth()
  const [menuError, setMenuError] = useState('')

  if (loading) {
    return <span className="text-xs text-muted-foreground">{t('acct.loading')}</span>
  }

  if (!user) {
    return (
      <Button
        size="sm"
        variant="outline"
        className="h-[33px] gap-1 rounded-lg border-input bg-card px-3 text-xs font-semibold text-foreground shadow-[0_1px_2px_rgb(0_0_0/4%)] transition-colors hover:border-primary/70 hover:bg-card hover:text-primary"
        onClick={() => setOpen(true)}
      >
        {t('acct.loginRegister')}
      </Button>
    )
  }

  const isAdmin = user.role === 'ADMIN'

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('acct.menuLabel', { name: user.displayName })}
            className="flex min-h-9 items-center gap-2 rounded-full border border-border bg-[var(--panel)] py-1 pe-2.5 ps-1 transition-colors hover:border-gold/50"
          >
            <Avatar className="size-7">
              <AvatarFallback className={isAdmin ? 'bg-gold/15 text-xs font-bold text-gold' : 'bg-accent-faint text-xs font-bold text-primary'}>
                {avatarText(user.displayName || user.username)}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-24 truncate text-xs font-medium sm:inline">{user.displayName}</span>
            {/* 角色徽章常驻（管理员金色盾牌 / 普通用户中性），界面身份一目了然 */}
            <RoleChip role={user.role} className="hidden md:inline-flex" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel>
            <p className="flex items-center gap-2 text-sm font-semibold">
              {user.displayName}
              <RoleChip role={user.role} />
            </p>
            <p className="mt-0.5 text-xs font-normal text-muted-foreground">@{user.username}</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {isAdmin && (
            <DropdownMenuItem onClick={() => setAdminOpen(true)}>
              <ShieldCheck className="me-2 size-4 text-gold" aria-hidden />
              {t('acct.console.title')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => void logout().catch((e) => setMenuError(e.message))}
            className="text-destructive focus:text-destructive"
          >
            <LogOut className="me-2 size-4" aria-hidden />
            {t('acct.logout')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {menuError && (
        <p role="alert" className="absolute end-4 top-14 z-50 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {menuError}
        </p>
      )}
    </>
  )
}
