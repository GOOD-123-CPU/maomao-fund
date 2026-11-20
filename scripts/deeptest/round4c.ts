// Round 4 phase C: failover probe — deepseek key broken, expect GLM (zai) to serve the pipeline
const BASE = 'http://127.0.0.1:3000'
const H = { 'Content-Type': 'application/json', 'Origin': BASE, 'Sec-Fetch-Site': 'same-origin' }
const fs = await import('node:fs')

let r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'deeptest01', password: 'DeepTest2026!x' }) })
const setc = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') ?? '']
const cookie = setc.map((c) => c.split(';')[0]).filter(Boolean).join('; ')
console.log('LOGIN:', r.status)

r = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query: '贵州茅台现在值得投资吗' }) })
const j = await r.json()
const sid = j.sessions?.[0]?.id
console.log('FAILOVER LAUNCH:', r.status, sid)
if (sid) {
  let detail: any = null
  const t0 = Date.now()
  for (let i = 0; i < 160; i++) {
    await new Promise((res) => setTimeout(res, 3000))
    const rr = await fetch(BASE + '/api/research/' + sid, { headers: { ...H, Cookie: cookie } })
    if (rr.status !== 200) continue
    detail = await rr.json()
    if (['completed', 'failed'].includes(detail.session.status)) break
  }
  if (detail) {
    fs.writeFileSync('/home/z/deeptest/round4c-failover.json', JSON.stringify(detail, null, 2))
    const m = detail.session.meta ?? {}
    console.log('FAILOVER final:', detail.session.status, detail.session.error ?? '-', '| agents:', detail.agents.length, '| debates:', detail.debates.length)
    console.log('FAILOVER gate:', m.audit?.decisionGate?.status, '| conclusion:', m.audit?.researchConclusion?.status, '| total:', m.audit?.stageDurationsMs?.total + 'ms', '| wall:', ((Date.now() - t0) / 1000).toFixed(0) + 's')
    const fails = (m.audit?.failedAgents ?? [])
    console.log('FAILOVER failedAgents:', JSON.stringify(fails))
  }
}
console.log('PHASE C DONE')
