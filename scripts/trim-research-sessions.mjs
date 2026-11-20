// ============================================================
// trim-research-sessions.mjs · 研究议题一次性精简（按用户要求）
// - 研究档案（已发布知识沉淀）保留 5 项，投委会研究保留 6 项
//   口径：最近完成且有正式报告的研究（completed && decision.reportMd 非空）
//   → 按创建时间倒序取前 6 项；档案页只显示 completed+hasReport（自然为前 5）
// - 其余研究议题全部删除（级联清理 AgentAnalysis / DebateMessage / FinalDecision）
// - 对比组（groupId）剩余成员 <2 时同步清理孤儿 ComparisonResult
// - 运行前自动备份数据库文件
// 用法：node scripts/trim-research-sessions.mjs
// ============================================================

import { PrismaClient } from '@prisma/client'
import { copyFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DB_PATH = join(ROOT, 'db/custom.db')

const ARCHIVE_KEEP = 5
const COMMITTEE_KEEP = 6

async function main() {
  // 1) 备份
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const backupPath = `${DB_PATH}.bak-trim-${stamp}`
  copyFileSync(DB_PATH, backupPath)
  console.log(`[trim] 数据库已备份 → ${backupPath}`)

  const db = new PrismaClient()
  try {
    const all = await db.researchSession.findMany({
      where: { NOT: { OR: [{ id: { startsWith: 'pdf_' } }, { id: { startsWith: 'fr_' } }] } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        query: true,
        stockName: true,
        status: true,
        createdAt: true,
        groupId: true,
        decision: { select: { reportMd: true } },
      },
    })
    console.log(`[trim] 当前研究会话总数：${all.length}`)

    const withReport = all.filter((s) => s.status === 'completed' && s.decision?.reportMd?.trim())
    const noReport = all.filter((s) => s.status === 'completed' && !(s.decision?.reportMd?.trim()))
    // 研究档案（知识沉淀）= 前 5 项有正式报告的完成研究；投委会第 6 项 = 最新的无报告完成研究
    // （档案页只显示 completed && hasReport → 恰好 5 条；投委会页显示全部 → 恰好 6 条）
    const keepIds = [
      ...withReport.slice(0, ARCHIVE_KEEP).map((s) => s.id),
      ...noReport.slice(0, COMMITTEE_KEEP - ARCHIVE_KEEP).map((s) => s.id),
    ]
    const deleteIds = all.map((s) => s.id).filter((id) => !keepIds.includes(id))

    console.log(`[trim] 保留 ${keepIds.length} 项（研究档案取其中 ${Math.min(ARCHIVE_KEEP, keepIds.length)} 条有报告项）：`)
    for (const id of keepIds) {
      const s = all.find((x) => x.id === id)
      if (s) console.log(`  keep  ${s.id}  ${s.stockName ?? '-'}  ${s.createdAt.toISOString().slice(0, 16)}  ${s.decision?.reportMd ? '有报告' : '无报告'}  ${(s.query || '').slice(0, 30)}`)
    }
    console.log(`[trim] 删除 ${deleteIds.length} 项`)

    if (deleteIds.length) {
      await db.researchSession.deleteMany({ where: { id: { in: deleteIds } } })
    }

    // 2) 孤儿裁决清理：组内剩余成员 <2 的 ComparisonResult
    const groups = await db.researchSession.groupBy({ by: ['groupId'], where: { groupId: { not: null } } })
    let groupCleaned = 0
    for (const g of groups) {
      const count = await db.researchSession.count({ where: { groupId: g.groupId } })
      if (count < 2) {
        await db.comparisonResult.deleteMany({ where: { groupId: g.groupId } })
        groupCleaned++
      }
    }

    const remaining = await db.researchSession.count()
    console.log(`[trim] 完成：剩余会话 ${remaining} 项；清理孤儿裁决组 ${groupCleaned} 个`)
  } finally {
    await db.$disconnect()
  }
}

main().catch((e) => {
  console.error('[trim] 失败：', e)
  process.exit(1)
})
