'use client'

// 认证页 v3：Claude / ChatGPT 式全屏认证页（替代旧分栏弹窗）
// 设计基准（对标 claude.ai / chatgpt.com 登录页）：
// - 全屏接管（fixed inset-0 纯背景色），不再悬浮弹窗 + 品牌分栏
// - 纯净单栏居中：品牌标 → 大标题 → 副句 → 字段 → 主按钮 → 切换链接 → 页脚
// - 字段去掉内嵌图标，输入框加大（h-12），主按钮整宽圆角，留白充分
// - 交互完整性保留：Esc 关闭 / 滚动锁定 / 自动聚焦 / 显示密码切换 /
//   aria-invalid + sr-only 规则句 / 错误完整句不暴露技术细节 / 提交防双击
// - 校验规则与 /api/auth 完全一致：用户名 3—32 位字母数字下划线；密码 8—128 位含字母与数字

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, EyeOff, Loader2, X } from 'lucide-react'
import { useAuth } from './auth-provider'
import { useI18n } from '@/lib/i18n/provider'
import { BrandMark } from '@/components/brand-mark'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type AuthMode = 'login' | 'register'

interface AuthDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** 大号认证输入框：h-12 圆角，无内嵌图标（Claude/ChatGPT 式） */
function AuthField({ children, invalid }: { children: React.ReactNode; invalid?: boolean }) {
  return (
    <div className="relative">
      {children}
      {invalid && (
        <span aria-hidden className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-destructive/60" />
      )}
    </div>
  )
}

