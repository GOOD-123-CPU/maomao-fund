// Round 2: comparison mode + limited-data stock
const BASE = 'http://127.0.0.1:3000'
const H = { 'Content-Type': 'application/json', 'Origin': BASE, 'Sec-Fetch-Site': 'same-origin' }
const OUT = '/home/z/deeptest'
const fs = await import('node:fs')
fs.mkdirSync(OUT, { recursive: true })

// login
let r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'deeptest01', password: 'DeepTest2026!x' }) })
console.log('LOGIN:', r.status)
const setc = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') ?? '']
const cookie = setc.map((c) => c.split(';')[0]).filter(Boolean).join('; ')

async function launch(query: string) {
  const rr = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query }) })
  const j = await rr.json()
  console.log(`LAUNCH "${query}":`, rr.status, JSON.stringify(j).slice(0, 400))
  return j
}
async function poll(sid: string, tag: string, seen: Set<string>) {
  const t0 = Date.now()
  let detail: any = null
  for (let i = 0; i < 110; i++) {
    await new Promise((res) => setTimeout(res, 3000))
    const rr = await fetch(BASE + '/api/research/' + sid, { headers: { ...H, Cookie: cookie } })
    if (rr.status !== 200) continue
    detail = await rr.json()
    const st = `${detail.session.status}|${detail.session.progress}`
    if (!seen.has(tag + st)) { seen.add(tag + st); console.log(`  [${tag} ${((Date.now() - t0) / 1000).toFixed(0)}s] ${detail.session.status} ${detail.session.progress}% :: ${detail.session.currentStepLabel ?? ''}`) }
    if (['completed', 'failed'].includes(detail.session.status)) return detail
  }
  return detail
}
function summarize(detail: any, tag: string) {
  if (!detail) { console.log(`${tag}: NO DETAIL`); return }
  fs.writeFileSync(`${OUT}/${tag}.json`, JSON.stringify(detail, null, 2))
  const m = detail.session.meta ?? {}
  console.log(`--- ${tag} ---`)
  console.log('status:', detail.session.status, 'err:', detail.session.error ?? '-', '| stock:', detail.session.stockName, detail.session.stockCode, detail.session.market, '| intent:', detail.session.intent, '| groupId:', detail.session.groupId)
  console.log('agents:', JSON.stringify(detail.agents.map((a: any) => `${a.agentKey}:${a.score}${a.vote ? '/' + a.vote : ''}(${a.details?.executionStatus ?? '?'})`)))
  console.log('debates:', detail.debates.length, 'decision:', detail.decision ? detail.decision.rating + '/' + detail.decision.finalScore : 'null')
  console.log('gate:', JSON.stringify(m.audit?.decisionGate?.status), 'skipped:', JSON.stringify(m.audit?.skippedStages))
  console.log('dataNote:', (m.dataNote ?? '').slice(0, 180))
  console.log('news:', (m.news ?? []).length, 'newsStatus:', m.newsSearchStatus, 'quote:', m.quote ? m.quote.price + '(' + m.quote.changePct + '%)' : 'none')
  console.log('evidence:', m.audit?.records?.length, 'claims:', m.audit?.claims?.length, 'total ms:', m.audit?.stageDurationsMs?.total)
  const concl = m.audit?.researchConclusion
  if (concl) console.log('conclusion:', concl.status, '| scoreSummary:', JSON.stringify(concl.scoreSummary ?? {}).slice(0, 200))
}
const seen = new Set<string>()

// --- 2a: comparison mode ---
const comp = await launch('贵州茅台和五粮液哪个更值得投资')
const sids: string[] = (comp.sessions ?? []).map((s: any) => s.id)
console.log('comparison sessions:', sids.length, 'groupId:', comp.groupId)
if (sids.length === 2) {
  const [d1, d2] = await Promise.all([poll(sids[0], 'cmp1', seen), poll(sids[1], 'cmp2', seen)])
  summarize(d1, 'round2a-cmp-1')
  summarize(d2, 'round2a-cmp-2')
}

// --- 2b: limited-data stock (no snapshot profile) ---
const limited = await launch('新易盛值得投资吗')
const lid = limited.sessions?.[0]?.id
if (lid) {
  const d = await poll(lid, 'limited', seen)
  summarize(d, 'round2b-limited')
}
console.log('ROUND2 DONE')
