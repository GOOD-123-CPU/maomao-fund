'use client'

// ============================================================
// Catlas · 语音输入按钮（首页 Composer / 对话 Composer 共用）
// - 交互：点击开始录音 → 再次点击结束并转写 → 转写文本经 onTranscript 注入输入框
// - 状态视觉：请求中/识别中 spinner；录音中 bear 色脉冲 + LED 计时浮层（Aurora micro-label）
// - 错误映射 i18n toast；不支持语音输入的浏览器自动隐藏
// - 尺寸默认与首页「+」一致（34px），对话页经 className 覆写为 32px/9px 圆角
// ============================================================

import { Loader2, Mic } from 'lucide-react'
import { useI18n } from '@/lib/i18n/provider'
import { useToast } from '@/hooks/use-toast'
import { useVoiceInput } from '@/hooks/use-voice-input'
import { cn } from '@/lib/utils'

/** ms → m:ss */
function fmtClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function VoiceInputButton({
  onTranscript,
  disabled,
  className,
}: {
  onTranscript: (text: string) => void
  /** 外部禁用（提交中 / 上传中等） */
  disabled?: boolean
  /** 尺寸覆写（默认 34px 圆角 10px，与首页「+」一致） */
  className?: string
}) {
  const { t } = useI18n()
  const { toast } = useToast()
  const voice = useVoiceInput({
    onTranscript,
    onError: (code) => {
      const title =
        code === 'denied'
          ? t('voice.denied')
          : code === 'not_found'
            ? t('voice.noMic')
            : code === 'unsupported'
              ? t('voice.unsupported')
              : code === 'empty'
                ? t('voice.empty')
                : code === 'login'
                  ? t('voice.loginRequired')
                  : t('voice.failed')
      toast({ title, variant: 'destructive' })
    },
  })

  // 能力检测未完成/不支持：直接隐藏（SSR 首帧 supported=false，hydration 后恢复，无闪烁问题）
  if (!voice.supported) return null

  const recording = voice.phase === 'recording'
  const busy = voice.phase === 'requesting' || voice.phase === 'transcribing'
  const label = recording ? t('voice.stopHint') : t('voice.input')

  return (
    <span className="relative inline-flex shrink-0">
      {/* 录音/转写状态浮层（Aurora micro-label + LED） */}
      {(recording || voice.phase === 'transcribing') && (
        <span
          role="status"
          className="micro-label pointer-events-none absolute -top-9 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 shadow-[var(--glow)]"
        >
          <span aria-hidden className={cn('led', recording ? 'animate-pulse text-bear' : 'text-pending')} />
          {recording ? `${t('voice.recording')} · ${fmtClock(voice.elapsedMs)}` : t('voice.transcribing')}
        </span>
      )}
      <button
        type="button"
        onClick={() => (recording ? void voice.stop() : void voice.start())}
        disabled={disabled || busy}
        title={label}
        aria-label={label}
        aria-pressed={recording}
        className={cn(
          'flex items-center justify-center rounded-[10px] border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-50',
          recording
            ? 'border-bear/60 bg-bear/10 text-bear'
            : 'border-border text-tsec hover:bg-accent/50 hover:text-foreground',
          className ?? 'size-[34px]',
        )}
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <span className="relative flex items-center justify-center">
            {recording && <span aria-hidden className="absolute size-6 animate-ping rounded-full bg-bear/30" />}
            <Mic className="relative size-4" aria-hidden />
          </span>
        )}
      </button>
    </span>
  )
}
