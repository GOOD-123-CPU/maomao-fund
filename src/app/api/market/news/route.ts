import { NextRequest, NextResponse } from 'next/server'
import { searchNews, toNewsItems } from '@/lib/ai/search'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/market/news?q=...&num=8&days=30 — 实时资讯检索（联网 web research）
 * - 由 z-ai web_search 提供真实网络检索，结果原样透传（标题/来源/日期/链接/摘要），零虚构
 * - 结果仅作研究线索，附来源链接可溯源；不做任何 AI 改写
 */
export async function GET(req: NextRequest) {
  const params = new URL(req.url).searchParams
  const q = (params.get('q') ?? '').trim().slice(0, 120)
  const num = Math.min(10, Math.max(3, Number(params.get('num')) || 8))
  const days = Math.min(90, Math.max(1, Number(params.get('days')) || 30))
  if (!q) {
    return NextResponse.json({ error: '缺少检索词' }, { status: 400 })
  }
  try {
    const items = await searchNews(q, num, days)
    return NextResponse.json(
      { items: toNewsItems(items, num), ts: Date.now() },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    console.error('[api/market/news]', e)
    const msg = e instanceof Error ? e.message : ''
    if (msg === 'SEARCH_TIMEOUT') {
      return NextResponse.json({ error: '检索超时，请稍后重试' }, { status: 504 })
    }
    return NextResponse.json({ error: '检索失败，请稍后重试' }, { status: 502 })
  }
}
