import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync } from 'node:fs'
import ZAI from 'z-ai-web-dev-sdk'
import { BAKED_LLM } from '@/config/llm-credentials'
import { currentGenParams, type GenParams } from './params'
import { getModelSpec, clampEffort, strengthParams, type Strength } from './model-catalog'
import { INTENSITY_EFFORT, INTENSITY_MAX_TOKENS, type Intensity } from '@/lib/models/catalog'

// 多通道 LLM 封装（仅服务端使用）——初版「异构双引擎 + 独立限流队列 + failover」
// 与当前版「DeepSeek 主通道 + 全链路审计/错误分类」的融合版：
//   deepseek  主力通道（api.866646.xyz，双 Key 轮换）：规划/分析/复核/报告，response_format 严格 JSON
//   zai       GLM-4 高速通道（沙盒 SDK 内建鉴权，免 Key）：failover 备份 + 异构降偏见（SDK 实际路由 glm-4-plus）
//   mimo      备援通道（api.866646.xyz 第三把 Key，OpenAI 兼容）：主通道限流/异常时末位备援
// 凭据优先级：环境变量（支持逗号分隔多 Key 轮换）> 烘焙默认值（BAKED_LLM，保证发布快照无 .env 时三引擎仍全部可用）
// 每通道独立限流队列（并发 + 最小启动间隔）；通道级故障按优先级自动 failover；
// 全部尝试写入 LLMCall 审计（withLLMTrace / LLM_AUDIT_LOG），responseModel 诚实反映实际通道。

export type LLMProvider = 'deepseek' | 'zai' | 'mimo'
export const MODEL_LABEL: Record<LLMProvider,string> = {
  deepseek: process.env.DEEPSEEK_MODEL?.trim() || BAKED_LLM.deepseek.model,
  zai: 'GLM-4',
  // mimo 实际模型由 MIMO_MODEL 决定（当前同端点备援默认模型），标签随之展示
  mimo: process.env.MIMO_MODEL?.trim() || BAKED_LLM.mimo.model,
}
// ---------- 用户生成参数（模型/思考/强度）→ 通道覆盖 ----------
// 由 runWithGenParams 注入异步上下文（/api/research、/api/qa），generate() 自动应用；
// 未注入时保持既有默认（deepseek 主通道 + 硬编码参数），全部旧调用点零改动兼容。

interface ChannelOverrides {
  primary?: LLMProvider
  apiModel?: string
  /** thinking 字段：undefined = 完全省略请求体中的 thinking（部分模型对 disabled+effort 返回 400） */
  thinking?: 'enabled' | 'disabled'
  effort?: 'low' | 'high' | 'max'
  temperature?: number
  maxTokens?: number
}

function activeOverrides(json: boolean): ChannelOverrides {
  const p: GenParams | undefined = currentGenParams()
  const spec = p?.modelId ? getModelSpec(p.modelId) : null
  const strength: Strength = p?.strength ?? 'high'
  const sp = strengthParams(strength)
  // 思考字段策略：默认始终发送 enabled/disabled（DeepSeek/GLM 家族对省略字段返回空内容）；
  // 仅 omitThinkingWhenOff 模型（gpt-6.1-sol）在思考关时省略字段（disabled+effort → 400）
  const wantThinking = p?.thinking ?? false
  const thinking: ChannelOverrides['thinking'] = spec?.omitThinkingWhenOff && !wantThinking
    ? undefined
    : wantThinking
      ? 'enabled'
      : 'disabled'
  const base: ChannelOverrides = p
    ? {
        ...(spec ? { primary: spec.channel, ...(spec.apiModel ? { apiModel: spec.apiModel } : {}) } : {}),
        ...(thinking ? { thinking } : {}),
        effort: clampEffort(sp.effort, spec?.maxEffort),
        temperature: sp.temperature,
        // JSON 结构化输出保底 6000，防止低强度档截断 Agent JSON
        maxTokens: json ? Math.max(6000, sp.maxTokens) : sp.maxTokens,
      }
    : {}
  // 普通问答模式（/api/ask）的用户显式偏好优先于研究流水线的 GenParams
  const prefs = prefsAls.getStore()
  if (!prefs) return base
  return {
    ...base,
    ...prefs,
    maxTokens: json ? Math.max(6000, prefs.maxTokens ?? 0) : prefs.maxTokens,
  }
}

