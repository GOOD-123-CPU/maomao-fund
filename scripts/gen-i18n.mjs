// ============================================================
// gen-i18n.mjs · 语言界面文案批量生成（目录内全部语言）
// - 输入：src/lib/i18n/zh.ts（核心键）+ domains/*.ts（领域键）合并为单一 ZH 基准
// - 输出：src/lib/i18n/resources/<code>.json + 自动生成的 resources.ts
// - 分块策略：基准已增长至 1500+ 键，单次完整输出存在截断风险；
//   按 CHUNK_SIZE 分块请求，逐块校验、逐块落盘（<code>.part.json 断点续跑）
// - 复用策略：现有 JSON 中已通过单项校验的译文直接复用，不重复消耗请求
// - 校验：全部键覆盖、非空、占位符 {x} 保留、无键名泄漏、长度上限；失败重试 ×4
// - 运行：bun scripts/gen-i18n.mjs（后端环境，SDK 仅在后端使用）；可带语言代码单跑
// ============================================================

import ZAI from 'z-ai-web-dev-sdk'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const STRINGS_PATH = join(ROOT, 'src/lib/i18n/zh.ts')
const DOMAINS_DIR = join(ROOT, 'src/lib/i18n/domains')
const CATALOG_PATH = join(ROOT, 'src/lib/i18n/catalog.ts')
const OUT_DIR = join(ROOT, 'src/lib/i18n/resources')
const RES_TS_PATH = join(ROOT, 'src/lib/i18n/resources.ts')
const CHUNK_SIZE = 400

// ---------- 解析基准（ZH_HANS）与语言目录 ----------

/**
 * 解析基准：zh.ts（核心键）+ domains/*.ts（领域键）合并为单一 ZH 基准。
 * 键格式统一为单引号 'x.y': '中文',（正则解析依赖；注释中不得出现形似键值对的样例）
 */
function parseZhBase() {
  const files = [STRINGS_PATH, ...readdirSync(DOMAINS_DIR).filter((f) => f.endsWith('.ts')).map((f) => join(DOMAINS_DIR, f))]
  const map = {}
  const re = /'([a-z][a-zA-Z0-9._]+)':\s*'([^']*)',/g
  for (const p of files) {
    const src = readFileSync(p, 'utf8')
    let m
    while ((m = re.exec(src))) {
      if (map[m[1]] !== undefined) throw new Error(`重复键 ${m[1]}（${p}）`)
      map[m[1]] = m[2]
    }
  }
  if (Object.keys(map).length < 100) throw new Error(`基准解析异常：仅 ${Object.keys(map).length} 键`)
  return map
}

