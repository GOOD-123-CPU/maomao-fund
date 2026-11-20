// Round 1: full pipeline happy-path test (snapshot-backed stock)
const BASE = 'http://127.0.0.1:3000'
const H = { 'Content-Type': 'application/json', 'Origin': BASE, 'Sec-Fetch-Site': 'same-origin' }
const OUT = '/home/z/deeptest'
const fs = await import('node:fs')
fs.mkdirSync(OUT, { recursive: true })

// 1. register fresh test account
let r = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: H, body: JSON.stringify({ username: 'deeptest01', password: 'DeepTest2026!x' }) })
console.log('REGISTER:', r.status, (await r.text()).slice(0, 120))

// 2. login
r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'deeptest01', password: 'DeepTest2026!x' }) })
console.log('LOGIN:', r.status)
const setc = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') ?? '']
const cookie = setc.map((c) => c.split(';')[0]).filter(Boolean).join('; ')
r = await fetch(BASE + '/api/auth/me', { headers: { ...H, Cookie: cookie } })
console.log('ME:', r.status, (await r.text()).slice(0, 160))

// 3. launch research on snapshot-backed stock
r = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query: '贵州茅台现在值得投资吗' }) })
const launch = await r.json()
console.log('LAUNCH:', r.status, JSON.stringify(launch).slice(0, 300))
const sid = launch.sessions?.[0]?.id
if (!sid) throw new Error('no session id')

// 4. poll transitions
const seen = new Set<string>()
let detail: any = null
const t0 = Date.now()
for (let i = 0; i < 100; i++) {
  await new Promise((res) => setTimeout(res, 3000))
  const rr = await fetch(BASE + '/api/research/' + sid, { headers: { ...H, Cookie: cookie } })
  if (rr.status !== 200) { console.log('POLL-ERR', rr.status); continue }
  detail = await rr.json()
  const st = `${detail.session.status}|${detail.session.progress}`
  if (!seen.has(st)) {
    seen.add(st)
    console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] status=${detail.session.status} progress=${detail.session.progress} :: ${detail.session.currentStepLabel ?? ''}`)
  }
  if (['completed', 'failed'].includes(detail.session.status)) break
}

// 5. summary dump
if (detail) {
  fs.writeFileSync(`${OUT}/round1-maotai.json`, JSON.stringify(detail, null, 2))
  console.log('=== FINAL ===')
  console.log('status:', detail.session.status, 'error:', detail.session.error ?? '-')
  console.log('stock:', detail.session.stockName, detail.session.stockCode, detail.session.market)
  console.log('agents:', detail.agents.length, JSON.stringify(detail.agents.map((a: any) => ({ key: a.agentKey, score: a.score, vote: a.vote, exec: a.details?.executionStatus, dur: a.durationMs }))))
  console.log('debates:', detail.debates.length, JSON.stringify(detail.debates.map((d: any) => `${d.round}/${d.phase}/${d.speakerKey}`)))
  console.log('decision:', detail.decision ? JSON.stringify({ rating: detail.decision.rating, fs: detail.decision.finalScore, conf: detail.decision.confidence, pos: [detail.decision.positionMin, detail.decision.positionMax] }) : 'null')
  const meta = detail.session.meta
  if (meta?.audit) {
    console.log('gate:', JSON.stringify(meta.audit.decisionGate))
    console.log('stageDurations:', JSON.stringify(meta.audit.stageDurationsMs))
    console.log('skipped:', JSON.stringify(meta.audit.skippedStages))
    console.log('discussionTurns:', meta.audit.researchDiscussion?.length, JSON.stringify((meta.audit.researchDiscussion ?? []).map((t: any) => t.role + ':' + t.status)))
    console.log('conclusionStatus:', meta.audit.researchConclusion?.status)
    console.log('evidenceRecords:', meta.audit.records?.length, 'claims:', meta.audit.claims?.length)
  }
  console.log('plan:', JSON.stringify(meta?.plan))
  const rep = meta?.audit?.reportMd ?? ''
  console.log('reportHead:', rep.slice(0, 500).replace(/\n/g, ' | '))
  console.log('elapsedTotal:', ((Date.now() - t0) / 1000).toFixed(1) + 's')
}
