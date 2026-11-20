'use client'
import{createContext,useContext,useCallback,useEffect,useState,type ReactNode}from 'react'
import{AdminConsoleDialog}from './admin-console'
import{AuthDialog}from './auth-dialog'
export type AccountUser={id:string;username:string;displayName:string;role:string}
type AuthContextValue={user:AccountUser|null;loading:boolean;open:boolean;setOpen:(open:boolean)=>void;revision:number;refresh:()=>Promise<void>;logout:()=>Promise<void>;adminOpen:boolean;setAdminOpen:(open:boolean)=>void}
const Context=createContext<AuthContextValue|null>(null)
export function AuthProvider({children}:{children:ReactNode}) {
 const [user,setUser]=useState<AccountUser|null>(null),[loading,setLoading]=useState(true),[open,setOpen]=useState(false),[adminOpen,setAdminOpen]=useState(false),[revision,setRevision]=useState(0)
 const refresh=useCallback(async()=>{
  try {const res=await fetch('/api/auth/me',{cache:'no-store'});if(!res.ok)throw Error('账户状态获取失败');setUser((await res.json()).user)}
  catch {setUser(null)} finally {setLoading(false);setRevision(v=>v+1)}
 },[])
 useEffect(()=>{void refresh()},[refresh])
 const logout=useCallback(async()=>{
  const res=await fetch('/api/auth/logout',{method:'POST'})
  if(!res.ok)throw Error('退出失败，请重试')
  setUser(null);setAdminOpen(false);setRevision(v=>v+1)
 },[])
 return <Context.Provider value={{user,loading,open,setOpen,revision,refresh,logout,adminOpen,setAdminOpen}}>
  {children}
  {/* 认证页全局单实例：顶栏「登录/注册」与侧栏访客行共用同一 open 状态（此前双实例全屏接管会互相堆叠） */}
  {!user && <AuthDialog open={open} onOpenChange={setOpen}/>}
  {/* 管理控制台全局托管：顶栏账户菜单 / 侧栏账户菜单共用一个实例（仅管理员可见入口） */}
  {user?.role==='ADMIN' && <AdminConsoleDialog open={adminOpen} onClose={()=>setAdminOpen(false)} selfId={user.id}/>}
 </Context.Provider>
}
export function useAuth(){const state=useContext(Context);if(!state)throw Error('AuthProvider required');return state}