function parseCatalog() {
  const src = readFileSync(CATALOG_PATH, 'utf8')
  const entries = []
  const re = /\{\s*code:\s*'([^']+)',\s*tag:\s*'([^']+)',\s*native:\s*'([^']+)',\s*name:\s*'([^']+)',\s*dir:\s*'(ltr|rtl)'/g
  let m
  while ((m = re.exec(src))) entries.push({ code: m[1], tag: m[2], native: m[3], name: m[4], dir: m[5] })
  if (entries.length === 0) throw new Error('目录解析异常：0 项')
  return entries
}

const ZH = parseZhBase()
const KEYS = Object.keys(ZH)
const LANGS = parseCatalog().filter((l) => l.code !== 'zh-Hans')

// ---------- 校验 ----------

/** 占位符是否完整保留 */
function placeholdersOk(key, value) {
  for (const ph of ZH[key].match(/\{[a-z]+\}/g) ?? []) {
    if (!value.includes(ph)) return false
  }
  return true
}

/** 单项校验（复用现有译文时使用） */
function entryOk(key, value, lang) {
  if (typeof value !== 'string' || !value.trim()) return false
  if (value.length > 320) return false
  if (value.trim() === key) return false
  if (!placeholdersOk(key, value)) return false
  if (/[\u4e00-\u9fff]/.test(value) && !['zh-Hant-HK', 'zh-Hant-TW', 'ja'].includes(lang.code)) {
    const stripped = value.replace(/Catlas/g, '')
    if (/[\u4e00-\u9fff]/.test(stripped)) return false
  }
  return true
}

function validate(obj, lang) {
  const problems = []
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['response is not an object']
  const keys = new Set(Object.keys(obj))
  for (const k of KEYS) {
    const v = obj[k]
    if (typeof v !== 'string' || !v.trim()) {
      problems.push(`missing/empty: ${k}`)
      continue
    }
    if (v.length > 320) problems.push(`too long (${k})`)
    if (keys.has(k) && v.trim() === k) problems.push(`value equals key: ${k}`)
    if (!placeholdersOk(k, v)) problems.push(`placeholder lost in ${k}`)
    if (/[\u4e00-\u9fff]/.test(v) && !['zh-Hant-HK', 'zh-Hant-TW', 'ja'].includes(lang.code)) {
      // 非中日语言残留汉字（品牌词Catlas除外）
      const stripped = v.replace(/Catlas/g, '')
      if (/[\u4e00-\u9fff]/.test(stripped)) problems.push(`CJK residue in ${k}: ${v}`)
    }
  }
  return problems
}

// ---------- LLM 调用 ----------

const SYSTEM = `You are a senior UI localization specialist for "maomao-fund" (猫猫fund / Catlas), a professional investment-research terminal.
Translate Simplified-Chinese UI strings into the requested target language.
Rules:
1. Output STRICT JSON only — a single object mapping each key to its translated string. No markdown fences, no comments, no extra keys.
2. Preserve {placeholder} tokens exactly as-is (e.g. {executed}, {skipped}, {query}).
3. Keep the brand "Catlas" and stock-exchange names as proper nouns; for non-CJK targets keep "Catlas" unchanged. Financial-research tone: concise, neutral, professional.
4. UI labels must be short; note sentences may be longer but stay natural and complete (never concatenate fragments at runtime style).
5. Status/review terms describe pipeline execution vs evidence verification as distinct concepts (task execution vs evidence review).
6. Do NOT include the key name or code identifiers inside values. No trailing spaces.
7. For Traditional Chinese targets (zh-Hant-HK / zh-Hant-TW): use genuine local terminology and phrasing (Hong Kong / Taiwan financial conventions), NOT a mere character-level conversion from Simplified Chinese.
8. Never treat model scores or confidence as investment probability; keep neutral wording for review/pending states.
9. NEVER leave untranslated Chinese fragments inside values (except the brand Catlas; CJK allowed only for zh-Hant-HK / zh-Hant-TW / ja). Translate EVERY Chinese fragment into the target language.`

function chunkPrompt(lang, chunk) {
  const regionNote = lang.dir === 'rtl' ? ' The UI direction is RTL; translate naturally for right-to-left reading.' : ''
  return `Target language: ${lang.name} (BCP47: ${lang.tag}, native: ${lang.native}).${regionNote}
Translate every value of the following JSON object into ${lang.native}. Return the same keys with translated values.

Domain glossary (translate the meaning; never keep the Chinese term):
涨跌配色=up/down color scheme · 红涨绿跌=red for gains, green for losses (CN convention) · 绿涨红跌=green for gains, red for losses (international convention) · 多空=bullish/bearish direction · 报告期=reporting period · 口径=data caliber/definition · 合并范围=consolidation scope · 复算=recalculation check · 派生值=derived value · 待复核=pending review · 快照=snapshot · 登记资料核对=registered-data verification · 财报工作台=filings workbench · 冻结快照=frozen snapshot · 当前日线=current daily bars · 误差带=error band · 基线=baseline · 行业暴露=industry exposure

${JSON.stringify(chunk, null, 0)}`
}

function badReason(k, v, lang) {
  if (typeof v !== 'string' || !v.trim()) return 'missing/empty'
  if (v.length > 320) return 'too long'
  if (v.trim() === k) return 'value equals key'
  if (!placeholdersOk(k, v)) return 'placeholder lost'
  if (/[\u4e00-\u9fff]/.test(v) && !['zh-Hant-HK', 'zh-Hant-TW', 'ja'].includes(lang.code)) {
    const stripped = v.replace(/Catlas/g, '')
    if (/[\u4e00-\u9fff]/.test(stripped)) return `CJK residue: ${v.slice(0, 40)}`
  }
  return 'unknown'
}

/** 单次翻译请求（全新对话，不累积历史避免退化；仅解析/429 做内部重试） */
async function translateOnce(zai, lang, chunk, maxTokens = 32768) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const completion = await zai.chat.completions.create({
        messages: [
          { role: 'assistant', content: SYSTEM },
          { role: 'user', content: chunkPrompt(lang, chunk) },
        ],
        thinking: { type: 'disabled' },
        max_tokens: maxTokens,
      })
      const raw = completion.choices?.[0]?.message?.content ?? ''
      const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
      return JSON.parse(cleaned)
    } catch (e) {
      const msg = e.message ?? ''
      if (attempt < 3) {
        const is429 = /429|Too many/i.test(msg)
        const wait = is429 ? 30_000 * attempt : 20_000
        console.warn(`  [${lang.code}] ${is429 ? '429 限流' : `请求异常 ${msg.slice(0, 90)}`}，等待 ${wait / 1000}s 后重试（${attempt}/3）`)
        await new Promise((r) => setTimeout(r, wait))
        continue
      }
      console.warn(`  [${lang.code}] translateOnce 放弃：${msg.slice(0, 140)}`)
      return null
    }
  }
  return null
}

