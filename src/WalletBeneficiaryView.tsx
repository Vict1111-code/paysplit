import React,{useEffect,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import type {BeneficiaryReport} from '../shared/wallet-beneficiaries.ts'
export function WalletBeneficiaryView({userId}:{userId:string}){
 const [data,setData]=useState<BeneficiaryReport>(),[error,setError]=useState(''),[busy,setBusy]=useState(true)
 const [revision,refresh]=useState(0),[search,setSearch]=useState('')
 const cash=(v:string)=>money(BigInt(v))
 useEffect(()=>{
  let current=true
  setData(undefined);setError('');setBusy(true)
  async function load(){
   const {data:{session}}=await client!.auth.getSession()
   if(!session||session.user.id!==userId)throw Error()
   const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'wallet-beneficiaries'})})
   if(!r.ok)throw Error()
   const v=await r.json() as BeneficiaryReport
   if(!Array.isArray(v.beneficiaries))throw Error()
   if(current)setData(v)
  }
  load().catch(()=>{if(current)setError('Could not load complete beneficiary activity. Refresh to retry.')}).finally(()=>{if(current)setBusy(false)})
  return ()=>{current=false}
 },[userId,revision])
 return <section className="finance">
  <div className="heading"><h2>Beneficiary activity</h2><button disabled={busy} onClick={()=>refresh(x=>x+1)}>Refresh</button></div>
  <p>Recorded payout states only. Settled principal excludes reversals; reserved funds include the fee budget. Recorded fees are not a quote. Sandbox only.</p>
  {busy&&<p role="status">Loading beneficiary activity…</p>}{error&&<p role="alert">{error}</p>}
  {data&&<>
   <section className="metrics">{[['Settled principal',data.settledKobo],['Reserved',data.reservedKobo],['Posted fees',data.postedFeeKobo]].map(([label,v])=><article key={label}>{label}<strong>{cash(v)}</strong></article>)}</section>
   <label>Search beneficiaries<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
   <div className="cards">{data.beneficiaries.filter(d=>(d.name+' '+d.bank+' '+d.category).toLowerCase().includes(search.trim().toLowerCase())).map(d=><article className="panel" key={d.id}>
    <small>{d.category}</small><h3>{d.name}</h3><p>{d.bank} · ••••{d.accountSuffix}</p>
    <p>Settled principal <strong>{cash(d.settledKobo)}</strong></p><p>Reserved {cash(d.reservedKobo)} · Posted fees {cash(d.postedFeeKobo)}</p>
    <details><summary>Transfer activity ({d.operationCount})</summary>
     {d.operationCount>25&&<p>Latest 25 operations by claim time; unclaimed shown last.</p>}
     {!d.recent.length&&<p>No recorded payout operations.</p>}
     {d.recent.map(r=><div key={r.id}><p>{r.state} · {cash(r.principalKobo)} · {r.claimedAt?new Date(r.claimedAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'}):'Not claimed'}</p><p>Observed fee {r.observedFeeKobo===null?'Unknown':cash(r.observedFeeKobo)} · Posted fee {cash(r.postedFeeKobo)}</p></div>)}
    </details>
   </article>)}</div>
   {!data.beneficiaries.length&&<p>No beneficiaries configured.</p>}
  </>}
 </section>
}