// ---------- 普通问答模式（/api/ask）的模型偏好上下文 ----------
// ask 路由已用 models/catalog 解析出 通道/apiModel/思考/强度，
// 这里以 AsyncLocalStorage 直传 ChannelOverrides（优先级高于研究流水线的 GenParams）。

export interface ModelPrefs {
  channel: LLMProvider
  apiModel: string
  thinking: boolean
  intensity: string
  /** effort 上限铜制（gpt-6.1-sol 等模型按 spec 透传） */
  maxEffort?: 'low' | 'high' | 'max'
  /** 思考关时省略 thinking 字段 */
  omitThinkingWhenOff?: boolean
}

const prefsAls = new AsyncLocalStorage<ChannelOverrides>()

const INTENSITY_IDS: readonly Intensity[] = ['low', 'mid', 'high', 'ultra', 'max']

export async function withModelPrefs<T>(prefs: ModelPrefs, run: () => Promise<T>): Promise<T> {
  const intensity = INTENSITY_IDS.includes(prefs.intensity as Intensity) ? (prefs.intensity as Intensity) : 'mid'
  // 思考字段策略与研究流水线一致：omitThinkingWhenOff 模型思考关时省略字段
  const thinking: ChannelOverrides['thinking'] = prefs.omitThinkingWhenOff && !prefs.thinking
    ? undefined
    : prefs.thinking
      ? 'enabled'
      : 'disabled'
  const overrides: ChannelOverrides = {
    primary: prefs.channel,
    ...(prefs.apiModel ? { apiModel: prefs.apiModel } : {}),
    ...(thinking ? { thinking } : {}),
    effort: clampEffort(INTENSITY_EFFORT[intensity], prefs.maxEffort),
    maxTokens: INTENSITY_MAX_TOKENS[intensity],
  }
  return prefsAls.run(overrides, run)
}

export interface LLMCall {
  requestedModel:string; responseModel:string; responseId?:string; durationMs:number
  usage?:{prompt_tokens?:number;completion_tokens?:number;total_tokens?:number}
  status:'ok'|'failed'; error?:string; finishReason?:string
}
const trace = new AsyncLocalStorage<LLMCall[]>()
export async function withLLMTrace<T>(run:()=>Promise<T>):Promise<{value:T;calls:LLMCall[]}> {
  const calls:LLMCall[]=[]
  return trace.run(calls,async()=>{
    try{return {value:await run(),calls}}
    catch(error){throw Object.assign(error instanceof Error?error:new Error('LLM_FAILED'),{llmCalls:calls})}
  })
}
function record(call:LLMCall) {
  trace.getStore()?.push(call)
  // Never log keys, prompts, provider error bodies or private report content.
  if(process.env.LLM_AUDIT_LOG) {
    try{appendFileSync(process.env.LLM_AUDIT_LOG,JSON.stringify({at:new Date().toISOString(),...call})+'\n')}
    catch{console.error('[llm] audit log unavailable')}
  }
}
export function extractJSON<T>(raw:string):T {
  let text=raw.trim()
  const fence=text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if(fence)text=fence[1].trim()
  try{return JSON.parse(text) as T}catch{}
  const start=text.indexOf('{'),end=text.lastIndexOf('}')
  if(start>=0&&end>start){try{return JSON.parse(text.slice(start,end+1)) as T}catch{}}
  throw new Error('JSON_PARSE_FAILED')
}

// ---------- 通道可用性与 failover 路由 ----------