function chunkKeys(keys, size) {
  const chunks = []
  for (let i = 0; i < keys.length; i += size) chunks.push(keys.slice(i, i + size))
  return chunks
}

async function translateLang(zai, lang) {
  const partPath = join(OUT_DIR, `${lang.code}.part.json`)
  // 断点续跑：载入已完成分块
  let acc = {}
  if (existsSync(partPath)) {
    try {
      acc = JSON.parse(readFileSync(partPath, 'utf8'))
    } catch {
      acc = {}
    }
  }
  // 复用现有完整 JSON 中通过单项校验的译文（此前批次已生成的高质量译文不重译）
  const finalPath = join(OUT_DIR, `${lang.code}.json`)
  if (existsSync(finalPath)) {
    try {
      const prev = JSON.parse(readFileSync(finalPath, 'utf8'))
      for (const k of KEYS) if (acc[k] === undefined && entryOk(k, prev[k], lang)) acc[k] = prev[k]
    } catch {
      /* 损坏文件忽略 */
    }
  }
  const savePart = () => writeFileSync(partPath, JSON.stringify(acc, null, '\t'), 'utf8')
  /** 翻译一批键：单次请求 + 两轮全新对话补译（仅坏键，小批量 + 拒绝原因注入）；有效译文立即落盘（单调推进） */
  async function translateBatch(batchKeys, label) {
    const chunk = Object.fromEntries(batchKeys.map((k) => [k, ZH[k]]))
    const part = await translateOnce(zai, lang, chunk)
    let merged = 0
    for (const k of batchKeys) {
      if (entryOk(k, part?.[k], lang)) {
        if (acc[k] !== part[k]) merged++
        acc[k] = part[k]
      }
    }
    if (merged > 0) savePart() // 部分成果也落盘（崩溃/限流不丢已完成翻译）
    const missing = batchKeys.filter((k) => typeof acc[k] !== 'string' || !acc[k].trim())
    // 三轮补译：仅剩余坏键，小批量全新对话 + 拒绝原因注入（fresh conversation 避免退化）
    for (let round = 0; round < 3 && missing.length > 0; round++) {
      const badMap = Object.fromEntries(missing.map((k) => [k, badReason(k, acc[k] ?? '', lang)]))
      console.warn(`  [${lang.code}] ${label} 补译 ${missing.length} 键（第 ${round + 1} 轮：${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ' …' : ''}）`)
      const mini = Object.fromEntries(missing.map((k) => [k, ZH[k]]))
      const reasons = missing.map((k) => `- ${k} (${badMap[k]})`)
      const retryObj = await (async () => {
        // 带拒绝原因的小批量请求：纯英文指令、不含中文系统提示（避免中文上下文诱发 CJK 残留）
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const completion = await zai.chat.completions.create({
              messages: [
                { role: 'user', content: `You are a professional UI localizer. Translate these ${missing.length} UI strings from Simplified Chinese into ${lang.name} (BCP47: ${lang.tag}, native: ${lang.native}).${lang.dir === 'rtl' ? ' The UI is right-to-left.' : ''}\nRules:\n- Output STRICT JSON only (no markdown fences), exactly these keys with translated values.\n- Preserve {placeholder} tokens exactly.\n- CRITICAL: never leave any Chinese characters in the output. The brand name Catlas is the ONLY allowed Chinese string (keep it as-is for non-CJK targets).\n- Concise, neutral, professional financial-research tone.\n\n${JSON.stringify(mini)}\n\nA previous attempt was rejected for:\n${reasons.join('\n')}` },
              ],
              thinking: { type: 'disabled' },
              max_tokens: 8192,
            })
            const raw = completion.choices?.[0]?.message?.content ?? ''
            const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
            return JSON.parse(cleaned)
          } catch (e) {
            const msg = e.message ?? ''
            if (attempt < 3) {
              const is429 = /429|Too many/i.test(msg)
              await new Promise((r) => setTimeout(r, is429 ? 30_000 * attempt : 20_000))
              continue
            }
            console.warn(`  [${lang.code}] 补译请求失败：${msg.slice(0, 120)}`)
            return null
          }
        }
        return null
      })()
      let fixed = 0
      for (const k of missing) {
        if (entryOk(k, retryObj?.[k], lang)) {
          if (acc[k] !== retryObj[k]) fixed++
          acc[k] = retryObj[k]
        }
      }
      if (fixed > 0) savePart()
      missing.length = 0
      missing.push(...batchKeys.filter((k) => typeof acc[k] !== 'string' || !acc[k].trim()))
      if (fixed === 0) break // 无进展则停止补译轮次
    }
    return missing
  }
  // 仅翻译缺失键；块粒度推进，每块完成立即落盘
  const todo = KEYS.filter((k) => typeof acc[k] !== 'string' || !acc[k].trim())
  for (const [ci, chunkKeysArr] of chunkKeys(todo, CHUNK_SIZE).entries()) {
    const missing = await translateBatch(chunkKeysArr, `chunk ${ci + 1}`)
    const done = chunkKeysArr.length - missing.length
    console.log(`    [${lang.code}] chunk ${ci + 1} 完成 ${done}/${chunkKeysArr.length}（累计 ${Object.keys(acc).length}/${KEYS.length}）${missing.length ? `，缺 ${missing.join(', ').slice(0, 120)}` : ''}`)
  }
  const obj = Object.fromEntries(KEYS.map((k) => [k, acc[k]]))
  const problems = validate(obj, lang)
  // 软性问题（缺失/过长）：容许落盘（缺失键运行时回退 zh-Hans，与既有基线一致）；
  // 硬性问题（占位符丢失/键名泄漏/CJK 残留）才会拒绝，避免质量退化。
  const hard = problems.filter((p) => !/^(missing\/empty|too long)/.test(p))
  if (hard.length > 0) {
    console.error(`  [${lang.code}] 最终校验失败（硬性）：${hard.slice(0, 8).join('; ')}`)
    return null
  }
  const soft = problems.filter((p) => /^(missing\/empty|too long)/.test(p))
  if (soft.length > 0) {
    console.warn(`  [${lang.code}] 软性缺失 ${soft.length} 键（运行时回退 zh-Hans）：${soft.slice(0, 4).join('; ')}`)
  }
  rmSync(partPath, { force: true })
  return obj
}

