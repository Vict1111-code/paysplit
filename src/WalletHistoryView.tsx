import {WalletStatementView} from './WalletStatementView'
import React,{useEffect,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import {historyLabels,type WalletHistory,type HistoryKind} from '../shared/wallet-history.ts'
import './statements.css'
export function WalletHistoryView({userId}:{userId:string}){
 const [report,setReport]=useState<WalletHistory>()
 const [revision,refresh]=useState(0)
 const [busy,setBusy]=useState(true)
 const [error,setError]=useState('')
 const [filter,setFilter]=useState('')
 const [search,setSearch]=useState('')
 useEffect(()=>{
  let active=true
  setBusy(true);setError('');setReport(undefined)
  async function load(){
   const {data:{session}}=await client!.auth.getSession()
   if(!session||session.user.id!==userId)throw Error()
   const response=await fetch('/api/payments',{method:'POST',headers:{
    Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'
   },body:JSON.stringify({action:'wallet-history'})})
   if(!response.ok)throw Error()
   const data=await response.json() as WalletHistory
   if(!Array.isArray(data.rows)||typeof data.truncated!=='boolean')throw Error()
   if(active)setReport(data)
  }
  load().catch(()=>{if(active)setError('Could not load wallet history. Refresh to retry.')})
   .finally(()=>{if(active)setBusy(false)})
  return ()=>{active=false}
 },[userId,revision])
 const rows=report?.rows.filter(r=>(!filter||filter===r.kind)&&
  (historyLabels[r.kind]+' '+r.reference).toLowerCase().includes(search.trim().toLowerCase()))
 return <section className="statements">
  <div className="heading"><h2>Wallet transaction history</h2><button disabled={busy} onClick={()=>refresh(v=>v+1)}>Refresh</button></div>
  <p>Recent posted journal entries only. Savings allocations are internal movements, not external transfers. Pending reservations are excluded. Sandbox only.</p>
  {busy&&<p role="status">Loading posted activity…</p>}
  {error&&<p role="alert">{error}</p>}
  {report&&<div className="panel">
   {report.truncated&&<p role="status">Showing the latest 100 entries. This is not a complete account statement.</p>}
   <div className="reportTools">
    <label>Movement type<select value={filter} onChange={e=>setFilter(e.target.value)}>
     <option value="">All types</option>
     {Object.entries(historyLabels).map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}
    </select></label>
    <label>Search<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Movement or reference"/></label>
   </div>
   {!rows?.length&&<p>{report.rows.length?'No matching posted entries.':'No posted wallet activity yet.'}</p>}
   {rows?.map(r=><details key={r.reference}>
    <summary>{new Date(r.postedAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})} · {historyLabels[r.kind as HistoryKind]} · {r.direction==='credit'?'+':'−'}{money(BigInt(r.amountKobo))}</summary>
    <p style={{overflowWrap:'anywhere'}}>Posted · {r.reference}</p>
   </details>)}
  </div>}
  <WalletStatementView userId={userId}/>
 </section>
}