function channelAvailable(p:LLMProvider):boolean {
  if(p==='deepseek')return Boolean(process.env.DEEPSEEK_API_KEY?.trim()||BAKED_LLM.deepseek.apiKeys.length)
  if(p==='mimo')return Boolean(process.env.MIMO_API_KEY?.trim()||BAKED_LLM.mimo.apiKeys.length)
  return process.env.ENABLE_ZAI === 'true' // Optional sandbox integration.
}
const CHANNEL_PRIORITY:LLMProvider[]=['deepseek','zai','mimo']
/** 主通道优先，其后按 PRIORITY 顺序追加可用备援通道（含熔断过滤） */
function routeFor(primary:LLMProvider):LLMProvider[] {
  const now=Date.now()
  return [primary,...CHANNEL_PRIORITY.filter(p=>p!==primary)]
    .filter(p=>channelAvailable(p)&&CHANNEL_STATE[p].disabledUntil<=now)
}
/** 通道熔断：鉴权/余额类错误（401/402/403）禁用 10 分钟，避免每次调用空耗尝试 */
function tripChannel(ch:LLMProvider):void {
  CHANNEL_STATE[ch].disabledUntil=Date.now()+600_000
  console.warn(`[llm] 通道 ${ch} 鉴权/余额异常，熔断 10 分钟`)
}

// ---------- 每通道独立限流队列（并发上限 + 最小启动间隔） ----------

interface ChannelState {active:number;lastStartAt:number;waiters:(()=>void)[];maxConcurrent:number;minIntervalMs:number;disabledUntil:number}
const CHANNEL_STATE:Record<LLMProvider,ChannelState>={
  // deepseek 实测 3 并发稳定（保持当前版吞吐）；zai 高速通道限流敏感（2 并发/900ms，初版调优值）；
  // mimo 深度推理单次 20-40s（3 并发/300ms，初版调优值）
  deepseek:{active:0,lastStartAt:0,waiters:[],maxConcurrent:3,minIntervalMs:0,disabledUntil:0},
  zai:{active:0,lastStartAt:0,waiters:[],maxConcurrent:2,minIntervalMs:900,disabledUntil:0},
  mimo:{active:0,lastStartAt:0,waiters:[],maxConcurrent:3,minIntervalMs:300,disabledUntil:0},
}
async function acquire(ch:LLMProvider):Promise<void> {
  const q=CHANNEL_STATE[ch]
  if(q.active<q.maxConcurrent){q.active++;return}
  await new Promise<void>(resolve=>q.waiters.push(resolve))
}
function release(ch:LLMProvider):void {
  const q=CHANNEL_STATE[ch]
  const next=q.waiters.shift()
  if(next)next();else q.active--
}
async function pace(ch:LLMProvider):Promise<void> {
  const q=CHANNEL_STATE[ch]
  const gap=q.lastStartAt+q.minIntervalMs-Date.now()
  if(gap>0)await new Promise<void>(resolve=>setTimeout(resolve,gap))
  q.lastStartAt=Date.now()
}
const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))

// ---------- 每通道 Key 轮换（多 Key 分摊限流；调用级 round-robin） ----------

function parseKeys(raw:string|undefined):string[] {
  return (raw??'').split(',').map(s=>s.trim()).filter(Boolean)
}
const KEY_CURSOR:Record<'deepseek'|'mimo',number>={deepseek:0,mimo:0}
function channelKeys(ch:'deepseek'|'mimo'):string[] {
  const env=parseKeys(ch==='deepseek'?process.env.DEEPSEEK_API_KEY:process.env.MIMO_API_KEY)
  return env.length?env:[...BAKED_LLM[ch].apiKeys]
}
function pickKey(ch:'deepseek'|'mimo',keys:string[]):string {
  const key=keys[KEY_CURSOR[ch]%keys.length]
  KEY_CURSOR[ch]=(KEY_CURSOR[ch]+1)%keys.length
  return key
}

const JSON_RULE='只输出一个完整、合法的 JSON 对象，遵循任务指定字段，不添加 Markdown 或对象外说明。字符串中的英文双引号必须转义；每个字段必须有双引号键名和冒号；null 后不得添加引号。不得补造数据。'
const JSON_CORRECTION=`\n\n（上一次返回的 JSON 格式校验失败。请重新生成完整对象。${JSON_RULE}）`

// ---------- deepseek 通道（OpenAI 兼容 HTTP，主通道） ----------

interface ChannelResult {
  content:string; responseModel:string; responseId?:string; finishReason?:string
  usage?:{prompt_tokens?:number;completion_tokens?:number;total_tokens?:number}
}

interface ChannelConfig {keys:string[];model:string;url:string}

