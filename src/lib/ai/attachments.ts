// ============================================================
// Catlas · 服务端附件上下文（研究流水线 / 普通问答消费「+」附件）
// - 图片：ZAI 视觉通道（glm-4.5v）转写为文字描述，注入文本 prompt
//   （转写而非直接传图：主流 deepseek/mimo 文本通道全兼容，failover 链不受影响）
// - PDF：pdf-parse 抽取文本层（复用财报工作台依赖；扫描件如实标注不可解析）
// - 纯文本/CSV/JSON/Markdown：UTF-8 解码截断
// 全部输出为有界文本块（上限钳制），失败降级为「无法解析」占位，绝不阻塞主流程。
// ============================================================

import ZAI from 'z-ai-web-dev-sdk'
import { db } from '@/lib/db'
import { ATTACH_MIME_WHITELIST, MAX_ATTACHMENTS, MAX_FILE_BYTES } from '@/lib/attachments'

/** 注入 prompt 的单附件文本上限 */
const PER_FILE_CHARS = 12_000
/** 注入 prompt 的附件块总上限 */
const TOTAL_NOTE_CHARS = 26_000
/** 单图视觉转写超时 */
const VISION_TIMEOUT_MS = 45_000
/** PDF 最大解析页数（与财报工作台口径一致：只接受文本层 PDF） */
const MAX_PDF_PAGES = 40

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

/** 视觉转写：投资研究语境的客观描述 + 关键数据转写 */
async function describeImage(dataUrl: string): Promise<string | null> {
  try {
    const zai = await getZAI()
    const completion = (await Promise.race([
      zai.chat.completions.createVision({
        model: 'glm-4.5v',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: '你是投研助理。请客观转写这张图片的内容：若为行情/K线截图，转写代码、价格、涨跌幅与时间；若为财报/表格，转写关键科目与数字；若为其他图表，描述坐标轴、数据系列与可见结论。只描述图片中真实可见的内容，不要推测或编造数字。控制在 400 字以内。',
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('VISION_TIMEOUT')), VISION_TIMEOUT_MS)),
    ])) as { choices?: { message?: { content?: string } }[] }
    const text = completion.choices?.[0]?.message?.content?.trim()
    return text && text.length > 0 ? text.slice(0, 2000) : null
  } catch {
    return null
  }
}

/** PDF 文本层抽取（尽力而为：扫描件/超限 → null） */
async function extractPdfText(bytes: Uint8Array): Promise<string | null> {
  try {
    const { PDFParse } = await import('pdf-parse')
    const parser = new PDFParse({ data: new Uint8Array(bytes) })
    try {
      const info = await parser.getInfo()
      if (info.total < 1 || info.total > MAX_PDF_PAGES) return null
      const result = await parser.getText()
      const text = result.text.replace(/\u0000/g, '').trim()
      return text.length > 30 ? text : null // 近空白文本层视为扫描件
    } finally {
      await parser.destroy()
    }
  } catch {
    return null
  }
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}…（已截断）`
}

export interface AttachmentRef {
  id: string
}

export interface AttachmentContext {
  /** 有界的「用户附件资料」prompt 块（无附件/全部失败时为空串） */
  note: string
  /** 成功解析的附件数（图片转写 + 文本抽取） */
  parsed: number
  /** 附件总数 */
  total: number
}

/**
 * 附件 → 有界文本块。refs 数量钳制 MAX_ATTACHMENTS；
 * 附件必须属于 ownerId（越权一律忽略，服务端上传接口已保证归属）。
 */
export async function collectAttachmentContext(refs: readonly AttachmentRef[], ownerId: string): Promise<AttachmentContext> {
  const ids = [...new Set(refs.map((r) => r.id).filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(0, MAX_ATTACHMENTS)
  if (ids.length === 0) return { note: '', parsed: 0, total: 0 }
  const rows = await db.uploadedFile.findMany({
    where: { id: { in: ids }, ownerId },
    select: { id: true, name: true, mime: true, size: true, data: true },
  })
  if (rows.length === 0) return { note: '', parsed: 0, total: ids.length }

  // 图片并行转写；PDF/文本逐个解析（CPU 密集，串行防抖）
  const sections: string[] = []
  let parsed = 0

  const imageRows = rows.filter((r) => r.mime.startsWith('image/'))
  const imageDescs = new Map<string, string | null>()
  await Promise.all(
    imageRows.map(async (r) => {
      const dataUrl = `data:${r.mime};base64,${Buffer.from(r.data).toString('base64')}`
      imageDescs.set(r.id, await describeImage(dataUrl))
    }),
  )

  for (const row of rows) {
    const label = `${row.name}（${formatMimeLabel(row.mime)}）`
    if (row.mime.startsWith('image/')) {
      const desc = imageDescs.get(row.id)
      if (desc) {
        parsed += 1
        sections.push(`2. ${label}——视觉转写：\n${truncate(desc, PER_FILE_CHARS)}`)
      } else {
        sections.push(`2. ${label}——图片内容识别失败，无法读取其中数据。`)
      }
      continue
    }
    if (row.mime === 'application/pdf') {
      const text = await extractPdfText(new Uint8Array(row.data))
      if (text) {
        parsed += 1
        sections.push(`2. ${label}——PDF 文本摘录：\n${truncate(text, PER_FILE_CHARS)}`)
      } else {
        sections.push(`2. ${label}——无可提取文本层（可能为扫描件），仅确认用户附带了该文件。`)
      }
      continue
    }
    if (ATTACH_MIME_WHITELIST.has(row.mime)) {
      const text = Buffer.from(row.data).toString('utf8').replace(/\u0000/g, '').trim()
      if (text) {
        parsed += 1
        sections.push(`2. ${label}——文本内容：\n${truncate(text, PER_FILE_CHARS)}`)
      } else {
        sections.push(`2. ${label}——文件为空。`)
      }
    }
  }

  if (sections.length === 0) return { note: '', parsed: 0, total: rows.length }
  const header = '【用户附件资料——用户随问题附带的真实材料；引用其中数据时必须注明文件名，严禁将其与行情数据混淆】'
  const note = truncate(`${header}\n${sections.join('\n')}`, TOTAL_NOTE_CHARS)
  return { note, parsed, total: rows.length }
}

function formatMimeLabel(mime: string): string {
  if (mime.startsWith('image/')) return '图片'
  if (mime === 'application/pdf') return 'PDF'
  if (mime === 'text/csv') return 'CSV'
  if (mime === 'application/json') return 'JSON'
  if (mime === 'text/markdown') return 'Markdown'
  return '文本'
}

/** 上传接口共享的大小上限（bytes） */
export const ATTACH_SERVER_MAX_BYTES = MAX_FILE_BYTES
