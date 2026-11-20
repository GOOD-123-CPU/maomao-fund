import { requireUser, authErrorResponse, ownerFilter } from '@/lib/auth/server'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { launchResearch, listSessions } from '@/lib/pipeline/runner'
import { resolveQuery } from '@/lib/research/resolve-query'
import { getModelSpec, isStrength, DEFAULT_MODEL_ID, type ResearchMode, type Strength } from '@/lib/ai/model-catalog'
import { MAX_ATTACHMENTS } from '@/lib/attachments'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** POST /api/research — 发起研究（单标的或对比模式；携带用户生成参数：模式/模型/思考/强度） */
export async function POST(req: NextRequest) {
  try {
    const user=await requireUser(req,{write:true})
    const body = (await req.json().catch(() => null)) as {
      query?: string; outputLang?: string; mode?: string; modelId?: string; thinking?: boolean; strength?: string; webNews?: boolean; attachments?: { id?: string }[]
    } | null
    const query = typeof body?.query==='string' ? body.query.trim() : ''
    if (!query) {
      return NextResponse.json({ error: '请输入股票名称、代码或投资问题' }, { status: 400 })
    }
    if (query.length > 200) {
      return NextResponse.json({ error: '输入过长，请精简后重试' }, { status: 400 })
    }

    // 用户生成参数（服务端权威校验，非法值回退默认；qa 模式不建研究会话，走 /api/qa）
    const mode: ResearchMode = body?.mode === 'deep' ? 'deep' : 'standard'
    const modelId = typeof body?.modelId === 'string' && body.modelId ? getModelSpec(body.modelId).id : DEFAULT_MODEL_ID
    const thinking = body?.thinking === true
    const strength: Strength = isStrength(body?.strength) ? body.strength : 'high'
    // 实时资讯开关（默认 true，与历史行为一致）：false 时流水线跳过新闻采集
    const webNews = body?.webNews !== false
    const genParams = { mode, modelId, thinking, strength, webNews }
    const resolution=await resolveQuery(query)
    if(!resolution.researchAllowed) return NextResponse.json({error:resolution.answer,resolution},{status:422})

    // 轻量预判：是否为对比类问题（A vs B / A 和 B / A 与 B）
    // 深度测试修复：原正则漏接「哪个更值得」等高频对比句式
    // （「贵州茅台和五粮液哪个更值得投资」曾退化为单标的）；
    // 并增加确定性守卫：目录解析出的标的不足 2 个时不进入对比模式，
    // 避免两个 session 认领同一标的产生重复研究。
    const vsPatterns = [
      /\bvs\b/i, /\bVS\b/, /对比/, /比较/, /还是/,
      /[谁哪]个?更/, /[谁哪]个?[好坏强]/, /哪家[好坏强]/, /哪只[好坏强]/, /更值得/, /更好/,
      /(.+)和(.{2,12}?)(现在|目前|谁|哪个|怎么样|如何)/, /(.+)与(.{2,12}?)(现在|目前|谁|哪个|怎么样|如何)/,
    ]
    const isCompare = vsPatterns.some((re) => re.test(query)) && resolution.targets.length >= 2

    // §8.4 研究输出语言：作为任务参数记录（仅记录与可追溯，不改变当前流水线的生成语言口径）
    const outputLang = typeof body?.outputLang==='string' && body.outputLang.length <= 24 ? body.outputLang || null : null

    // 用户附件（Composer「+」上传）：仅登记归属校验后的元数据到 meta，
    // 内容（图片视觉转写 / PDF・文本抽取）由流水线在 planning 阶段读取
    const attachIds = Array.isArray(body?.attachments)
      ? [...new Set((body!.attachments as { id?: string }[])
          .filter((a): a is { id: string } => !!a && typeof a.id === 'string' && a.id.length > 0 && a.id.length <= 64)
          .map((a) => a.id))].slice(0, MAX_ATTACHMENTS)
      : []
    const attachMetas = attachIds.length > 0
      ? await db.uploadedFile.findMany({
          where: { id: { in: attachIds }, ownerId: user.id },
          select: { id: true, name: true, mime: true, size: true },
        })
      : []

    if (!isCompare) {
      const session = await db.researchSession.create({
        data: { ownerId:user.id, query, intent: 'single', outputLang, status: 'queued', progress: 2, currentStepLabel: mode === 'deep' ? '深度研究排队中…' : '排队中…', meta: JSON.stringify({ params: genParams, ...(attachMetas.length > 0 ? { attachments: attachMetas } : {}) }) },
      })
      launchResearch(session.id)
      return NextResponse.json({
        sessions: [{ id: session.id, stockCode: session.stockCode, stockName: session.stockName, status: session.status, intent: session.intent, groupId: session.groupId }],
        groupId: null,
      })
    }

    // 对比模式：预创建两个 session，共享 groupId；各自 pipeline 的 planner 识别标的，orderIndex 决定各自认领哪一个
    const groupId = `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const sessionMeta = JSON.stringify({ params: genParams, ...(attachMetas.length > 0 ? { attachments: attachMetas } : {}) })
    const [s1,s2] = await db.$transaction([db.researchSession.create({
      data: { ownerId:user.id, query, intent: 'comparison', groupId, orderIndex: 0, outputLang, status: 'queued', progress: 2, currentStepLabel: mode === 'deep' ? '深度研究排队中…' : '排队中…', meta: sessionMeta },
    }), db.researchSession.create({
      data: { ownerId:user.id, query, intent: 'comparison', groupId, orderIndex: 1, outputLang, status: 'queued', progress: 2, currentStepLabel: mode === 'deep' ? '深度研究排队中…' : '排队中…', meta: sessionMeta },
    })])
    launchResearch(s1.id)
    launchResearch(s2.id)
    return NextResponse.json({
      sessions: [s1, s2].map((s) => ({ id: s.id, stockCode: s.stockCode, stockName: s.stockName, status: s.status, intent: s.intent, groupId: s.groupId })),
      groupId,
    })
  } catch (e) {
    const denied=authErrorResponse(e);if(denied)return denied
    console.error('[api/research POST]', e)
    return NextResponse.json({ error: '发起研究失败，请稍后重试' }, { status: 500 })
  }
}

/** GET /api/research — 最近研究列表 */
export async function GET(req: NextRequest) {
  try {
    const user=await requireUser(req)
    const limit = Math.min(24, Math.max(1, Number(req.nextUrl.searchParams.get('limit') ?? 12)))
    const sessions = await listSessions(Number.isFinite(limit)?Math.trunc(limit):12,user.role==='ADMIN'?undefined:user.id)
    return NextResponse.json({ sessions })
  } catch (e) {
    const denied=authErrorResponse(e);if(denied)return denied
    console.error('[api/research GET]', e)
    return NextResponse.json({ error: '加载研究列表失败' }, { status: 500 })
  }
}
