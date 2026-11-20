import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const base = process.env.SMOKE_ORIGIN || 'http://localhost:3000'
const credentials = JSON.parse(await fs.readFile(new URL('../.local/admin-credentials.json', import.meta.url), 'utf8'))
for (const path of ['/', '/filings', '/api/health', '/api/ready']) {
  const response = await fetch(base + path)
  assert.equal(response.status, 200, path)
}
const login = await fetch(base + '/api/auth/login', {method: 'POST', headers: {'content-type': 'application/json', origin: base}, body: JSON.stringify(credentials)})
assert.equal(login.status, 200, 'administrator login')
const cookies = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
assert.ok(cookies, 'session cookie')
const me = await fetch(base + '/api/auth/me', {headers: {cookie: cookies}})
assert.equal(me.status, 200, 'authenticated session')
assert.equal((await me.json()).user.role, 'ADMIN')
console.log('PASS: pages, readiness, database, administrator login, session')
