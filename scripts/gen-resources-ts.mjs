// ============================================================
// gen-resources-ts.mjs · 从 resources/*.json 现状重新生成 resources.ts
// 独立于 gen-i18n.mjs 主流程（该脚本被 timeout 杀死时不会走到收尾），
// 任何时刻运行都把「已完成」的语言接线进运行时；未完成语言回退 zh-Hans（§8.6）。
// 运行：bun scripts/gen-resources-ts.mjs
// ============================================================

import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'src/lib/i18n/resources')
const RES_TS_PATH = join(ROOT, 'src/lib/i18n/resources.ts')

// 目录内声明的语言（catalog 为唯一事实源，保持与 gen-i18n 一致的解析方式）
function parseCatalog() {
  const src = readFileSync(join(ROOT, 'src/lib/i18n/catalog.ts'), 'utf8')
  const entries = []
  const re = /\{\s*code:\s*'([^']+)',\s*tag:\s*'([^']+)',\s*native:\s*'([^']+)',\s*name:\s*'([^']+)',\s*dir:\s*'(ltr|rtl)'/g
  let m
  while ((m = re.exec(src))) entries.push({ code: m[1], tag: m[2], native: m[3], name: m[4], dir: m[5] })
  if (entries.length === 0) throw new Error('目录解析异常：0 项')
  return entries
}

const LANGS = parseCatalog()
const codes = []
// 仅接线「键数完整」的资源；不完整不接线，避免半截资源误导审计。
// FULL_KEYS = strings.ts 全键集（核心 + 五领域）当前总数，新增键后需同步更新。
const FULL_KEYS = 1528
for (const lang of LANGS) {
  if (lang.code === 'zh-Hans') continue // 基准语言，不在覆盖资源内
  const p = join(OUT_DIR, `${lang.code}.json`)
  try {
    const obj = JSON.parse(readFileSync(p, 'utf8'))
    if (obj && typeof obj === 'object' && Object.keys(obj).length >= FULL_KEYS) codes.push(lang.code)
  } catch {
    /* 不存在/损坏 → 不接线（运行时回退 zh-Hans 完整句） */
  }
}
codes.sort()

const idOf = (code) => 'r' + code.replace(/[^a-zA-Z0-9]/g, '_')
const lines = [
  '// ============================================================',
  '// 本文件由 scripts/gen-resources-ts.mjs 生成 — 请勿手工编辑',
  '// 多语言界面资源（zh-Hans 为 strings.ts 基准，此处为其余语言覆盖）',
  '// 完整覆盖语言：' + codes.length + '/' + (LANGS.length - 1) + '；未列出的语言运行时回退 zh-Hans 完整句',
  '// ============================================================',
  '',
  "import { ZH_HANS, type CoreStrings } from './zh'",
  '',
  ...codes.map((c) => `import ${idOf(c)} from './resources/${c}.json'`),
  '',
  '/** 各语言覆盖资源（缺失键运行时回退 zh-Hans 完整句，§8.6） */',
  'const RESOURCES: Record<string, Partial<CoreStrings>> = {',
  ...codes.map((c) => `  '${c}': ${idOf(c)} as Partial<CoreStrings>,`),
  '}',
  '',
  '/** 合并基准：每种语言拿到完整键集（完整句回退，不显示键名） */',
  'export const RESOLVED: Record<string, CoreStrings> = {',
  "  'zh-Hans': ZH_HANS,",
  ...codes.map((c) => `  '${c}': { ...ZH_HANS, ...RESOURCES['${c}'] },`),
  '}',
  '',
]
writeFileSync(RES_TS_PATH, lines.join('\n'), 'utf8')
console.log(`resources.ts 已生成：${codes.length}/${LANGS.length - 1} 语言完整接线（${codes.join(', ') || '无'}）`)
