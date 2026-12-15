import React,{useEffect,useState} from 'react'
import {parseWalletOverview,type WalletOverview} from '../shared/admin-wallet-overview.ts'
import {money} from '../shared/plan.ts'
type Request=<T>(operation:string,target?:string,payload?:object)=>Promise<T>
export function AdminWalletOverview({request,inspect,showFunding}:{request:Request,inspect:(id:string)=>void,showFunding:boolean}){
 const [data,setData]=useState<WalletOverview>(),[error,setError]=useState(false),[disabled,setDisabled]=useState(false),[revision,refresh]=useState(0)
 useEffect(()=>{let active=true;setData(undefined);setError(false);setDisabled(false)
 request<unknown>('wallet_overview').then(v=>{if(!active)return;if(v&&typeof v==='object'&&'state' in v&&v.state==='disabled'){setDisabled(true);return}setData(parseWalletOverview(v))}).catch(()=>{if(active)setError(true)})
 return()=>{active=false}},[request,revision])
 return <section className="panel admin-wallet-records"><div className="heading"><h2>Wallet financial overview</h2><button onClick={()=>refresh(n=>n+1)}>Refresh wallet report</button></div><p>{data?.simulation?'Assessment mode · Simulated funding and balances. No real bank transfers.':'Committed wallet accounting only; legacy financial totals are separate. This is not a live provider balance.'}</p>
 {disabled?<p>Wallet accounting release is not enabled.</p>:error?<p role="alert">Wallet reporting unavailable. Refresh before making decisions.</p>:!data?<p role="status">Loading wallet report…</p>:<>
 <section className="metrics">{[['Wallet customers',data.owners],['Frozen accounts',data.frozen],[data.simulation?'Simulated net salary':'Confirmed net salary',money(BigInt(data.net_received))],['Spendable salary',money(BigInt(data.spendable))],['Posted savings',money(BigInt(data.savings))],['Reserved funds',money(BigInt(data.reserved))]].map(([l,v])=><article key={l}>{l}<strong>{v}</strong></article>)}</section>
 {!data.simulation&&<><h3>Reconciliation monitoring</h3><p>Unposted credits: {data.unposted_credits} · Unresolved payouts: {data.unresolved_payouts}</p><p>Recovery due: {data.recovery.due} · Active leases: {data.recovery.leased} · Expired leases: {data.recovery.expired}</p><p>Last held: {data.recovery.last_held} · Last error: {data.recovery.last_error} · Not yet queued: {data.recovery.unqueued}</p></>}
 <h3>{data.simulation?'Simulated salary credits':'Funding requests'}</h3>{data.simulation?<p>Recorded test credits: {data.funding.posted}</p>:<p>Prepared: {data.funding.ready} · Submitting: {data.funding.submitting} · Provider confirmed but unposted: {data.funding.unposted} · Posted: {data.funding.posted} · Cancelled: {data.funding.cancelled}</p>}
 {showFunding&&<><p>Latest 50 of {data.funding.total} requests. Open a customer to review the existing request; no payment is submitted here.</p>{!data.recent_funding.length&&<p>No wallet funding requests.</p>}{data.recent_funding.map(f=><details key={f.id}><summary>{money(BigInt(f.amount))} · {f.posted?(data.simulation?'Simulated':'Posted'):f.state==='confirmed'?'Confirmed, unposted':f.state} · {f.funding_cycle.slice(0,7)}</summary><p>Request {f.id} · {new Date(f.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})}</p><button onClick={()=>inspect(f.customer)}>Inspect customer</button></details>)}</>}
 </>}
 </section>
}
