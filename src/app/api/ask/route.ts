import { NextRequest, NextResponse } from 'next/server'
import { chatText, withModelPrefs, type ModelPrefs } from '@/lib/ai/llm'
import { sanitizePrefs, resolveModel, INTENSITY_MAX_TOKENS } from '@/lib/models/catalog'
import { slangBlockForPrompt } from '@/lib/data/slang-dictionary'
import { indexKnowledgeBlock } from '@/lib/data/index-encyclopedia'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// POST /api/ask — 普通问答模式：单次 LLM 直答（不启动投委会流水线、不建研究档案）
// 与研究的显著区别：秒级~十几秒响应、无 8 阶段流程、无评级/报告归档；
// 用户自选模型/思考/强度同样生效（强度控制回答深度与输出预算）。

interface AskMessage {
  role: 'user' | 'assistant'
  content: string
}

const INTENSITY_DIRECTIVE: Record<string, string> = {
  low: '回答风格：简短直接，先给结论再给 1-2 句关键理由，总长不超过 150 字。',
  mid: '回答风格：要点式作答，先给结论，再用 3-5 个要点展开，总长 150-400 字。',
  high: '回答风格：逐点展开分析，覆盖主要逻辑与常见误解，总长 400-800 字。',
  ultra: '回答风格：深入论证——完整推理链 + 至少一个反面视角 + 边界条件说明，总长 800-1400 字。',
  max: '回答风格：穷尽式分析——多角度论证、定量定性结合（在已有知识范围内）、争议点对照、使用者的常见误区清单，总长 1400-2200 字。',
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      messages?: AskMessage[]
      modelId?: string
      thinking?: boolean
      intensity?: string
    } | null
    const raw = Array.isArray(body?.messages) ? body!.messages! : []
    // 只保留最近 12 轮，单条内容限长（防滥用；问答无登录态）
    const history: AskMessage[] = raw
      .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string')
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 4000) }))
      .filter((m) => m.content.length > 0)
    const last = [...history].reverse().find((m) => m.role === 'user')
    if (!last) {
      return NextResponse.json({ error: '请输入问题' }, { status: 400 })
    }

    const prefs = sanitizePrefs(body)
    const model = resolveModel(prefs.modelId)
    const llmPrefs: ModelPrefs = {
      channel: model.channel,
      apiModel: model.apiModel ?? '',
      thinking: prefs.thinking && model.thinkingSupported,
      intensity: prefs.intensity,
      ...(model.maxEffort ? { maxEffort: model.maxEffort } : {}),
      ...(model.omitThinkingWhenOff ? { omitThinkingWhenOff: true } : {}),
    }

    // 本地知识注入（零成本确定性上下文）：黑话词典 + 指数知识，保证行话理解一致
    const slang = slangBlockForPrompt(last.content)
    const indexNote = indexKnowledgeBlock(last.content)
    const contextBlocks = [slang, indexNote].filter(Boolean).join('\n')

    const system = `你是「Catlas」基金投研平台的资深投资研究助手，当前处于【普通问答】模式：直接、诚实地回答用户的金融/投资相关问题。
要求：
- 用 Markdown 输出（可用小标题、要点、表格）；语言随用户提问语言。
- 涉及具体投资建议时保持中立客观：给出正反两面与适用条件，不鼓吹、不劝买劝卖；结尾附一句简短的风险提示。
- 诚实边界：你无法获取实时行情与最新新闻；若问题强依赖实时数据，明确说明「此答案基于训练知识，非实时数据」，并建议用户切换到「标准研究/深度研究」模式获取实时数据驱动的投委会流水线研究。
- 不要虚构具体数字（价格/财务数据/日期）；记不清就说不确定。
${INTENSITY_DIRECTIVE[prefs.intensity] ?? INTENSITY_DIRECTIVE.mid}${prefs.thinking ? '\n- 当前已启用思考模式：请先在内部充分推理再输出最终答案。' : ''}`
    const user = `${contextBlocks ? `${contextBlocks}\n\n` : ''}【对话历史】
${history.map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content}`).join('\n')}`

    // 强度五档 → 超时梯度（低档快速失败，极致档放宽到 180s；thinking 再放宽）
    const baseTimeout = { low: 60_000, mid: 90_000, high: 120_000, ultra: 150_000, max: 180_000 }[prefs.intensity] ?? 90_000
    const answer = await withModelPrefs(llmPrefs, () =>
      chatText(system, user, baseTimeout, model.channel === 'zai' ? 'zai' : model.channel === 'mimo' ? 'mimo' : 'deepseek'),
    )
    return NextResponse.json({
      answer,
      model: {
        id: model.id,
        label: model.label,
        channel: model.channel,
        thinking: llmPrefs.thinking,
        intensity: prefs.intensity,
        maxTokens: INTENSITY_MAX_TOKENS[prefs.intensity],
      },
    })
  } catch (e) {
    console.error('[api/ask POST]', e)
    const msg = e instanceof Error ? e.message : ''
    const friendly = msg === 'LLM_TIMEOUT'
      ? '回答超时，请稍后重试或降低强度'
      : '问答服务暂时不可用，请稍后重试'
    return NextResponse.json({ error: friendly }, { status: 502 })
  }
}
