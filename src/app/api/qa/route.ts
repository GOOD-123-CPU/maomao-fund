import { requireUser, authErrorResponse } from '@/lib/auth/server'
import { NextRequest, NextResponse } from 'next/server'
import { chatText } from '@/lib/ai/llm'
import { runWithGenParams } from '@/lib/ai/params'
import { getModelSpec, isStrength, DEFAULT_MODEL_ID, type Strength } from '@/lib/ai/model-catalog'
import { resolveQuery } from '@/lib/research/resolve-query'
import { collectAttachmentContext } from '@/lib/ai/attachments'
import { searchNews, toNewsItems } from '@/lib/ai/search'
import { MAX_ATTACHMENTS } from '@/lib/attachments'

export const dynamic = 'force-dynamic'
export const maxDuration = 180

/**
 * POST /api/qa — 普通问答模式：单次 LLM 直接作答（不启动投委会流水线）。
 * 与标准/深度研究的显著区别：
 *   - 无会话、无流水线、无辩论，响应为秒级对话
 *   - 支持多轮上下文（history），用户可在同一视图连续追问
 *   - 模型/思考/强度参数经 runWithGenParams 全链路生效
 *   - webNews=true 时先联网检索最新资讯（web_search 原样透传）注入上下文，来源可溯源；
 *     检索失败/无结果降级为纯模型回答，不阻塞问答主路径
 * 本地金融词典（resolveQuery）命中概念/黑话时作为权威参考注入，抑制幻觉。
 */
interface QAHistoryItem {
  role: 'user' | 'assistant'
  content: string
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser(req, { write: true })
    const body = (await req.json().catch(() => null)) as {
      question?: string
      history?: QAHistoryItem[]
      modelId?: string
      thinking?: boolean
      strength?: string
      webNews?: boolean
      outputLang?: string
      attachments?: { id?: string }[]
    } | null

    const question = typeof body?.question === 'string' ? body.question.trim() : ''
    if (!question) return NextResponse.json({ error: '请输入问题' }, { status: 400 })
    if (question.length > 500) return NextResponse.json({ error: '问题过长，请精简后重试' }, { status: 400 })

    // 多轮上下文：仅保留最近 6 轮，单条 ≤ 2000 字
    const history: QAHistoryItem[] = Array.isArray(body?.history)
      ? (body!.history as QAHistoryItem[])
          .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
          .slice(-6)
          .map((h) => ({ role: h.role, content: h.content.slice(0, 2000) }))
      : []

    // 用户生成参数（服务端权威校验）
    const modelId = typeof body?.modelId === 'string' && body.modelId ? getModelSpec(body.modelId).id : DEFAULT_MODEL_ID
    const thinking = body?.thinking === true
    const strength: Strength = isStrength(body?.strength) ? body.strength : 'high'
    const spec = getModelSpec(modelId)

    // 用户附件（Composer「+」上传）：图片视觉转写 / PDF・文本抽取，有界注入（失败降级，不阻塞问答）
    const attachRefs = Array.isArray(body?.attachments)
      ? (body!.attachments as { id?: string }[])
          .filter((a): a is { id: string } => !!a && typeof a.id === 'string' && a.id.length > 0 && a.id.length <= 64)
          .slice(0, MAX_ATTACHMENTS)
      : []
    let attachNote = ''
    if (attachRefs.length > 0) {
      try {
        attachNote = (await collectAttachmentContext(attachRefs, user.id)).note
      } catch {
        // 附件解析失败不影响问答主路径
      }
    }

    // 本地词典增强（零 LLM）：概念/黑话命中时注入权威释义，降低编造风险
    let glossaryNote = ''
    try {
      const resolution = await resolveQuery(question)
      if (resolution.kind === 'explanation' && resolution.answer) {
        glossaryNote = `【本地金融词典权威释义（供参考，可在此基础展开）】\n${resolution.answer}`
      } else if (resolution.terms?.length) {
        glossaryNote = `【用户问题中识别到的黑话/概念】${resolution.terms.join('、')}（可结合词典口径解释）`
      }
    } catch {
      // 词典失败不影响问答主路径
    }