function deepseekConfiguration():ChannelConfig {
  const keys=channelKeys('deepseek')
  if(!keys.length)throw new Error('DEEPSEEK_API_KEY_NOT_CONFIGURED')
  const model=process.env.DEEPSEEK_MODEL?.trim()||BAKED_LLM.deepseek.model
  const url=new URL(process.env.DEEPSEEK_BASE_URL?.trim()||BAKED_LLM.deepseek.baseUrl)
  if(url.username||url.password||url.search||url.hash||
    !(url.protocol==='https:'||(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname))))throw new Error('DEEPSEEK_ENDPOINT_INVALID')
  const p=url.pathname.replace(/\/+$/,'');url.pathname=p.endsWith('/chat/completions')?p:p+'/chat/completions'
  return {keys,model,url:url.toString()}
}

async function callDeepseek(system:string,user:string,timeoutMs:number,json:boolean,ov:ChannelOverrides={}):Promise<ChannelResult> {
  const config=deepseekConfiguration()
  const key=pickKey('deepseek',config.keys)
  const model=ov.apiModel||config.model
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),Math.max(timeoutMs,0))
  try {
    const res=await fetch(config.url,{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},signal:controller.signal,
      body:JSON.stringify({model,messages:[
        {role:'system',content:json?`${system}\n\n${JSON_RULE}`:system},
        {role:'user',content:user}
      ],max_tokens:ov.maxTokens??6000,temperature:ov.temperature??0.6,stream:false,
      // thinking 字段按模型策略发送：undefined 时完全省略（gpt-6.1-sol 对 disabled+effort 返回 400）
      ...(ov.thinking?{thinking:{type:ov.thinking}}:{}),
      ...(ov.effort?{effort:ov.effort}:{}),
      ...(json?{response_format:{type:'json_object'}}:{})})
    })
    if(!res.ok)throw new Error(`DEEPSEEK_HTTP_${res.status}`)
    const data=await res.json() as {
      model?:unknown;id?:unknown;usage?:Record<string,unknown>
      choices?:{message?:{content?:unknown};finish_reason?:unknown}[]
    }
    const responseModel=typeof data.model==='string'?data.model:'unknown'
    const responseId=typeof data.id==='string'?data.id:undefined
    const usageData=data.usage
    const usage=usageData?Object.fromEntries(['prompt_tokens','completion_tokens','total_tokens'].filter(k=>typeof usageData[k]==='number').map(k=>[k,usageData[k]])) as ChannelResult['usage']:undefined
    const choice=data.choices?.[0];const finishReason=choice?.finish_reason
    if(finishReason==='length')throw new Error('DEEPSEEK_TRUNCATED_RESPONSE')
    if(finishReason&&finishReason!=='stop')throw new Error('DEEPSEEK_NONFINAL_RESPONSE')
    const content=choice?.message?.content
    if(typeof content!=='string'||!content.trim())throw new Error('EMPTY_LLM_RESPONSE')
    return {content,responseModel,responseId,usage,finishReason:typeof finishReason==='string'?finishReason:undefined}
  } finally {
    clearTimeout(timer)
  }
}

// ---------- zai 通道（GLM-4 家族，沙盒 SDK，failover 备份） ----------

type ZAIInstance=Awaited<ReturnType<typeof ZAI.create>>
let zaiCached:ZAIInstance|null=null
async function getZAI():Promise<ZAIInstance> {
  if (process.env.ENABLE_ZAI !== 'true') throw new Error('ZAI_NOT_CONFIGURED')
  if(!zaiCached) {
    // 防挂起：SDK create() 无内建超时（网络/限流异常时会永久挂起，曾拖死整条 pipeline），
    // 强制 15s 超时；失败不缓存，交由 failover 链处理
    zaiCached=(await Promise.race([
      ZAI.create(),
      new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('ZAI_CREATE_TIMEOUT')),15_000)),
    ])) as ZAIInstance
  }
  return zaiCached
}

