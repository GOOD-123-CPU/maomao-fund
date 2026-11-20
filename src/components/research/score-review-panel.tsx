'use client'
import {useEffect,useId,useState} from 'react'
import type {AgentDTO} from '@/lib/types'
import type {ScoreReviewState} from '@/lib/research/score-review'
import {Button} from '@/components/ui/button'
import {fmtDateTime} from '@/components/research/bits'
import {useI18n} from '@/lib/i18n/provider'
export function ScoreReviewPanel({agent,revision,onUpdated}:{agent:AgentDTO;revision:number;onUpdated:()=>void|Promise<unknown>}){
 const {t}=useI18n()
 const state=agent.details?.scoreReview as ScoreReviewState|undefined,id=useId()
 const [text,setText]=useState(''),[source,setSource]=useState(''),[locator,setLocator]=useState(''),[period,setPeriod]=useState(''),[checked,setChecked]=useState(false)
 const [score,setScore]=useState(String(agent.score??50)),[confidence,setConfidence]=useState(String(agent.confidence||40)),[reason,setReason]=useState('')
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('')
 const historyCount=state?.history.length??0
 useEffect(()=>{setScore(String(agent.score??50));setConfidence(String(agent.confidence||40))},[agent.score,agent.confidence,historyCount])
 const inputClass='mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50'
 async function submit(action:'ai_rescore'|'accept_ai'|'manual_adjust'){
  setError('');setMessage('')
  if(action!=='ai_rescore'&&!reason.trim()){setError(t('srf.errReason'));return}
  if(action==='manual_adjust'&&(!/^\d{1,3}$/.test(score)||!/^\d{1,3}$/.test(confidence))){setError(t('srf.errRange'));return}
  const hasSupplement=!![text,source,locator,period].some(s=>s.trim())
  if(hasSupplement&&(!text.trim()||!source.trim()||!locator.trim())){setError(t('srf.errSupplement'));return}
  setBusy(action)
  try{
   const r=await fetch(`/api/research/${agent.sessionId}/score-review`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,agentId:agent.id,expectedRevision:revision,reason,score:Number(score),confidence:Number(confidence),proposalId:state?.proposal?.id,...(hasSupplement?{supplement:{text,source,locator,period,checked}}:{})})})
   const data=await r.json().catch(()=>null)
   if(!r.ok){if(r.status===409)await onUpdated();throw Error(data?.error??t('srf.errSave'))}
   await onUpdated()
   setText('');setSource('');setLocator('');setPeriod('');setChecked(false)
   setMessage(action==='ai_rescore'?t('srf.okCandidate'):t('srf.okSaved'))
  }catch(e){setError(e instanceof Error?e.message:t('srf.errSave'))}finally{setBusy('')}
 }
 return <details className="mt-4 border-t border-border pt-3" aria-label={t('srf.aria',{name:agent.agentName})}>
  <summary className="cursor-pointer text-sm font-medium text-primary">{t('srf.title')}</summary>
  <div className="mt-4 space-y-4 text-sm" aria-busy={!!busy}>
   <p className="text-xs leading-6 text-muted-foreground">{t('srf.intro')}</p>
   <fieldset disabled={!!busy} className="space-y-3">
    <legend className="mb-2 font-medium">{t('srf.supplement')} <span className="font-normal text-muted-foreground">{t('srf.optional')}</span></legend>
    <div><label className="block" htmlFor={id+'-text'}>{t('srf.excerpt')}</label><textarea id={id+'-text'} rows={3} maxLength={4000} className={inputClass} value={text} onChange={e=>setText(e.target.value)} placeholder={t('srf.excerptPh')}/></div>
    <label className="block" htmlFor={id+'-source'}>{t('srf.sourceLabel')}<input id={id+'-source'} maxLength={500} className={inputClass} value={source} onChange={e=>setSource(e.target.value)}/></label>
    <div className="grid gap-3 sm:grid-cols-2"><label htmlFor={id+'-locator'}>{t('srf.locatorLabel')}<input id={id+'-locator'} maxLength={200} className={inputClass} value={locator} onChange={e=>setLocator(e.target.value)} placeholder={t('srf.locatorPh')}/></label><label htmlFor={id+'-period'}>{t('srf.periodLabel')}<input id={id+'-period'} maxLength={80} className={inputClass} value={period} onChange={e=>setPeriod(e.target.value)} placeholder={t('srf.periodPh')}/></label></div>
    <label className="flex items-start gap-2 text-xs leading-5"><input className="mt-1" type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>{t('srf.checkedLabel')}</label>
    <Button type="button" variant="outline" disabled={!!busy} onClick={()=>void submit('ai_rescore')}>{busy==='ai_rescore'?t('srf.rescoring'):t('srf.rescore')}</Button>
   </fieldset>
   {state?.proposal&&<section className="space-y-2 rounded-md border border-primary/30 p-3" aria-label={t('srf.proposalAria')}>
    <p className="font-medium">{t('srf.proposalScore',{score:state.proposal.score})} <span className="text-xs font-normal text-muted-foreground">{t('srf.proposalConf',{confidence:state.proposal.confidence})}</span></p>
    <p className="text-sm leading-6">{state.proposal.reason}</p><p className="text-xs text-muted-foreground">{t('srf.proposalNote',{score:agent.score??t('srf.unscored')})}</p>
   </section>}
   <fieldset disabled={!!busy} className="space-y-3 border-t border-border pt-3">
    <legend className="mb-2 font-medium">{t('srf.manualTitle')}</legend>
    <div><label className="block" htmlFor={id+'-reason'}>{t('srf.reasonLabel')}</label><textarea id={id+'-reason'} rows={2} maxLength={1000} className={inputClass} value={reason} onChange={e=>setReason(e.target.value)} placeholder={t('srf.reasonPh')}/></div>
    {state?.proposal&&<Button type="button" disabled={!!busy} onClick={()=>void submit('accept_ai')}>{busy==='accept_ai'?t('srf.saving'):t('srf.acceptAi')}</Button>}
    <div className="grid grid-cols-2 gap-3"><label htmlFor={id+'-score'}>{t('srf.adjustScore')}<input id={id+'-score'} type="number" min={0} max={100} step={1} className={inputClass} value={score} onChange={e=>setScore(e.target.value)}/></label><label htmlFor={id+'-confidence'}>{t('srf.confidenceLabel')}<input id={id+'-confidence'} type="number" min={0} max={100} step={1} className={inputClass} value={confidence} onChange={e=>setConfidence(e.target.value)}/></label></div>
    <Button type="button" variant="outline" disabled={!!busy} onClick={()=>void submit('manual_adjust')}>{busy==='manual_adjust'?t('srf.saving'):t('srf.saveAdjust')}</Button>
    <p className="text-xs leading-5 text-muted-foreground">{t('srf.manualNote')}</p>
   </fieldset>
   {error&&<p role="alert" className="text-sm text-danger">{error}</p>}{message&&<p role="status" className="text-sm text-primary">{message}</p>}
   {state&&<details><summary className="cursor-pointer text-xs text-muted-foreground">{t('srf.historyTitle',{count:historyCount})}</summary><div className="mt-2 max-h-72 space-y-3 overflow-auto text-xs leading-6"><p>{t('srf.originalLine',{score:state.original.score??t('srf.unscored'),reason:state.original.reason})}</p>{state.history.map(h=><div key={h.id} className="border-t border-border pt-2"><p>{fmtDateTime(h.at)} · {h.actor.displayName||h.actor.username} · {h.action==='manual_adjust'?t('srf.actManual'):h.action==='accept_ai'?t('srf.actAccept'):t('srf.actCandidate')}</p><p>{h.before.score??t('srf.unscored')} → {h.after.score??t('srf.unscored')}；{h.reason}</p></div>)}{state.supplements.map(s=><div key={s.id} className="border-t border-border pt-2"><p>{s.source} · {s.locator} · {s.period}</p><p className="whitespace-pre-wrap">{s.text}</p><p>{s.checkedBy?t('srf.supChecked'):t('srf.supUnchecked')}</p></div>)}</div></details>}
  </div>
 </details>
}
