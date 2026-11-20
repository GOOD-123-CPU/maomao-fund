'use client'

// 轮询研究详情：status 未到 completed/failed 时拉取一次后按指数退避重试（2s→4s→8s→…封顶 30s）。
// 连续失败达到 MAX_CONSECUTIVE_ERRORS 才停止轮询并置 error（配合 research-view 的「实时同步中断」横幅可见化）。

import { useCallback, useEffect, useRef, useState } from 'react'
import type { QuoteSnapshot, ResearchDetailDTO } from '@/lib/types'

const POLL_INTERVAL_MS = 2000
const MAX_CONSECUTIVE_ERRORS = 5
const MAX_BACKOFF_MS = 30000

export function useResearchDetail(sessionId: string) {
  const [detail, setDetail] = useState<ResearchDetailDTO | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // 轮询可见状态：polling=是否仍在轮询；pollErrors=当前连续失败次数（成功即清零，retry 重置）
  const [polling, setPolling] = useState(true)
  const [pollErrors, setPollErrors] = useState(0)
  // 手动重试通过 bump retryTick 重启轮询循环（保留已加载数据，不整页回退到骨架屏）
  const [retryTick, setRetryTick] = useState(0)
  const errCountRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchOnce = useCallback(async (): Promise<ResearchDetailDTO | null> => {
    try {
      const res = await fetch(`/api/research/${sessionId}`, { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as (ResearchDetailDTO & { error?: string }) | null
      if (!res.ok || !body?.session) {
        throw new Error(body?.error ?? `加载研究失败 (${res.status})`)
      }
      errCountRef.current = 0
      setPollErrors(0)
      setError(null)
      setDetail(body)
      return body
    } catch (e) {
      errCountRef.current += 1
      setPollErrors(errCountRef.current)
      if (errCountRef.current >= MAX_CONSECUTIVE_ERRORS) {
        setError(e instanceof Error ? e.message : '加载研究失败')
      }
      return null
    } finally {
      setLoading(false)
    }
  }, [sessionId])

  // sessionId 变化：清空状态记忆（不放在轮询 effect 里，避免 retry 重启循环时误清已加载数据）
  useEffect(() => {
    setDetail(null)
    setError(null)
    setLoading(true)
    errCountRef.current = 0
    setPollErrors(0)
  }, [sessionId])

  useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    setPolling(true)

    const loop = async () => {
      const data = await fetchOnce()
      if (cancelled) return
      const done = !!data && (data.session.status === 'completed' || data.session.status === 'failed')
      if (!done && errCountRef.current < MAX_CONSECUTIVE_ERRORS) {
        // 指数退避：连续失败越多，重试间隔越长（2s→4s→8s→16s→30s 封顶）
        const delay = Math.min(POLL_INTERVAL_MS * 2 ** errCountRef.current, MAX_BACKOFF_MS)
        timerRef.current = setTimeout(loop, delay)
      } else {
        setPolling(false)
      }
    }
    void loop()

    return () => {
      cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [sessionId, fetchOnce, retryTick])

  const retry = useCallback(() => {
    errCountRef.current = 0
    setPollErrors(0)
    setError(null)
    setLoading(true)
    setPolling(true)
    setRetryTick((t) => t + 1)
  }, [])

  /** 行情存证快照（研究时点，PlanMeta.quote） */
  const metaQuote: QuoteSnapshot | null = detail?.session.meta?.quote ?? null

  return { detail, error, loading, retry, refetch: fetchOnce, metaQuote, polling, pollErrors }
}