async function callZai(system:string,user:string,timeoutMs:number,ov:ChannelOverrides={}):Promise<ChannelResult> {
  const zai=await getZAI()
  const completion=(await Promise.race([
    zai.chat.completions.create({
      messages:[
        {role:'assistant',content:system},
        {role:'user',content:user},
      ],
      thinking:{type:ov.thinking??'disabled'},
    }),
    new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('LLM_TIMEOUT')),timeoutMs)),
  ])) as Awaited<ReturnType<ZAIInstance['chat']['completions']['create']>>
  const content=completion.choices[0]?.message?.content
  if(!content||content.trim().length===0)throw new Error('EMPTY_LLM_RESPONSE')
  return {content,responseModel:typeof completion.model==='string'?completion.model:MODEL_LABEL.zai}
}

// ---------- mimo 通道（OpenAI 兼容 HTTP 备援通道，同端点独立 Key） ----------

function mimoConfiguration():ChannelConfig {
  const keys=channelKeys('mimo')
  if(!keys.length)throw new Error('MIMO_API_KEY_NOT_CONFIGURED')
  const base=process.env.MIMO_BASE_URL?.trim()||BAKED_LLM.mimo.baseUrl
  const url=new URL(base)
  if(url.username||url.password||url.search||url.hash||url.protocol!=='https:')throw new Error('MIMO_ENDPOINT_INVALID')
  const p=url.pathname.replace(/\/+$/,'')
  return {keys,model:process.env.MIMO_MODEL?.trim()||BAKED_LLM.mimo.model,url:p.endsWith('/chat/completions')?p.toString():`${p}/chat/completions`}
}

async function callMimo(system:string,user:string,timeoutMs:number,ov:ChannelOverrides={}):Promise<ChannelResult> {
  const config=mimoConfiguration()
  const key=pickKey('mimo',config.keys)
  const model=ov.apiModel||config.model
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),Math.max(timeoutMs,0))
  try {
    const res=await fetch(config.url,{
      method:'POST',
      headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
      body:JSON.stringify({
        model,
        messages:[
          {role:'system',content:system},
          {role:'user',content:user},
        ],
        max_tokens:ov.maxTokens??6000,
        temperature:ov.temperature??0.6,
        ...(ov.thinking?{thinking:{type:ov.thinking}}:{}),
      }),
      signal:controller.signal,
    })
    if(!res.ok)throw new Error(`MIMO_HTTP_${res.status}`)
    const data=await res.json() as {
      model?:unknown
      choices?:{message?:{content?:string|null;reasoning_content?:string|null};finish_reason?:unknown}[]
    }
    const msg=data.choices?.[0]?.message
    let content=(msg?.content??'').trim()
    // reasoning 模型：content 为空但推理内容存在 → 从推理末段提取结论（初版兼容逻辑）
    if(!content&&msg?.reasoning_content) {
      const reasoning=msg.reasoning_content
      const jsonMatch=reasoning.match(/\{[\s\S]*\}/)
      if(jsonMatch)content=jsonMatch[0]
      else {
        const parts=reasoning.split(/\n+/).filter(p=>p.trim().length>0)
        content=parts.slice(-3).join('\n').trim()
      }
    }
    if(!content)throw new Error('EMPTY_LLM_RESPONSE')
    return {content,responseModel:typeof data.model==='string'?data.model:config.model}
  } finally {
    clearTimeout(timer)
  }
}

// ---------- 统一调用入口（主通道重试 + 跨通道 failover + 全程审计） ----------

/** 请求构造类错误（换通道也无益），立即抛出；其余错误（429/5xx/超时/传输/空响应）failover */
const FATAL_NO_FAILOVER=/_HTTP_(400|404|422)$/

function normalizeChannelError(e:unknown,channel:LLMProvider):Error {
  if(e instanceof Error&&e.name==='AbortError')return new Error('LLM_TIMEOUT')
  const message=e instanceof Error?e.message:String(e??'')
  if(/^(DEEPSEEK_|MIMO_|ZAI_)?_?HTTP_\d+$/.test(message)||
    /^(DEEPSEEK_TRUNCATED_RESPONSE|DEEPSEEK_NONFINAL_RESPONSE|EMPTY_LLM_RESPONSE|JSON_PARSE_FAILED|JSON_OBJECT_REQUIRED|LLM_TIMEOUT|ZAI_CREATE_TIMEOUT)$/.test(message)||
    /^DEEPSEEK_HTTP_\d+$/.test(message)||/^MIMO_HTTP_\d+$/.test(message))return new Error(message)
  const fallback=channel==='deepseek'?'DEEPSEEK_TRANSPORT_ERROR':channel==='zai'?'ZAI_TRANSPORT_ERROR':'MIMO_TRANSPORT_ERROR'
  return new Error(fallback)
}