    // 实时资讯（用户可选）：webNews=true 时先联网检索最新资讯（原样透传，零虚构），
    // 注入上下文供引用；失败/无结果降级为纯模型回答，不阻塞问答主路径
    const webNews = body?.webNews === true
    let newsNote = ''
    let newsCount = 0
    if (webNews) {
      try {
        const items = toNewsItems(await searchNews(question, 6, 30), 6)
        newsCount = items.length
        if (items.length > 0) {
          newsNote = `【实时资讯检索结果（web_search 原样透传，仅作参考线索）】\n${items
            .map((n, i) => {
              const host = n.url ? new URL(n.url).hostname : '未知来源'
              return `${i + 1}. ${n.title}${n.date ? `（${n.date}）` : ''} — 来源：${n.source || host}${n.summary ? `；摘要：${n.summary}` : ''}`
            })
            .join('\n')}`
        }
      } catch {
        // 资讯检索失败不影响问答主路径
      }
    }

    // 强度 → 回答风格指令
    const styleGuide =
      strength === 'low'
        ? '回答务必简明扼要：3 句话以内直接给出核心结论。'
        : strength === 'medium'
          ? '回答保持简洁：一个短段落（约 100 字）讲清核心，必要时给 1-2 个要点。'
          : strength === 'high'
            ? '回答结构清晰：先给结论，再用 3-5 个要点展开，总长约 300 字。'
            : strength === 'ultra'
              ? '回答全面深入：结论 + 分维度要点（基本面/估值/风险等）+ 简短小结，总长约 600 字。'
              : '回答追求极致深度：多维度拆解（行业/基本面/估值/宏观/情绪/风险），引用具体数据口径并说明不确定性，总长 900 字以上。'

    const outputLangNote =
      typeof body?.outputLang === 'string' && body.outputLang && body.outputLang !== 'zh-Hans'
        ? `\n【输出语言】用户偏好语言代码：${body.outputLang}。请尽量用该语言回答；金融术语可保留中文原文并括注。`
        : ''

    const system = [
      '你是「Catlas」投研工作台的 AI 投研助手，面向个人投资者做专业、克制、可解释的金融问答。',
      '规则：',
      '1. 只做研究与知识解释，不代客操作、不给出确定性买卖指令；涉及投资建议时必须说明风险与不确定性。',
      '2. 数据与事实必须诚实：不确定就说明不确定，绝不编造具体数字、公告、日期与来源。',
      '3. 涉及具体公司/指数时优先基于用户提供的上下文作答；不臆造行情与财报数据。',
      '4. 中文提问用中文回答，术语首次出现可附英文。',
      '5. 已提供【实时资讯检索结果】时：时效性信息（近期行情/公告/事件）必须以该检索结果为唯一依据，引用时注明来源与日期；检索结果与问题无关时明确说明「未检索到相关实时资讯」，绝不臆造时效信息。',
      styleGuide,
      outputLangNote,
      glossaryNote,
      newsNote,
    ]
      .filter(Boolean)
      .join('\n')

    const transcript =
      (attachNote ? `${attachNote}\n\n` : '') +
      (history.length
        ? `【对话历史（由旧到新）】\n${history.map((h) => `${h.role === 'user' ? '用户' : '助手'}：${h.content}`).join('\n')}\n\n【本次问题】\n${question}`
        : question)

    const timeoutMs = strength === 'low' || strength === 'medium' ? 60_000 : strength === 'max' ? 150_000 : 90_000

    const answer = await runWithGenParams(
      { mode: 'qa', modelId, thinking, strength },
      () => chatText(system, transcript, timeoutMs, 'deepseek'),
    )

    return NextResponse.json({
      answer,
      model: { id: spec.id, label: spec.label },
      thinking,
      strength,
      webNews,
      newsCount,
    })
  } catch (e) {
    const denied = authErrorResponse(e)
    if (denied) return denied
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[api/qa POST]', msg)
    if (msg === 'LLM_TIMEOUT') {
      return NextResponse.json({ error: '回答超时，请稍后重试或调低模型强度' }, { status: 504 })
    }
    return NextResponse.json({ error: '问答服务暂时不可用，请稍后重试' }, { status: 500 })
  }
}
