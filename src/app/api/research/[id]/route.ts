import { requireUser, authErrorResponse, ownerFilter } from '@/lib/auth/server'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { mapAgent, mapDebate, mapDecision, mapSession } from '@/lib/pipeline/runner'
import type { ResearchDetailDTO } from '@/lib/types'

export const dynamic = 'force-dynamic'

/** GET /api/research/[id] — 研究详情（session + agents + debates + decision） */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user=await requireUser(_req)
    const { id } = await params
    const session = await db.researchSession.findFirst({
      where: { id, ...ownerFilter(user) },
      include: {
        agents: { orderBy: { createdAt: 'asc' } },
        debates: { orderBy: { createdAt: 'asc' } },
        decision: true,
      },
    })
    if (!session) {
      return NextResponse.json({ error: '研究不存在或已被删除' }, { status: 404 })
    }
    // 本次 vs 上次差异（P1-05）：同一标的上一次已完成研究的决策摘要
    let prevDecision: ResearchDetailDTO['prevDecision'] = null
    if (session.decision && session.stockCode) {
      const prev = await db.researchSession.findFirst({
        where: {
          stockCode: session.stockCode,
          status: 'completed',
          id: { not: session.id },
          createdAt: { lt: session.createdAt },
          ...ownerFilter(user),
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, decision: { select: { finalScore: true, rating: true } } },
      })
      if (prev?.decision) {
        prevDecision = {
          sessionId: prev.id,
          finalScore: prev.decision.finalScore,
          rating: prev.decision.rating,
          createdAt: prev.createdAt.toISOString(),
        }
      }
    }
    const detail: ResearchDetailDTO = {
      session: mapSession(session),
      agents: session.agents.map(mapAgent),
      debates: session.debates.map(mapDebate),
      decision: mapDecision(session.decision),
      prevDecision,
    }
    return NextResponse.json(detail)
  } catch (e) {
    const denied=authErrorResponse(e);if(denied)return denied
    console.error('[api/research/[id] GET]', e)
    return NextResponse.json({ error: '加载研究详情失败' }, { status: 500 })
  }
}

/** DELETE /api/research/[id] — 删除研究会话（支持随时删除研究议题；级联清除分析/辩论/决策，并同步清理对比组孤儿裁决） */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(_req)
    const { id } = await params
    const session = await db.researchSession.findFirst({
      where: { id, ...ownerFilter(user) },
      select: { id: true, status: true, groupId: true },
    })
    if (!session) {
      return NextResponse.json({ error: '研究不存在或已被删除' }, { status: 404 })
    }
    // 随时可删（含进行中）：删除后流水线后续写入会按会话缺失优雅中止，不崩进程
    await db.researchSession.delete({ where: { id: session.id } })
    // 对比组清理：组内剩余成员 <2 时移除孤儿裁决（与 /api/sessions/[id] 行为一致）
    let groupCleaned = false
    if (session.groupId) {
      const remaining = await db.researchSession.count({ where: { groupId: session.groupId } })
      if (remaining < 2) {
        await db.comparisonResult.deleteMany({ where: { groupId: session.groupId } })
        groupCleaned = true
      }
    }
    return NextResponse.json({ ok: true, deletedId: session.id, groupCleaned })
  } catch (e) {
    const denied = authErrorResponse(e)
    if (denied) return denied
    console.error('[api/research/[id] DELETE]', e)
    return NextResponse.json({ error: '删除研究失败' }, { status: 500 })
  }
}
