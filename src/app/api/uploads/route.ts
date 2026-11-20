import { requireUser, authErrorResponse } from '@/lib/auth/server'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ATTACH_MIME_WHITELIST, MAX_ATTACHMENTS, MAX_FILE_BYTES, effectiveMime, type AttachmentMeta } from '@/lib/attachments'

export const dynamic = 'force-dynamic'

/**
 * POST /api/uploads — Composer「+」附件上传（multipart/form-data，字段名 files）
 * 白名单：图片（png/jpeg/webp/gif）/ PDF / 纯文本类；单文件 ≤ 8MB，单次 ≤ 6 个。
 * 落库 UploadedFile（Bytes），返回元数据（url 为 GET /api/uploads/[id]，登录态可访问）。
 */
export async function POST(req: NextRequest) {
  try {
    const user = await requireUser(req, { write: true })
    const form = await req.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: '上传格式错误' }, { status: 400 })
    const files = form.getAll('files').filter((v): v is File => v instanceof File)
    if (files.length === 0) return NextResponse.json({ error: '未选择文件' }, { status: 400 })
    if (files.length > MAX_ATTACHMENTS) {
      return NextResponse.json({ error: `单次最多上传 ${MAX_ATTACHMENTS} 个文件` }, { status: 400 })
    }

    const rows: { name: string; mime: string; size: number; data: Uint8Array<ArrayBuffer> }[] = []
    for (const file of files) {
      if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: `「${file.name.slice(0, 60) || '未命名文件'}」大小超出 8MB 上限` }, { status: 400 })
      }
      const mime = effectiveMime({ name: file.name, type: file.type })
      if (!mime || !ATTACH_MIME_WHITELIST.has(mime)) {
        return NextResponse.json({ error: `「${file.name.slice(0, 60) || '未命名文件'}」格式暂不支持（支持图片 / PDF / 文本 / CSV / JSON）` }, { status: 415 })
      }
      const data = new Uint8Array(await file.arrayBuffer())
      if (data.byteLength !== file.size) {
        return NextResponse.json({ error: '文件读取不完整，请重试' }, { status: 400 })
      }
      rows.push({ name: file.name.slice(0, 160), mime, size: file.size, data })
    }

    const created = await db.$transaction(rows.map((r) => db.uploadedFile.create({ data: { ...r, ownerId: user.id } })))
    const attachments: AttachmentMeta[] = created.map((row) => ({
      id: row.id,
      name: row.name,
      mime: row.mime,
      size: row.size,
      url: `/api/uploads/${row.id}`,
    }))
    return NextResponse.json({ attachments })
  } catch (e) {
    const denied = authErrorResponse(e)
    if (denied) return denied
    console.error('[api/uploads POST]', e)
    return NextResponse.json({ error: '上传失败，请稍后重试' }, { status: 500 })
  }
}
