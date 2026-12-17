import React,{useEffect,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import {nextPayday} from '../shared/payday.ts'
import {parseAnalytics,ratio,cohortRemainder,analyticsCsv,type Analytics} from '../shared/wallet-analytics.ts'
import './wallet-analytics.css'
const cash=(s:string)=>money(BigInt(s))
const percent=(n:number|null)=>n===null?'Not available':n.toFixed(1)+'%'
const label=(s:string)=>new Date(s+'T00:00:00Z').toLocaleDateString('en-NG',{month:'short',year:'2-digit',timeZone:'UTC'})
export function WalletAnalytics({userId,revision,onConfigure,onRules,transport,simulation=false}:{userId:string,revision:number,onConfigure:()=>void,onRules:()=>void,transport?:()=>Promise<unknown>,simulation?:boolean}){
 const [data,setData]=useState<Analytics>(),[error,setError]=useState(''),[retry,setRetry]=useState(0),[selected,setSelected]=useState(''),[exportError,setExportError]=useState('')
 useEffect(()=>{
  let active=true;setData(undefined);setError('');setExportError('')
  async function load(){
   if(transport)return parseAnalytics(await transport())
   const {data:{session}}=await client!.auth.getSession()
   if(!session||session.user.id!==userId)throw Error()
   const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'wallet-analytics'})})
   if(!r.ok)throw Error()
   const v=await r.json()
   // API projection omits the internal discriminator; restore only the
   // known route-specific shape for independent client validation.
   return parseAnalytics({...v,balances:{...v.balances,mode:'wallet',state:'available'}})
  }
  load().then(v=>{if(active)setData(v)}).catch(()=>{if(active)setError('Financial analytics unavailable. Refresh to retry.')})
  return()=>{active=false}
 },[userId,revision,retry])
 if(!data)return <section className="panel"><h2>Financial analytics</h2><p role={error?'alert':'status'}>{error||'Loading confirmed financial records…'}</p>{error&&<button onClick={()=>setRetry(x=>x+1)}>Retry analytics</button>}</section>
 const current=data.months.find(m=>m.cycle===selected)??data.months[5],net=BigInt(current.net),saved=BigInt(current.saved),sent=BigInt(current.sent),fees=BigInt(current.fees),rest=cohortRemainder(current)
 const distributed=saved+sent, success=ratio(BigInt(current.settled),BigInt(current.rules)),attainment=ratio(BigInt(data.targets.met),BigInt(data.targets.configured))
 const scale=data.months.reduce((max,m)=>[BigInt(m.saved),BigInt(m.sent)].reduce((v,n)=>n>v?n:v,max),0n)
 const segments=[{name:'Savings vaults',value:saved,color:'#2199e9'},{name:'Transfers and bills',value:sent,color:'#172637'},{name:'Transfer fees',value:fees,color:'#c28a19'},{name:'Unallocated remainder',value:rest,color:'#dce5ec'}]
 function downloadAnalytics(){
  if(!data)return
  setExportError('')
  let url:string|undefined
  try{
   url=URL.createObjectURL(new Blob([(simulation?'SIMULATION — test funds only\r\n':'')+analyticsCsv(data)],{type:'text/csv;charset=utf-8'}))
   const link=document.createElement('a')
   link.href=url;link.download=(simulation?'PaySplit-SIMULATED-analytics-':'PaySplit-analytics-')+data.months[0].cycle.slice(0,7)+'-'+data.cycle.slice(0,7)+'.csv'
   link.click()
  }catch{setExportError('Could not download analytics. Retry.')}
  finally{if(url){const objectUrl=url;setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}}
 }
 const remainderText=money(rest),longRemainder=remainderText.length>15
 let offset=0
 return <section className="wallet-analytics" aria-label="Financial analytics">
 <header className="analytics-page-heading"><div><h2>Analytics</h2><p>Dashboard / Analytics</p></div><button type="button" className="analytics-export" onClick={downloadAnalytics}>Export six-month CSV</button></header>
 {exportError&&<p role="alert">{exportError}</p>}
 <div className="analytics-metrics">
 <article><small>Total confirmed inflow</small><strong>{cash(current.gross)}</strong><p>{current.payments} posted {current.payments===1?'payment':'payments'} <span>Net {cash(current.net)}</span></p></article>
 <article><small>Total funds distributed</small><strong>{money(distributed)}</strong><p>Allocated from confirmed salary <span>{percent(ratio(distributed,net))}</span></p></article>
 <article><small>Rule execution success</small><strong>{percent(success)}</strong><p>{current.skipped} skipped · {current.rules-current.settled-current.skipped} other <span>{current.settled} settled</span></p></article>
 <article><small>Savings target attainment</small><strong>{percent(attainment)}</strong><p>Current savings targets <span>{data.targets.met} of {data.targets.configured} met</span></p></article>
 </div>
 <div className="analytics-layout"><article className="panel analytics-cashflow"><div className="analytics-chart-head"><div><h3>Salary Allocation &amp; Split Cash Flow</h3><strong>{cash(current.gross)}</strong><small>Confirmed gross · {label(current.cycle)}</small></div><div className="analytics-chart-controls"><div className="analytics-legend"><span>Savings vaults</span><span>Transfers &amp; bills</span></div><label>Salary month <select value={current.cycle} onChange={e=>setSelected(e.target.value)}>{data.months.map(m=><option key={m.cycle} value={m.cycle}>{label(m.cycle)}</option>)}</select></label></div></div>
 <div className="analytics-diverging"><div className="analytics-axis"><span>{scale?money(scale):'—'}</span><span>₦0</span><span>{scale?'−'+money(scale):'—'}</span></div><div className="analytics-columns">{data.months.map(m=><button key={m.cycle} className="analytics-cohort" aria-pressed={current.cycle===m.cycle} aria-label={label(m.cycle)+': savings '+cash(m.saved)+', transfers '+cash(m.sent)} onClick={()=>setSelected(m.cycle)}><div className="analytics-positive"><span style={{height:(ratio(BigInt(m.saved),scale)??0)+'%',borderWidth:BigInt(m.saved)>0n?undefined:0}}/></div><div className="analytics-negative"><span style={{height:(ratio(BigInt(m.sent),scale)??0)+'%',borderWidth:BigInt(m.sent)>0n?undefined:0}}/></div><small className="analytics-month-label"><span>{new Date(m.cycle+'T00:00:00Z').toLocaleDateString('en-NG',{month:'short',timeZone:'UTC'})}</span><span>{m.cycle.slice(2,4)}</span></small></button>)}</div>{scale===0n&&<p className="analytics-empty-chart">No posted allocations in these cohorts</p>}</div>
 <p className="analytics-chart-note">Six salary cohorts · savings above zero and settled transfers below zero for visual comparison. Both are allocations of salary.</p>
 <details><summary>View exact monthly amounts</summary><div className="analytics-table"><table><thead><tr><th>Month</th><th>Gross</th><th>Savings</th><th>Transfers</th></tr></thead><tbody>{data.months.map(m=><tr key={m.cycle}><td>{label(m.cycle)}</td><td>{cash(m.gross)}</td><td>{cash(m.saved)}</td><td>{cash(m.sent)}</td></tr>)}</tbody></table></div></details>
 </article><article className="panel analytics-partition"><div className="analytics-heading"><h3>Salary Partition</h3><button onClick={onRules}>Edit rules ›</button></div><div className="analytics-partition-inner"><svg viewBox="0 0 220 220" className="analytics-ring" role="img" aria-label="Net salary partition"><circle cx="110" cy="110" r="88" fill="none" stroke="#e3e6e8" strokeWidth="11"/><circle cx="110" cy="110" r="73" fill="none" stroke="#d5d9dc" strokeDasharray="6 7"/>{segments.filter(s=>s.value>0n).map(s=>{const length=ratio(s.value,net)??0;const start=offset;offset+=length;return <circle key={s.name} cx="110" cy="110" r="88" fill="none" stroke={s.color} strokeWidth="11" pathLength="100" strokeDasharray={length+' '+(100-length)} strokeDashoffset={-start} transform="rotate(-90 110 110)"/>})}<text x="110" y="81" textAnchor="middle" fontSize="11" fill="#172637">Unallocated salary</text><text x="110" y="107" textAnchor="middle" fontSize={longRemainder?'11':'15'} fill="#172637" fontWeight="600">{longRemainder?'See amount below':remainderText}</text><text x="110" y="129" textAnchor="middle" fontSize="10" fill="#526579">{net>0n?percent(ratio(rest,net))+' remaining':'No confirmed salary'}</text></svg>
 {longRemainder&&<div className="analytics-large-remainder"><small>Unallocated salary (exact)</small><strong>{remainderText}</strong></div>}
 <div className="analytics-partition-legend">{segments.map(s=><div key={s.name} style={{borderColor:s.color}}><strong>{money(s.value)}</strong><small>{s.name}</small></div>)}</div><small>Salary cohort remainder before outstanding reservations; not the current spendable balance.</small></div></article></div>
 <section className="analytics-extra analytics-account-summary" aria-label="Current account and planning information"><p>Spendable salary balance <strong>{cash(data.balances.spendable_kobo)}</strong></p><p>Reserved <strong>{cash(data.balances.reserved_kobo)}</strong></p><p>Total in vaults <strong>{cash(data.balances.savings_kobo)}</strong></p><p>Expected salary <strong>{data.income.expected?cash(data.income.expected):'Not configured'}</strong></p><p>Next expected payday <strong>{data.income.payday?nextPayday(data.income.payday).toLocaleDateString('en-NG',{timeZone:'UTC',dateStyle:'medium'}):'Not configured'}</strong></p><button onClick={onConfigure}>Configure salary partitions ›</button></section>
 <p className="analytics-note">CSV export covers all six salary cohorts; excludes current balances and account identifiers. Blank success percentage means no recorded rules.</p>
 <p className="analytics-note">Posted records only. Transfers and fees are net of recorded reversals, attributed to the original salary month. Target attainment uses current savings balances, not a monthly target. Expected payday is an estimate, not a promised execution date.</p>
 </section>
}
