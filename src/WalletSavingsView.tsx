import React,{useEffect,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import type {SavingsView} from '../shared/wallet-savings.ts'
export function WalletSavingsView({userId}:{userId:string}){
 const [data,setData]=useState<SavingsView>(),[error,setError]=useState(''),[busy,setBusy]=useState(true)
 const [revision,refresh]=useState(0),[search,setSearch]=useState('')
 useEffect(()=>{
  let current=true
  setBusy(true);setData(undefined);setError('')
  async function load(){
   const {data:{session}}=await client!.auth.getSession()
   if(!session||session.user.id!==userId)throw Error()
   const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'wallet-savings'})})
   if(!r.ok)throw Error()
   const v=await r.json() as SavingsView
   if(!Array.isArray(v.destinations)||typeof v.totalKobo!=='string')throw Error()
   if(current)setData(v)
  }
  load().catch(()=>{if(current)setError('Could not load complete savings balances. Refresh to retry.')})
   .finally(()=>{if(current)setBusy(false)})
  return ()=>{current=false}
 },[userId,revision])
 return <section className="finance">
  <div className="heading"><h2>Internal savings</h2><button disabled={busy} onClick={()=>refresh(x=>x+1)}>Refresh</button></div>
  <p>Posted internal allocations only. These are not separate provider bank accounts. Editing and withdrawals are not available in this view.</p>
  {busy&&<p role="status">Loading savings…</p>}
  {error&&<p role="alert">{error}</p>}
  {data&&<>
   <article className="panel"><small>Total posted savings</small><h2>{money(BigInt(data.totalKobo))}</h2></article>
   <label>Search savings<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or category"/></label>
   <div className="cards">{data.destinations.filter(d=>(d.name+' '+d.category).toLowerCase().includes(search.trim().toLowerCase())).map(d=><article key={d.id} className="panel">
    <small>{d.category}</small><h3>{d.name}</h3><strong>{money(BigInt(d.balanceKobo))}</strong>
    {d.targetKobo!==null&&<><progress value={d.progressBasisPoints??0} max={10000} aria-label={'Savings progress for '+d.name}/><p>{money(BigInt(d.targetKobo))} target · {((d.progressBasisPoints??0)/100).toFixed(2)}% achieved</p></>}
    {d.note&&<p>{d.note}</p>}
    <details><summary>Contributions ({d.contributionCount})</summary>
     {d.contributionCount>25&&<p>Latest 25 contributions shown.</p>}
     {!d.recent.length&&<p>No posted contributions.</p>}
     {d.recent.map(e=><p key={e.reference}>{new Date(e.postedAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})} · +{money(BigInt(e.amountKobo))}</p>)}
    </details>
   </article>)}</div>
   {!data.destinations.length&&<p>No savings destinations configured.</p>}
  </>}
 </section>
}
