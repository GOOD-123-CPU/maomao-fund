// Round 3: edge cases + comparison (vs-triggered) + hot-word anti-hallucination + index mode
const BASE = 'http://127.0.0.1:3000'
const H = { 'Content-Type': 'application/json', 'Origin': BASE, 'Sec-Fetch-Site': 'same-origin' }
const OUT = '/home/z/deeptest'
const fs = await import('node:fs')

let r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'deeptest01', password: 'DeepTest2026!x' }) })
const setc = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') ?? '']
const cookie = setc.map((c) => c.split(';')[0]).filter(Boolean).join('; ')
console.log('LOGIN:', r.status)

// --- 3.1 fast edge asserts ---
r = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query: '' }) })
console.log('EDGE empty query:', r.status, (await r.text()).slice(0, 100))
r = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query: '茅'.repeat(201) }) })
console.log('EDGE 201-char query:', r.status, (await r.text()).slice(0, 100))
r = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query: '今天天气怎么样，适合出门吗' }) })
console.log('EDGE weather query:', r.status, (await r.text()).slice(0, 220))
r = await fetch(BASE + '/api/research', { method: 'POST', headers: H, body: JSON.stringify({ query: '贵州茅台' }) })
console.log('EDGE no-cookie launch:', r.status)
r = await fetch(BASE + '/api/admin/users', { headers: { ...H, Cookie: cookie } })
console.log('EDGE USER->admin API:', r.status)
r = await fetch(BASE + '/api/research/' + 'nonexistent-id-123', { headers: { ...H, Cookie: cookie } })
console.log('EDGE unknown session:', r.status)

// --- 3.2 comparison via vs keyword ---
async function launch(query: string) {
  const rr = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query }) })
  return { status: rr.status, j: await rr.json() }
}
async function poll(sid: string, tag: string, seen: Set<string>) {
  let detail: any = null
  for (let i = 0; i < 110; i++) {
    await new Promise((res) => setTimeout(res, 3000))
    const rr = await fetch(BASE + '/api/research/' + sid, { headers: { ...H, Cookie: cookie } })
    if (rr.status !== 200) continue
    detail = await rr.json()
    const st = `${detail.session.status}|${detail.session.progress}`
    if (!seen.has(tag + st)) { seen.add(tag + st); console.log(`  [${tag} ${i * 3}s] ${detail.session.status} ${detail.session.progress}% :: ${detail.session.currentStepLabel ?? ''}`) }
    if (['completed', 'failed'].includes(detail.session.status)) return detail
  }
  return detail
}
function brief(detail: any, tag: string) {
  if (!detail) { console.log(`${tag}: NO DETAIL`); return }
  fs.writeFileSync(`${OUT}/${tag}.json`, JSON.stringify(detail, null, 2))
  const m = detail.session.meta ?? {}
  console.log(`--- ${tag} ---`)
  console.log('status:', detail.session.status, '| stock:', detail.session.stockName, detail.session.stockCode, '| intent:', detail.session.intent, '| group:', detail.session.groupId)
  console.log('meta.stocks:', JSON.stringify(m.stocks), '| hotTerm:', JSON.stringify(m.hotTerm?.term ?? null), '| focus:', m.focus ?? '-')
  console.log('agents:', JSON.stringify(detail.agents.map((a: any) => `${a.agentKey}:${a.score}`)), 'debates:', detail.debates.length, 'decision:', detail.decision ? detail.decision.rating : 'null')
  console.log('quote:', m.quote ? m.quote.price : 'none', '| news:', (m.news ?? []).length, '| gate:', m.audit?.decisionGate?.status, '| skipped:', JSON.stringify(m.audit?.skippedStages), '| total:', m.audit?.stageDurationsMs?.total + 'ms')
  console.log('conclusion:', m.audit?.researchConclusion?.status ?? '-', '| scoreSummary:', JSON.stringify(m.audit?.researchConclusion?.scoreSummary?.score ?? null), '/', JSON.stringify(m.audit?.researchConclusion?.scoreSummary?.confidence ?? null))
}
const seen = new Set<string>()

const vs = await launch('五粮液 vs 贵州茅台 谁更值得投资')
const vsids: string[] = (vs.j.sessions ?? []).map((s: any) => s.id)
console.log('VS sessions:', vsids.length, 'groupId:', vs.j.groupId, 'intents:', JSON.stringify((vs.j.sessions ?? []).map((s: any) => s.intent)))
if (vsids.length === 2) {
  const [a, b] = await Promise.all([poll(vsids[0], 'vs1', seen), poll(vsids[1], 'vs2', seen)])
  brief(a, 'round3-vs-1'); brief(b, 'round3-vs-2')
} else {
  const one = await poll(vsids[0] ?? '', 'vs1', seen)
  brief(one, 'round3-vs-single')
}

// --- 3.3 hot-word anti-hallucination: 易中天 must be 新易盛/中际旭创/天孚通信, never 贵州茅台 ---
const hot = await launch('易中天现在怎么样，能买吗')
const hid = hot.j.sessions?.[0]?.id
console.log('HOT launch:', hot.status, JSON.stringify(hot.j).slice(0, 200))
if (hid) {
  const d = await poll(hid, 'hot', seen)
  brief(d, 'round3-hotword')
  const name = d?.session?.stockName ?? ''
  console.log('ANTI-HALLUCINATION CHECK: resolved=', name, '=> ', name.includes('茅台') ? 'FAIL: 幻觉成茅台!' : (['新易盛', '中际旭创', '天孚通信'].some((n) => name.includes(n)) ? 'PASS: 热词正确解析' : 'PARTIAL: 其他解析 ' + name))
}

// --- 3.4 index mode ---
const idx = await launch('沪深300指数现在走势怎么样')
const iid = idx.j.sessions?.[0]?.id
console.log('INDEX launch:', idx.status, JSON.stringify(idx.j).slice(0, 200))
if (iid) {
  const d = await poll(iid, 'idx', seen)
  brief(d, 'round3-index')
}
console.log('ROUND3 DONE')
