import React,{useEffect,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import {nextPayday} from '../shared/payday.ts'
import {parseAnalytics,ratio,cohortRemainder,analyticsCsv,type Analytics} from '../shared/wallet-analytics.ts'
import './wallet-analytics.css'
const cash=(s:string)=>money(BigInt(s))
const percent=(n:number|null)=>n===null?'Not available':n.toFixed(1)+'%'
const label=(s:string)=>new Date(s+'T00:00:00Z').toLocaleDateString('en-NG',{month:'short',year:'2-digit',timeZone:'UTC'})
export function WalletAnalytics({userId,revision,onConfigure,onRules,transport}:{userId:string,revision:number,onConfigure:()=>void,onRules:()=>void,transport?:()=>Promise<unknown>}){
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
 const scale=data.months.reduce((max,m)=>BigInt(m.gross)>max?BigInt(m.gross):max,0n)
 const segments=[{name:'Savings vaults',value:saved,color:'#2199e9'},{name:'Transfers and bills',value:sent,color:'#172637'},{name:'Transfer fees',value:fees,color:'#c28a19'},{name:'Unallocated remainder',value:rest,color:'#dce5ec'}]
 function downloadAnalytics(){
  if(!data)return
  setExportError('')
  let url:string|undefined
  try{
   url=URL.createObjectURL(new Blob([analyticsCsv(data)],{type:'text/csv;charset=utf-8'}))
   const link=document.createElement('a')
   link.href=url;link.download='PaySplit-analytics-'+data.months[0].cycle.slice(0,7)+'-'+data.cycle.slice(0,7)+'.csv'
   link.click()
  }catch{setExportError('Could not download analytics. Retry.')}
  finally{if(url){const objectUrl=url;setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}}
 }
 let offset=0
 return <section className="wallet-analytics" aria-label="Financial analytics">
 <div className="wallet-welcome"><div><small>PAY SPLIT · SANDBOX</small><h1>Welcome back!</h1><p>Manage your salary and financial goals.</p><p>Spendable salary balance</p><strong>{cash(data.balances.spendable_kobo)}</strong><p>Reserved {cash(data.balances.reserved_kobo)}</p></div><button className="button" onClick={onConfigure}>Configure salary partitions</button></div>
 <div className="analytics-heading"><h2>Analytics</h2><label>Salary month <select value={current.cycle} onChange={e=>setSelected(e.target.value)}>{data.months.map(m=><option key={m.cycle} value={m.cycle}>{label(m.cycle)}</option>)}</select></label></div>
 <div className="analytics-extra"><button type="button" onClick={downloadAnalytics}>Export six-month CSV</button><small>All six salary cohorts; excludes current balances and account identifiers. Blank success percentage means no recorded rules.</small></div>{exportError&&<p role="alert">{exportError}</p>}
 <div className="analytics-metrics">
 <article><small>Total confirmed inflow</small><strong>{cash(current.gross)}</strong><p>{current.payments} posted payment(s) · Net {cash(current.net)}</p></article>
 <article><small>Total funds distributed</small><strong>{money(distributed)}</strong><p>{percent(ratio(distributed,net))} of net salary</p></article>
 <article><small>Rule execution success</small><strong>{percent(success)}</strong><p>{current.settled} settled · {current.skipped} skipped · {current.rules-current.settled-current.skipped} other</p></article>
 <article><small>Savings target attainment</small><strong>{percent(attainment)}</strong><p>{data.targets.met} of {data.targets.configured} current savings targets met</p></article>
 </div>
 <div className="analytics-extra"><p>Total in vaults <strong>{cash(data.balances.savings_kobo)}</strong></p><p>Expected salary <strong>{data.income.expected?cash(data.income.expected):'Not configured'}</strong></p><p>Next expected payday <strong>{data.income.payday?nextPayday(data.income.payday).toLocaleDateString('en-NG',{timeZone:'UTC',dateStyle:'medium'}):'Not configured'}</strong></p></div>
 <div className="analytics-layout"><article className="panel"><h3>Salary allocation &amp; split cash flow</h3><p>Six salary months · gross inflow, net savings and settled transfers</p><div className="analytics-legend"><span>Confirmed gross</span><span>Savings</span><span>Transfers</span></div>
 <div className="analytics-bars" role="img" aria-label="Six month salary cohort comparison">{data.months.map(m=><div key={m.cycle} className="analytics-bar-group"><div className="analytics-bar-space">{[m.gross,m.saved,m.sent].map((n,i)=><div key={i} className={'analytics-bar b'+i} style={{height:(ratio(BigInt(n),scale)??0)+'%'}}/>)}</div><small>{label(m.cycle)}</small></div>)}</div>
 <details><summary>View exact monthly amounts</summary><div className="analytics-table"><table><thead><tr><th>Month</th><th>Gross</th><th>Savings</th><th>Transfers</th></tr></thead><tbody>{data.months.map(m=><tr key={m.cycle}><td>{label(m.cycle)}</td><td>{cash(m.gross)}</td><td>{cash(m.saved)}</td><td>{cash(m.sent)}</td></tr>)}</tbody></table></div></details>
 </article><article className="panel"><div className="analytics-heading"><h3>Salary partition</h3><button onClick={onRules}>Edit rules</button></div><svg viewBox="0 0 120 120" className="analytics-ring" role="img" aria-label="Net salary partition"><circle cx="60" cy="60" r="46" fill="none" stroke="#dce5ec" strokeWidth="10"/>{segments.map(s=>{const length=(ratio(s.value,net)??0)*2.890265;const start=offset;offset+=length;return <circle key={s.name} cx="60" cy="60" r="46" fill="none" stroke={s.color} strokeWidth="10" strokeDasharray={length+' 289.027'} strokeDashoffset={-start} transform="rotate(-90 60 60)"/>})}<text x="60" y="56" textAnchor="middle" fontSize="13" fill="#172637">{percent(ratio(rest,net))}</text><text x="60" y="70" textAnchor="middle" fontSize="8" fill="#526579">Unallocated</text></svg>
 {segments.map(s=><p className="analytics-segment" key={s.name}><span style={{background:s.color}}/>{s.name}<strong>{money(s.value)}</strong></p>)}<small>Salary cohort remainder before outstanding reservations; not the current spendable balance.</small></article></div>
 <p className="analytics-note">Posted records only. Transfers and fees are net of recorded reversals, attributed to the original salary month. Target attainment uses current savings balances, not a monthly target. Expected payday is an estimate, not a promised execution date.</p>
 </section>
}
