// ============================================================
// Catlas · 语音输入转写（ASR）
// - 前端 MediaRecorder 录音 → 统一转码 16kHz 单声道 WAV（base64）→ 本路由
// - z-ai-web-dev-sdk audio.asr 通道转写（仅服务端使用，单例缓存 + 超时保护）
// - 登录态必需（与 /api/qa 口径一致）；不落库，仅透传转写文本
// ============================================================

import { NextRequest, NextResponse } from 'next/server'
import { requireUser, authErrorResponse } from '@/lib/auth/server'
import ZAI from 'z-ai-web-dev-sdk'

export const dynamic = 'force-dynamic'

/** base64 上限：16kHz·16bit·单声道·90s ≈ 2.9MB → base64 ≈ 3.9MB（前端钳制 60s，此处防御异常超大请求） */
const MAX_AUDIO_B64_CHARS = 5_200_000
/** 转写超时 */
const ASR_TIMEOUT_MS = 45_000

type ZAIInstance = Awaited<ReturnType<typeof ZAI.create>>
let zaiCached: ZAIInstance | null = null
async function getZAI(): Promise<ZAIInstance> {
  if (process.env.ENABLE_ZAI !== 'true') throw new Error('ZAI_NOT_CONFIGURED')
  if (!zaiCached) {
    zaiCached = (await Promise.race([
      ZAI.create(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('ZAI_CREATE_TIMEOUT')), 15_000)),
    ])) as ZAIInstance
  }
  return zaiCached
}

/**
 * POST /api/asr — 语音输入转写
 * body: { audioBase64: string }（16kHz 单声道 WAV base64）
 * → 200 { text: string }（trim 后可能为空串：前端按「未识别到内容」处理）
 */
export async function POST(req: NextRequest) {
  try {
    await requireUser(req)
    const body = (await req.json().catch(() => null)) as { audioBase64?: string } | null
    const audioBase64 = body?.audioBase64
    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length === 0) {
      return NextResponse.json({ error: '缺少音频数据' }, { status: 400 })
    }
    if (audioBase64.length > MAX_AUDIO_B64_CHARS) {
      return NextResponse.json({ error: '录音过长，请分段输入' }, { status: 413 })
    }

    const zai = await getZAI()
    const result = (await Promise.race([
      zai.audio.asr.create({ file_base64: audioBase64 }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('ASR_TIMEOUT')), ASR_TIMEOUT_MS)),
    ])) as { text?: string }

    return NextResponse.json({ text: (result?.text ?? '').trim() })
  } catch (e) {
    const denied = authErrorResponse(e)
    if (denied) return denied
    console.error('[api/asr POST]', e)
    return NextResponse.json({ error: '语音识别失败，请重试' }, { status: 500 })
  }
}
