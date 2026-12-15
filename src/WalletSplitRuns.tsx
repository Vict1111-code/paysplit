import React,{useEffect,useRef,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import type {ManualReview,SplitHistoryRow} from '../shared/wallet-manual.ts'
const labels={disabled:'Run Now is not enabled for this sandbox.',held:'Reconciliation or review required. Refresh before retrying.',no_credit:'No unallocated confirmed salary this month.',no_rules:'Activate a split rule first.',beneficiary_held:'Beneficiary rules require verified transfer fees before execution.'}
export function WalletSplitRuns({userId,refresh,transport,simulation=false}:{userId:string,refresh:()=>Promise<void>,transport?:(body:object)=>Promise<any>,simulation?:boolean}){
 const [review,setReview]=useState<ManualReview>(),[history,setHistory]=useState<SplitHistoryRow[]>(),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const lock=useRef(false),alive=useRef(true)
 async function request(body:object){
  if(transport)return transport(body)
  const {data:{session}}=await client!.auth.getSession()
  if(!session||session.user.id!==userId)throw Error('Sign in again.')
  const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!r.ok)throw Error('Request held. Refresh before retrying.')
  return r.json()
 }
 async function historyLoad(){const v=await request({action:'wallet-split-history'});if(!Array.isArray(v.rows))throw Error('History unavailable.');if(alive.current)setHistory(v.rows)}
 useEffect(()=>{alive.current=true;void historyLoad().catch(()=>{if(alive.current)setError('Could not load split history.')});return()=>{alive.current=false}},[userId])
 async function run(confirm=false){
  if(lock.current)return
  lock.current=true;setBusy(true);setError('');setMessage('')
  try{
   if(confirm){
    if(review?.state!=='ready'||!review.canExecute)return
    const r=await request({action:'wallet-split-run',payment:review.payment,revision:review.revision,confirm:true})
    if(r.state!=='executed')throw Error('Execution not confirmed.')
    setMessage(simulation?'Simulated split recorded. No real funds moved.':'Savings allocation recorded.');setReview(undefined);const updates=await Promise.allSettled([refresh(),historyLoad()]);if(updates.some(r=>r.status==='rejected'))setError('Allocation recorded, but refreshing balances or history failed. Refresh again.')
   }else{setReview(undefined);setReview(await request({action:'wallet-split-review'}))}
  }catch(e){setReview(undefined);setError(e instanceof Error?e.message:'Outcome unavailable. Refresh history before retrying.');if(confirm)await historyLoad().catch(()=>{})}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return <section className="finance"><div className="heading"><h2>Salary split runs</h2><button className="button" disabled={busy} onClick={()=>void run()}>Run Now · review</button><button disabled={busy} onClick={()=>void historyLoad().catch(()=>setError('Could not refresh history.'))}>Refresh history</button></div>
 <p>{simulation?'Review the earliest unallocated test salary. Savings and external beneficiary transfers are simulated; no real funds move.':'Review the earliest unallocated confirmed salary this month. Internal savings only; this does not send bank transfers.'}</p>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{busy&&<p role="status">Checking saved salary and reconciliation…</p>}
 {review&&review.state!=='ready'&&<p role="status">{labels[review.state]}</p>}
 {review?.state==='ready'&&<article className="panel"><h3>Confirm salary allocation</h3><p>{simulation?'Simulated gross':'Confirmed gross'} {money(review.gross)} · Net {money(review.net)}</p>{review.lines.map((l,i)=><p key={i}># {l.priority||'—'} · {l.destination} · {money(l.requested)} · {l.state==='wallet'?'To savings':l.state==='beneficiary'?'Simulated beneficiary transfer':'Skipped ('+l.reason+')'} · Available before rule: {money(l.available)}</p>)}<p>Estimated remainder <strong>{money(review.remaining)}</strong></p><button disabled={busy} onClick={()=>setReview(undefined)}>Cancel review</button><button className="button" disabled={busy||!review.canExecute} onClick={()=>void run(true)}>Confirm Run Now</button></article>}
 {history&&<><h3>Recent split runs (up to 25)</h3>{!history.length&&<p>No completed split instructions yet.</p>}{history.map(r=><details className="panel" key={r.payment}><summary>{new Date(r.createdAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})} · {r.intent} · {money(r.net)}</summary><p>Source: {r.source==='admin'?'Sandbox salary funding':'Bank salary credit'} · Cycle {r.cycle}</p><p>Original plan remainder {money(r.plannedRemainder)}</p>{r.lines.map((l,i)=><p key={i}>#{l.priority} · {l.destination} · {money(l.requested)} · {l.state}{l.reason?' ('+l.reason+')':''}{l.available!=null?' · Available before rule: '+money(l.available):' · Historical availability not recorded'}{l.feeReserved!=null&&l.feeReserved>0?' · Planned fee reserve: '+money(l.feeReserved):''}</p>)}<p>Reference: {r.payment}</p></details>)}</>}
 </section>
}
