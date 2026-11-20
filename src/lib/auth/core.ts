import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'

export class AuthError extends Error {
  status: number
  constructor(message: string, status = 401) { super(message); this.status = status }
}
export type AuthUser = { id: string; username: string; displayName: string; role: string }
export function validateCredentials(input: unknown) {
  const body=input as Record<string,unknown>|null
  const username=typeof body?.username==='string'?body.username.trim().toLowerCase():''
  const password=typeof body?.password==='string'?body.password:''
  if(!/^[a-z0-9_]{3,32}$/.test(username))throw new AuthError('用户名需为3—32位字母、数字或下划线',400)
  if(password.length<8||password.length>128||!/[a-zA-Z]/.test(password)||!/[0-9]/.test(password))throw new AuthError('密码需为8—128位，至少包含字母和数字',400)
  return {username,password}
}
const derive=(password:string,salt:Buffer)=>new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024},(e,key)=>e?reject(e):resolve(key)))
export async function hashPassword(password:string) {
  const salt=randomBytes(16),key=await derive(password,salt)
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`
}
export async function verifyPassword(password:string,stored:string) {
  const [algorithm,salt,key,...extra]=stored.split(':')
  if(algorithm!=='scrypt'||extra.length||!/^[a-f0-9]{32}$/.test(salt??'')||!/^[a-f0-9]{128}$/.test(key??'')||password.length>128)return false
  return timingSafeEqual(await derive(password,Buffer.from(salt,'hex')),Buffer.from(key,'hex'))
}
export const createToken=()=>randomBytes(32).toString('base64url')
export const hashToken=(token:string)=>createHash('sha256').update(token).digest('hex')
export const ownerFilter=(user:Pick<AuthUser,'id'|'role'>)=>user.role==='ADMIN'?{}:{ownerId:user.id}
export function assertSameOrigin(req:Request) {
  const site=req.headers.get('sec-fetch-site')
  if(site==='cross-site')throw new AuthError('请求来源校验失败',403)
  const origin=req.headers.get('origin')
  if(!origin)throw new AuthError('请求缺少来源信息',403)
  const allowed=new Set([new URL(req.url).origin])
  if(process.env.APP_ORIGIN)allowed.add(new URL(process.env.APP_ORIGIN).origin)
  let actual:string
  try { actual=new URL(origin).origin } catch { throw new AuthError('请求来源校验失败',403) }
  if(!allowed.has(actual))throw new AuthError('请求来源校验失败',403)
}
