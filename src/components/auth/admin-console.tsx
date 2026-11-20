'use client'

// 管理控制台 v2：Claude/ChatGPT 式工作区管理面板（管理员专属界面差异化的核心）
// - 头部：盾形徽章 + 标题 + 职责说明（gold 色系，与普通用户面板区隔）
// - 统计行：账户总数 / 活跃账户 / 已停用（管理员一眼掌握全局）
// - 搜索过滤 + 账户列表：角色徽章（RoleChip）、状态点、加入时间、停用/启用
// - 全局托管在 AuthProvider（顶栏账户菜单 / 侧栏账户菜单均可打开）
// - 停用即时撤销该账户会话（PATCH /api/admin/users）；不可停用自己 / 最后一名有效管理员

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Search, ShieldCheck, UsersRound } from 'lucide-react'
import { useI18n } from '@/lib/i18n/provider'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

export type ManagedUser = {
  id: string
  username: string
  displayName: string
  role: string
  disabled: boolean
  createdAt: string
}

/** 角色徽章：管理员 = 金色盾牌 chip；普通用户 = 中性 chip（顶栏 / 侧栏 / 控制台共用） */
export function RoleChip({ role, className }: { role: string; className?: string }) {
  const { t } = useI18n()
  const admin = role === 'ADMIN'
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-[3px] text-[10px] font-bold leading-none',
        admin ? 'bg-gold/15 text-gold' : 'bg-muted text-muted-foreground',
        className,
      )}
    >
      {admin && <ShieldCheck className="size-3" aria-hidden />}
      {admin ? t('acct.admin') : t('acct.member')}
    </span>
  )
}

/** 头像首字（显示名 > 用户名首字符） */
function avatarText(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?'
}

function StatCard({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      <p className={cn('num text-lg font-bold leading-6', warn && value > 0 ? 'text-gold' : 'text-foreground')}>{value}</p>
      <p className="mt-0.5 text-[10px] font-medium text-muted-foreground">{label}</p>
    </div>
  )
}

interface AdminConsoleDialogProps {
  open: boolean
  onClose: () => void
  /** 当前管理员自身 id（不可在面板中停用自己） */
  selfId: string | null
}

export function AdminConsoleDialog({ open, onClose, selfId }: AdminConsoleDialogProps) {
  const { t } = useI18n()
  const [rows, setRows] = useState<ManagedUser[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')

  const load = async () => {
    const res = await fetch('/api/admin/users', { cache: 'no-store' })
    const body = await res.json()
    if (!res.ok) throw Error(body.error)
    setRows(body.users)
  }

  useEffect(() => {
    if (!open) return
    setQuery('')
    setError('')
    setLoading(true)
    void load()
      .catch((e) => setError(e instanceof Error ? e.message : t('acct.opFailed')))
      .finally(() => setLoading(false))
  }, [open, t])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter(
      (r) => r.username.toLowerCase().includes(q) || r.displayName.toLowerCase().includes(q),
    )
  }, [rows, query])

  const stats = useMemo(
    () => ({
      total: rows.length,
      active: rows.filter((r) => !r.disabled).length,
      disabled: rows.filter((r) => r.disabled).length,
    }),
    [rows],
  )

  const toggle = async (row: ManagedUser) => {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, disabled: !row.disabled }),
      })
      if (!res.ok) throw Error((await res.json()).error)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('acct.opFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent className="max-h-[88vh] overflow-hidden rounded-2xl p-0 sm:max-w-[660px]">
        {/* 头部：盾形徽章 + 统计（管理员专属 gold 色系） */}
        <div className="border-b border-border px-6 pb-5 pt-6">
          <DialogHeader className="flex-row items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold" aria-hidden>
              <ShieldCheck className="size-5.5" />
            </span>
            <div className="space-y-1.5">
              <DialogTitle className="text-base font-bold leading-5">{t('acct.console.title')}</DialogTitle>
              <DialogDescription className="text-xs leading-5">{t('acct.console.desc')}</DialogDescription>
            </div>
          </DialogHeader>
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <StatCard label={t('acct.console.statTotal')} value={stats.total} />
            <StatCard label={t('acct.console.statActive')} value={stats.active} />
            <StatCard label={t('acct.console.statDisabled')} value={stats.disabled} warn />
          </div>
        </div>

        {/* 搜索 */}
        <div className="px-6 pt-4">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('acct.console.searchPh')}
              aria-label={t('acct.console.searchPh')}
              className="h-10 rounded-xl ps-9"
            />
          </div>
        </div>

        {/* 账户列表（限高滚动） */}
        <div className="nice-scroll max-h-[42vh] min-h-[180px] overflow-y-auto px-6 pb-6 pt-3">
          {loading ? (
            <p role="status" className="flex h-32 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {t('acct.loading')}
            </p>
          ) : filtered.length === 0 ? (
            <p className="flex h-32 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <UsersRound className="size-5 opacity-60" aria-hidden />
              {t('acct.console.empty')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {filtered.map((row) => {
                const self = row.id === selfId
                return (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5"
                  >
                    <Avatar className="size-9">
                      <AvatarFallback className={cn('text-xs font-bold', row.disabled ? 'bg-muted text-muted-foreground' : 'bg-accent-faint text-primary')}>
                        {avatarText(row.displayName || row.username)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-semibold leading-5">
                        <span className="truncate">{row.displayName}</span>
                        {self && (
                          <span className="shrink-0 rounded-md bg-secondary px-1.5 py-px text-[10px] font-bold text-muted-foreground">
                            {t('acct.console.you')}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">@{row.username} · {t('acct.console.joined')} {row.createdAt?.slice(0, 10)}</p>
                    </div>
                    <RoleChip role={row.role} />
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-[3px] text-[10px] font-bold leading-none',
                        row.disabled ? 'bg-muted text-muted-foreground' : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
                      )}
                    >
                      <span aria-hidden className={cn('size-1.5 rounded-full', row.disabled ? 'bg-muted-foreground/50' : 'bg-emerald-500')} />
                      {row.disabled ? t('acct.disabled') : t('acct.active')}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg px-3 text-xs"
                      disabled={busy || self}
                      onClick={() => void toggle(row)}
                    >
                      {self ? t('acct.currentAdmin') : row.disabled ? t('acct.enable') : t('acct.disable')}
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}

          {error && (
            <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs leading-5 text-destructive">
              <span aria-hidden className="mt-1 size-1.5 shrink-0 rounded-full bg-destructive" />
              {error}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
