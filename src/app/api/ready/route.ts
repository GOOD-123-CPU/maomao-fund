import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
export const dynamic = 'force-dynamic'
export async function GET() {
  try {
    await db.user.count()
    const stocks = await db.stockUniverse.count()
    if (!stocks) return NextResponse.json({ok: false, reason: 'INITIALIZATION_REQUIRED'}, {status: 503})
    return NextResponse.json({ok: true, database: 'ready', stocks, modelConfigured: Boolean(process.env.DEEPSEEK_API_KEY?.trim() || process.env.MIMO_API_KEY?.trim())})
  } catch {
    return NextResponse.json({ok: false, reason: 'DATABASE_UNAVAILABLE'}, {status: 503})
  }
}