async function generate(system:string,user:string,timeoutMs:number,json:boolean,primary:LLMProvider='deepseek'):Promise<string> {
  const baseOv=activeOverrides(json)
  let ov=baseOv
  let modelFallbacked=false
  const route=routeFor(ov.primary??primary)
  if(!route.length)throw new Error('LLM_NO_CHANNEL')
  const deadline=Date.now()+timeoutMs
  let lastError:Error=new Error('LLM_FAILED')
  let corrected=false
  for(let ri=0;ri<route.length;ri++) {
    const channel=route[ri]
    // 主通道保持当前版 3 次重试语义；备援通道各 2 次
    const tries=ri===0?3:2
    for(let attempt=0;attempt<tries;attempt++) {
      await acquire(channel)
      const started=Date.now()
      const call:LLMCall={requestedModel:ov.apiModel||MODEL_LABEL[channel],responseModel:'unknown',durationMs:0,status:'failed'}
      try {
        const remaining=deadline-Date.now()
        if(remaining<=0)throw new Error('LLM_TIMEOUT')
        await pace(channel)
        const effectiveUser=corrected?user+JSON_CORRECTION:user
        const result=channel==='deepseek'?await callDeepseek(system,effectiveUser,deadline-Date.now(),json,ov)
          :channel==='zai'?await callZai(system,effectiveUser,deadline-Date.now(),ov)
          :await callMimo(system,effectiveUser,deadline-Date.now(),ov)
        call.responseModel=result.responseModel
        call.responseId=result.responseId
        call.usage=result.usage
        call.finishReason=result.finishReason
        if(json) {
          const value=extractJSON<unknown>(result.content)
          if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('JSON_OBJECT_REQUIRED')
        }
        call.status='ok'
        return result.content
      } catch(e) {
        lastError=normalizeChannelError(e,channel)
        call.error=lastError.message
        if(lastError.message==='JSON_PARSE_FAILED'||lastError.message==='JSON_OBJECT_REQUIRED')corrected=true
        if(/_HTTP_(401|402|403)$/.test(lastError.message)) {
          // 鉴权/余额类故障：熔断该通道并立即切换下一通道（重试无益）
          tripChannel(channel)
          break
        }
        if(FATAL_NO_FAILOVER.test(lastError.message)) {
          // 自定义模型 400/404/422：剥离 apiModel 降级为通道默认模型，同通道重试一次；
          // 其余构造类错误依旧硬失败（换通道也无益）
          if(ov.apiModel&&!modelFallbacked){
            modelFallbacked=true
            console.warn(`[llm] 模型 ${ov.apiModel} 请求被拒（${lastError.message}），降级为通道默认模型重试`)
            ov={...baseOv,apiModel:undefined}
            continue
          }
          throw lastError
        }
        if(lastError.message==='LLM_TIMEOUT')throw lastError
      } finally {
        call.durationMs=Date.now()-started
        record(call)
        release(channel)
      }
      if(Date.now()>=deadline)throw lastError
      if(attempt<tries-1||ri<route.length-1) {
        const delay=/_HTTP_429$/.test(lastError.message)?2000:400
        if(Date.now()+delay>=deadline)throw lastError
        await wait(delay)
      }
    }
  }
  throw lastError
}

export async function chatText(system:string,user:string,timeoutMs=120_000,provider:LLMProvider='deepseek'):Promise<string>{return generate(system,user,timeoutMs,false,provider)}
export async function chatJSON<T>(system:string,user:string,timeoutMs=120_000,provider:LLMProvider='deepseek'):Promise<T>{return extractJSON<T>(await generate(system,user,timeoutMs,true,provider))}
export async function tryChatJSON<T>(system:string,user:string,timeoutMs=120_000,provider:LLMProvider='deepseek'):Promise<T|null>{
  try{return await chatJSON<T>(system,user,timeoutMs,provider)}catch{return null}
}
