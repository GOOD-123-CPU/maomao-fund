import { NextResponse } from 'next/server'

// 健康检查端点：零依赖（不触数据库 / 不触文件系统 / 不触外部服务）。
// 供部署平台健康检查或运维探活使用；任何情况下都返回 200，
// 使「服务进程存活」与「数据层健康」两个信号解耦。
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'maomao-fund',
    ts: new Date().toISOString(),
  })
}
