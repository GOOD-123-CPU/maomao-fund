'use client'

// Catlas V5 · 页脚（Claude 风格原型 .below）：单行居中弱化声明；
// mt-auto 保证短内容时贴近视口底部，pb 使用安全区内边距（iOS 底部安全区）

import { useI18n } from '@/lib/i18n/provider'

export function AppFooter({ className }: { className?: string }) {
  const { t } = useI18n()
  const year = new Date().getFullYear()
  return (
    <footer className={`w-full pb-[max(env(safe-area-inset-bottom),0.75rem)] ${className ?? ''}`}>
      <div className="mx-auto flex w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-1 px-6 py-4 text-center">
        <p className="text-[11px] tracking-[0.01em] text-subtle">
          {t('footer.brand')} <span suppressHydrationWarning>© {year}</span>
          <span className="mx-1.5" aria-hidden>
            ·
          </span>
          {t('footer.disclaimer')}
        </p>
      </div>
    </footer>
  )
}
