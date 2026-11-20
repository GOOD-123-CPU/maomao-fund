'use client'

// ============================================================
// Catlas · 语音输入 hook（录音状态机：idle → requesting → recording → transcribing）
// - 60s 达上限自动停止并转写；组件卸载自动 abort（StrictMode 安全）
// - 转写成功经 onTranscript 注入输入框；失败经 onError 上报错误码（组件层映射 i18n toast）
// ============================================================

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  startVoiceRecording,
  transcribeRecording,
  isVoiceInputSupported,
  VoiceError,
  type VoiceErrorCode,
  type VoiceRecording,
} from '@/lib/voice/recorder'

export type VoicePhase = 'idle' | 'requesting' | 'recording' | 'transcribing'

/** useSyncExternalStore 订阅占位：能力静态，无外部事件源 */
const subscribeNothing = () => () => {}

/** 单次录音上限：60s（超过自动停止并转写，避免误挂机产生超长录音） */
export const VOICE_MAX_DURATION_MS = 60_000

export interface UseVoiceInputOptions {
  /** 转写成功回调（文本已 trim 且非空） */
  onTranscript: (text: string) => void
  /** 失败回调（错误码 → 组件层 i18n） */
  onError?: (code: VoiceErrorCode) => void
}

export function useVoiceInput({ onTranscript, onError }: UseVoiceInputOptions) {
  const [phase, setPhase] = useState<VoicePhase>('idle')
  const [elapsedMs, setElapsedMs] = useState(0)
  // 能力检测：useSyncExternalStore 同步外部能力（SSR 快照恒 false，hydration 后客户端快照接管，无 mismatch）
  const supported = useSyncExternalStore(
    subscribeNothing,
    isVoiceInputSupported,
    () => false,
  )

  const recordingRef = useRef<VoiceRecording | null>(null)
  const tickRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)
  const phaseRef = useRef<VoicePhase>('idle')
  const disposedRef = useRef(false)

  // 回调走 ref：录音期间的最新引用始终生效，且不抖动 effect 依赖
  const onTranscriptRef = useRef(onTranscript)
  const onErrorRef = useRef(onError)
  useEffect(() => {
    onTranscriptRef.current = onTranscript
    onErrorRef.current = onError
  })

  useEffect(() => {
    disposedRef.current = false
    return () => {
      disposedRef.current = true
      recordingRef.current?.abort()
      recordingRef.current = null
      if (tickRef.current !== null) window.clearInterval(tickRef.current)
    }
  }, [])

  const setPhaseSafe = (next: VoicePhase) => {
    if (disposedRef.current) return
    phaseRef.current = next
    setPhase(next)
  }

  const clearTimers = useCallback(() => {
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current)
      tickRef.current = null
    }
  }, [])

  const fail = useCallback(
    (code: VoiceErrorCode) => {
      recordingRef.current = null
      setPhaseSafe('idle')
      clearTimers()
      setElapsedMs(0)
      onErrorRef.current?.(code)
    },
    [clearTimers],
  )

  const finish = useCallback(
    async (blob: Blob) => {
      setPhaseSafe('transcribing')
      clearTimers()
      try {
        const text = await transcribeRecording(blob)
        if (disposedRef.current) return
        if (!text) {
          fail('empty')
          return
        }
        setPhaseSafe('idle')
        setElapsedMs(0)
        onTranscriptRef.current(text)
      } catch (e) {
        fail(e instanceof VoiceError ? e.code : 'failed')
      }
    },
    [clearTimers, fail],
  )

  const start = useCallback(async () => {
    if (phaseRef.current !== 'idle') return
    if (!isVoiceInputSupported()) {
      onErrorRef.current?.('unsupported')
      return
    }
    setPhaseSafe('requesting')
    try {
      const recording = await startVoiceRecording()
      if (disposedRef.current) {
        recording.abort()
        return
      }
      recordingRef.current = recording
      startedAtRef.current = Date.now()
      setElapsedMs(0)
      setPhaseSafe('recording')
      tickRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - startedAtRef.current)
      }, 200)
    } catch (e) {
      fail(e instanceof VoiceError ? e.code : 'failed')
    }
  }, [fail])

  const stop = useCallback(async () => {
    const recording = recordingRef.current
    if (!recording || phaseRef.current !== 'recording') return
    recordingRef.current = null
    let blob: Blob
    try {
      blob = await recording.stop()
    } catch (e) {
      fail(e instanceof VoiceError ? e.code : 'failed')
      return
    }
    await finish(blob)
  }, [fail, finish])

  const cancel = useCallback(() => {
    recordingRef.current?.abort()
    recordingRef.current = null
    clearTimers()
    setPhaseSafe('idle')
    setElapsedMs(0)
  }, [clearTimers])

  // 录音达上限：自动停止并转写（统一 setTimeout 路径，remain ≤ 0 时立即异步触发）
  useEffect(() => {
    if (phase !== 'recording') return
    const remain = VOICE_MAX_DURATION_MS - (Date.now() - startedAtRef.current)
    const t = window.setTimeout(() => void stop(), Math.max(0, remain))
    return () => window.clearTimeout(t)
  }, [phase, stop])

  return { phase, elapsedMs, supported, start, stop, cancel }
}
