// Round 4 phase B: index-mode 422 confirmation + 宁王 hotword pipeline path
const BASE = 'http://127.0.0.1:3000'
const H = { 'Content-Type': 'application/json', 'Origin': BASE, 'Sec-Fetch-Site': 'same-origin' }
const fs = await import('node:fs')

let r = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ username: 'deeptest01', password: 'DeepTest2026!x' }) })
const setc = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') ?? '']
const cookie = setc.map((c) => c.split(';')[0]).filter(Boolean).join('; ')

// B1: index queries — expect 422 (dead feature evidence)
for (const q of ['沪深300', '纳斯达克100现在什么情况', '恒生指数走势如何']) {
  const rr = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query: q }) })
  console.log(`INDEX "${q}":`, rr.status, (await rr.text()).slice(0, 110))
}

// B2: 宁王 hotword (single member) — should pass and run pipeline with meta.hotTerm
r = await fetch(BASE + '/api/research', { method: 'POST', headers: { ...H, Cookie: cookie }, body: JSON.stringify({ query: '宁王现在怎么样' }) })
const j = await r.json()
console.log('NING launch:', r.status, JSON.stringify(j).slice(0, 180))
const sid = j.sessions?.[0]?.id
if (sid) {
  let detail: any = null
  for (let i = 0; i < 100; i++) {
    await new Promise((res) => setTimeout(res, 3000))
    const rr = await fetch(BASE + '/api/research/' + sid, { headers: { ...H, Cookie: cookie } })
    if (rr.status !== 200) continue
    detail = await rr.json()
    if (['completed', 'failed'].includes(detail.session.status)) break
  }
  if (detail) {
    fs.writeFileSync('/home/z/deeptest/round4-ningwang.json', JSON.stringify(detail, null, 2))
    const m = detail.session.meta ?? {}
    console.log('NING final:', detail.session.status, '| stock:', detail.session.stockName, detail.session.stockCode, '| hotTerm:', JSON.stringify(m.hotTerm?.term ?? null))
    console.log('NING agents:', detail.agents.length, '| debates:', detail.debates.length, '| gate:', m.audit?.decisionGate?.status, '| skipped:', JSON.stringify(m.audit?.skippedStages), '| total:', m.audit?.stageDurationsMs?.total + 'ms')
    console.log('NING plan:', JSON.stringify((m.plan ?? []).slice(0, 3)))
  }
}
console.log('PHASE B DONE')
