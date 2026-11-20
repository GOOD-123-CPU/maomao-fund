import { requireUser, authErrorResponse, ownerFilter } from '@/lib/auth/server'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

/**
 * GET /api/uploads/[id] — 取回附件字节（图片内联预览 / 会话追溯）。
 * 仅附件所有者可读（管理员同权）；命中即以原 mime 内联返回。
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req)
    const { id } = await params
    const row = await db.uploadedFile.findFirst({ where: { id, ...ownerFilter(user) } })
    if (!row) return NextResponse.json({ error: '附件不存在' }, { status: 404 })
    const body = new Uint8Array(row.data)
    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': row.mime,
        'Content-Length': String(body.byteLength),
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`,
        // cuid 不可变：附件内容永不修改，可长缓存
        'Cache-Control': 'private, max-age=86400, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (e) {
    const denied = authErrorResponse(e)
    if (denied) return denied
    console.error('[api/uploads GET]', e)
    return NextResponse.json({ error: '附件读取失败' }, { status: 500 })
  }
}

/** DELETE /api/uploads/[id] — 删除附件（仅所有者；发送前移除不落库，此接口用于已上传文件的清理） */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req, { write: true })
    const { id } = await params
    const row = await db.uploadedFile.findFirst({ where: { id, ...ownerFilter(user) }, select: { id: true } })
    if (!row) return NextResponse.json({ error: '附件不存在' }, { status: 404 })
    await db.uploadedFile.delete({ where: { id: row.id } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    const denied = authErrorResponse(e)
    if (denied) return denied
    console.error('[api/uploads DELETE]', e)
    return NextResponse.json({ error: '附件删除失败' }, { status: 500 })
  }
}
