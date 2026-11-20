'use client'

// ============================================================
// EmptyState / ErrorState / LoadingState · 统一空态/错误态/加载态（规格 §9.3/§14.1）
// - 所有列表与面板复用，不再各自实现；错误态必须提供重试入口
// - 图标按钮与操作具备可访问名称；加载态 role=status
// ============================================================

import { AlertTriangle, Inbox, Loader2 } from 'lucide-react'
import { useI18n } from '@/lib/i18n/provider'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function EmptyState({
  title,
  hint,
  icon: Icon = Inbox,
  action,
  className,
}: {
  title?: string
  hint?: string
  icon?: typeof Inbox
  action?: { label: string; onClick: () => void }
  className?: string
}) {
  const { t } = useI18n()
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-4 py-10 text-center', className)}>
      <Icon className="size-5 text-muted-foreground/60" aria-hidden />
      <p className="text-sm font-medium text-tsec">{title ?? t('state.empty')}</p>
      {hint ? <p className="max-w-sm text-xs leading-5 text-muted-foreground">{hint}</p> : null}
      {action ? (
        <Button type="button" variant="outline" size="sm" className="mt-1 h-9" onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
    </div>
  )
}

export function ErrorState({
  title,
  hint,
  onRetry,
  retryLabel,
  className,
}: {
  title?: string
  hint?: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
}) {
  const { t } = useI18n()
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center gap-2 px-4 py-10 text-center', className)}>
      <AlertTriangle className="size-5 text-rejected" aria-hidden />
      <p className="text-sm font-medium text-tsec">{title ?? t('state.errorTitle')}</p>
      {hint ? <p className="max-w-sm text-xs leading-5 text-muted-foreground">{hint}</p> : null}
      {onRetry ? (
        <Button type="button" variant="outline" size="sm" className="mt-1 h-9" onClick={onRetry}>
          {retryLabel ?? t('common.retry')}
        </Button>
      ) : null}
    </div>
  )
}

export function LoadingState({ label, className }: { label?: string; className?: string }) {
  const { t } = useI18n()
  return (
    <div role="status" aria-live="polite" className={cn('flex flex-col items-center justify-center gap-2 px-4 py-10 text-center', className)}>
      <Loader2 className="size-5 animate-spin text-muted-foreground/70" aria-hidden />
      <p className="text-xs text-muted-foreground">{label ?? t('common.loading')}</p>
    </div>
  )
}