// ---------- 主流程（并发 3） ----------

async function main() {
  const only = process.argv[2] // 可选：仅生成单个语言（调试）
  const targets = only ? LANGS.filter((l) => l.code === only) : LANGS
  if (targets.length === 0) throw new Error('没有匹配的目标语言')
  const zai = await ZAI.create()
  mkdirSync(OUT_DIR, { recursive: true })

  // 幂等续跑：已存在且校验通过的 JSON 直接复用（不重复消耗请求）；
  // 存在但含软性缺失的 JSON 也视为已完成（不重跑，缺失键运行时回退）
  const results = new Map()
  const queue = []
  for (const lang of targets) {
    const p = join(OUT_DIR, `${lang.code}.json`)
    try {
      const existing = JSON.parse(readFileSync(p, 'utf8'))
      const problems = validate(existing, lang)
      const hard = problems.filter((pr) => !/^(missing\/empty|too long)/.test(pr))
      // 无硬性问题且无缺失键 → 直接复用（有缺失键则补译，保证新增键进入旧语言包）
      if (hard.length === 0 && !problems.some((pr) => /^missing\/empty/.test(pr))) {
        results.set(lang.code, true)
        continue
      }
    } catch {
      /* 不存在或损坏 → 重新生成 */
    }
    queue.push(lang)
  }
  console.log(`基准 ${KEYS.length} 键 · 待生成 ${queue.length}/${targets.length}（已完成 ${results.size}）`)

  const workerCount = 6
  const done0 = targets.length - queue.length
  let done = done0

  async function worker() {
    while (queue.length > 0) {
      const lang = queue.shift()
      if (!lang) break
      const t0 = Date.now()
      const obj = await translateLang(zai, lang)
      if (obj) {
        writeFileSync(join(OUT_DIR, `${lang.code}.json`), JSON.stringify(obj, null, '\t') + '\n', 'utf8')
        results.set(lang.code, true)
        done++
        console.log(`✓ ${lang.code} (${done}/${targets.length}) ${(Date.now() - t0) / 1000 | 0}s`)
      } else {
        console.error(`✗ ${lang.code} 多次尝试失败（part 断点已保留，重跑可续）`)
        done++
      }
      // 语言间间隔，降低限流概率
      await new Promise((r) => setTimeout(r, 3_000))
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  const failed = targets.filter((l) => !results.has(l.code)).map((l) => l.code)
  if (failed.length > 0) {
    console.error(`FAILED_LANGUAGES: ${failed.join(',')}`)
    process.exitCode = 2
  }

  // 生成 resources.ts（覆盖写入；凡 json 文件可解析的语言一律纳入 — 无论本次是否重译，
  // 旧 json 中的键照常生效，缺失键运行时回退 zh-Hans）
  const allCodes = targets
    .map((l) => l.code)
    .filter((c) => {
      try {
        JSON.parse(readFileSync(join(OUT_DIR, `${c}.json`), 'utf8'))
        return true
      } catch {
        return false
      }
    })
    .sort()
  const idOf = (code) => 'r' + code.replace(/[^a-zA-Z0-9]/g, '_')
  const lines = [
    '// ============================================================',
    '// 本文件由 scripts/gen-i18n.mjs 生成 — 请勿手工编辑',
    '// 多语言界面资源（zh-Hans 为 strings.ts 基准，此处为其余语言覆盖）',
    '// ============================================================',
    '',
    "import { ZH_HANS, type CoreStrings } from './zh'",
    '',
    ...allCodes.map((c) => `import ${idOf(c)} from './resources/${c}.json'`),
    '',
    '/** 各语言覆盖资源（缺失键运行时回退 zh-Hans 完整句，§8.6） */',
    'const RESOURCES: Record<string, Partial<CoreStrings>> = {',
    ...allCodes.map((c) => `  '${c}': ${idOf(c)} as Partial<CoreStrings>,`),
    '}',
    '',
    '/** 合并基准：每种语言拿到完整键集（完整句回退，不显示键名） */',
    'export const RESOLVED: Record<string, CoreStrings> = {',
    "  'zh-Hans': ZH_HANS,",
    ...allCodes.map((c) => `  '${c}': { ...ZH_HANS, ...RESOURCES['${c}'] },`),
    '}',
    '',
  ]
  writeFileSync(RES_TS_PATH, lines.join('\n'), 'utf8')
  console.log(`\nresources.ts 已生成：${allCodes.length} 语言`)
  if (failed.length > 0) console.log(`未完成（运行时回退 zh-Hans）：${failed.join(', ')}`)
  console.log('DONE')
}

main().catch((e) => {
  console.error('FATAL', e)
  process.exit(1)
})
