// probe all three engine channels directly (server-side equivalent)
// 端点/Key 与 src/config/llm-credentials.ts BAKED_LLM 保持一致（api.866646.xyz）
import ZAI from 'z-ai-web-dev-sdk'

const BAKED = {
  deepseek: {
    apiKeys: ['', ''],
    model: 'DeepSeek-V4-Flash',
    baseUrl: 'https://api.866646.xyz/v1',
  },
  mimo: {
    apiKeys: [''],
    model: 'deepseek-v3.2',
    baseUrl: 'https://api.866646.xyz/v1',
  },
} as const

async function deepseek() {
  const t0 = Date.now()
  try {
    const res = await fetch(`${BAKED.deepseek.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${BAKED.deepseek.apiKeys[0]}` },
      body: JSON.stringify({ model: BAKED.deepseek.model, messages: [{ role: 'user', content: '用20字内回答：1+1等于几？' }], max_tokens: 300, thinking: { type: 'disabled' } }),
    })
    const j: any = await res.json().catch(() => null)
    return { http: res.status, model: j?.model, latencyMs: Date.now() - t0, content: String(j?.choices?.[0]?.message?.content ?? '').slice(0, 60), err: j?.error?.message }
  } catch (e: any) { return { http: 0, latencyMs: Date.now() - t0, err: String(e?.message ?? e).slice(0, 80) } }
}

async function mimo() {
  const t0 = Date.now()
  try {
    const res = await fetch(`${BAKED.mimo.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${BAKED.mimo.apiKeys[0]}` },
      body: JSON.stringify({ model: BAKED.mimo.model, messages: [{ role: 'user', content: '用20字内回答：2+2等于几？' }], max_tokens: 300, temperature: 0.6 }),
    })
    const j: any = await res.json().catch(() => null)
    const msg = j?.choices?.[0]?.message
    return { http: res.status, model: j?.model, latencyMs: Date.now() - t0, content: String(msg?.content || msg?.reasoning_content || '').slice(0, 80), hasReasoning: Boolean(msg?.reasoning_content), err: j?.error?.message }
  } catch (e: any) { return { http: 0, latencyMs: Date.now() - t0, err: String(e?.message ?? e).slice(0, 80) } }
}

async function zai() {
  const t0 = Date.now()
  try {
    const z: any = await Promise.race([ZAI.create(), new Promise((_, rj) => setTimeout(() => rj(new Error('create timeout 15s')), 15000))])
    const c: any = await Promise.race([
      z.chat.completions.create({ messages: [{ role: 'user', content: '用20字内回答：3+3等于几？' }], thinking: { type: 'disabled' } }),
      new Promise((_, rj) => setTimeout(() => rj(new Error('chat timeout 40s')), 40000)),
    ])
    return { http: 200, model: c?.model, latencyMs: Date.now() - t0, content: String(c?.choices?.[0]?.message?.content ?? '').slice(0, 60) }
  } catch (e: any) { return { http: 0, latencyMs: Date.now() - t0, err: String(e?.message ?? e).slice(0, 80) } }
}

const [d, m, z] = await Promise.all([deepseek(), mimo(), zai()])
console.log('DEEPSEEK:', JSON.stringify(d))
console.log('MIMO    :', JSON.stringify(m))
console.log('ZAI/GLM :', JSON.stringify(z))