export function AuthDialog({ open, onOpenChange }: AuthDialogProps) {
  const { refresh } = useAuth()
  const { t } = useI18n()
  const [mode, setMode] = useState<AuthMode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const usernameRef = useRef<HTMLInputElement>(null)

  const isLogin = mode === 'login'

  // 打开时：重置敏感字段 + 锁定页面滚动 + 自动聚焦；Esc 关闭
  useEffect(() => {
    if (!open) return
    setPassword('')
    setShowPw(false)
    setError('')
    setBusy(false)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false)
    }
    window.addEventListener('keydown', onKey)
    const focusTimer = window.setTimeout(() => usernameRef.current?.focus(), 60)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
      window.clearTimeout(focusTimer)
    }
  }, [open, onOpenChange])

  const switchMode = (m: AuthMode) => {
    setMode(m)
    setError('')
    setPassword('')
    setShowPw(false)
    window.setTimeout(() => usernameRef.current?.focus(), 30)
  }

  /** 服务端错误 → 面向用户的完整句（不暴露技术细节） */
  const mapServerError = (status: number, serverMessage?: string): string => {
    if (status === 409) return t('auth.error.conflict')
    if (status === 401) return t('auth.error.loginFailed')
    if (status === 400 && typeof serverMessage === 'string') {
      if (serverMessage.includes('用户名')) return t('auth.error.username')
      if (serverMessage.includes('密码')) return t('auth.error.password')
    }
    return t('auth.error.generic')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    // 客户端预校验：完整句提示（与 /api/auth 规则一致）
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(username.trim())) {
      setError(t('auth.error.username'))
      return
    }
    if (password.length < 8 || password.length > 128 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError(t('auth.error.password'))
      return
    }
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/auth/' + mode, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password, ...(mode === 'register' ? { displayName } : {}) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw Object.assign(new Error(mapServerError(res.status, body?.error)), { handled: true })
      setPassword('')
      await refresh()
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error && (err as Error & { handled?: boolean }).handled
        ? err.message
        : t('auth.error.generic'))
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  const usernameInvalid = error === t('auth.error.username')
  const passwordInvalid = error === t('auth.error.password')

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isLogin ? t('auth.heading.login') : t('auth.heading.register')}
      className="auth-enter fixed inset-0 z-[90] flex flex-col overflow-y-auto bg-background"
    >
      {/* 关闭：回到工作台（fixed 不随滚动区移动，深浅两版都清晰） */}
      <button
        type="button"
        onClick={() => onOpenChange(false)}
        aria-label={t('auth.close')}
        className="fixed end-4 top-4 z-10 flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <X className="size-5" aria-hidden />
      </button>

      {/* 单列 flex：内容区 flex-1 垂直居中，页脚 mt-auto 贴底；内容溢出时页脚自然被推下 */}
      <div className="flex min-h-full flex-col">
        <div className="flex flex-1 items-center justify-center px-5 py-12">
          <div className="auth-enter-card w-full max-w-[400px]">
          {/* 品牌标：只放标识本身（Claude/ChatGPT 登录页均不带文字标） */}
          <div className="flex justify-center">
            <BrandMark className="size-[60px]" />
          </div>

          <h1 className="mt-7 text-center text-[26px] font-semibold tracking-tight text-foreground">
            {isLogin ? t('auth.heading.login') : t('auth.heading.register')}
          </h1>
          <p className="mt-2.5 text-center text-sm leading-6 text-muted-foreground">
            {isLogin ? t('auth.sub.login') : t('auth.sub.register')}
          </p>

          <form className="mt-8 space-y-5" onSubmit={(e) => void submit(e)} noValidate>
            <div className="space-y-2">
              <label htmlFor="auth-username" className="block text-[13px] font-medium text-foreground">
                {t('auth.username.label')}
              </label>
              <AuthField invalid={usernameInvalid}>
                <Input
                  ref={usernameRef}
                  id="auth-username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  minLength={3}
                  maxLength={32}
                  pattern="[a-zA-Z0-9_]+"
                  placeholder={t('auth.username.ph')}
                  aria-describedby="auth-username-rule"
                  aria-invalid={usernameInvalid}
                  className="h-12 rounded-xl border-border bg-card text-[15px]"
                />
              </AuthField>
              <p id="auth-username-rule" className="sr-only">{t('auth.username.rule')}</p>
            </div>

            {mode === 'register' && (
              <div className="space-y-2">
                <label htmlFor="auth-displayname" className="block text-[13px] font-medium text-foreground">
                  {t('auth.displayname.label')} <span className="font-normal text-muted-foreground">{t('auth.displayname.optional')}</span>
                </label>
                <Input
                  id="auth-displayname"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={40}
                  placeholder={t('auth.displayname.ph')}
                  className="h-12 rounded-xl border-border bg-card text-[15px]"
                />
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="auth-password" className="block text-[13px] font-medium text-foreground">
                {t('auth.password.label')}
              </label>
              <AuthField invalid={passwordInvalid}>
                <Input
                  id="auth-password"
                  type={showPw ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  maxLength={128}
                  placeholder="••••••••"
                  aria-describedby="auth-password-rule"
                  aria-invalid={passwordInvalid}
                  className="h-12 rounded-xl border-border bg-card pe-12 text-[15px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? t('auth.password.hide') : t('auth.password.show')}
                  aria-pressed={showPw}
                  className="absolute end-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  {showPw ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                </button>
              </AuthField>
              <p id="auth-password-rule" className="sr-only">{t('auth.password.rule')}</p>
              {/* 规则 / 找回提示：字段下方弱化文案（ChatGPT 式） */}
              <p className="text-xs leading-5 text-muted-foreground">
                {mode === 'login' ? t('auth.password.ruleLogin') : t('auth.password.ruleRegister')}
              </p>
            </div>

            {error && (
              <p role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-[13px] leading-5 text-destructive">
                <span aria-hidden className="mt-[7px] size-1.5 shrink-0 rounded-full bg-destructive" />
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className={cn(
                'flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[15px] font-semibold text-primary-foreground',
                'shadow-[0_1px_2px_rgb(0_0_0/6%),0_0_28px_-10px_color-mix(in_oklab,var(--primary)_80%,transparent)]',
                'outline-none transition-all hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring/60',
                'disabled:cursor-not-allowed disabled:opacity-60',
              )}
            >
              {busy ? (
                <span role="status" className="flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  {t('auth.submitting')}
                </span>
              ) : (
                isLogin ? t('auth.cta.login') : t('auth.cta.register')
              )}
            </button>
          </form>

          {/* 切换登录 / 注册（链接式，ChatGPT 同款） */}
          <p className="mt-7 text-center text-sm text-muted-foreground">
            {isLogin ? (
              <>
                {t('auth.switchToRegisterText')}{' '}
                <button
                  type="button"
                  className="font-semibold text-primary outline-none hover:underline focus-visible:underline"
                  onClick={() => switchMode('register')}
                >
                  {t('auth.switchToRegisterCta')}
                </button>
              </>
            ) : (
              <>
                {t('auth.switchToLoginText')}{' '}
                <button
                  type="button"
                  className="font-semibold text-primary outline-none hover:underline focus-visible:underline"
                  onClick={() => switchMode('login')}
                >
                  {t('auth.switchToLoginCta')}
                </button>
              </>
            )}
          </p>
          </div>
        </div>

        {/* 页脚（Claude 式弱化落款） */}
        <footer className="pb-7 text-center">
          <p className="text-[11px] leading-5 text-subtle">Catlas © 2026</p>
          <p className="mt-0.5 text-[11px] leading-5 text-subtle">{t('auth.footNote')}</p>
        </footer>
      </div>
    </div>
  )
}
