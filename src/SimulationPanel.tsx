import React,{useEffect,useRef,useState} from 'react'
import {client} from './client'
import {hundredths,money} from '../shared/plan.ts'
type Allocation={destination_id:string,destination_name:string,destination_kind:'wallet'|'beneficiary',requested_kobo:number,amount_kobo:number,status:string}
type Credit={id:string,amount_kobo:number,credited_at:string,cycle:string,run:null|{trigger_kind:string,executed_at:string,remaining_kobo:number},allocations:Allocation[]}
export type SimulationReport={state:string,mode:'simulation',received_kobo:string,available_kobo:string,savings_kobo:string,beneficiary_kobo:string,truncated:boolean,credits:Credit[],destinations:{destination_id:string,destination_name:string,destination_kind:string,amount_kobo:string}[]}
type Review={state:string,credit_id:string,revision:string,amount_kobo:number,remaining_kobo:number,due_date:string,lines:Allocation[]}
type Request=<T>(operation:string,target?:string,payload?:object)=>Promise<T>
const date=(value:string)=>new Date(value).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})
const amount=(value:string|number)=>money(BigInt(value))
function download(report:SimulationReport){
 const quote=(v:unknown)=>{let s=String(v??'');if(/^[=+@\-\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
 const rows:unknown[][]=[['Mode','Reference','Date (UTC)','Type','Destination','Status','Amount (kobo)']]
 for(const c of report.credits){
  rows.push(['SIMULATION','sim:credit:'+c.id,c.credited_at,'Salary credit','','Simulated',c.amount_kobo])
  if(c.run)for(const l of c.allocations)rows.push(['SIMULATION','sim:split:'+c.id+':'+l.destination_id,c.run.executed_at,l.destination_kind,l.destination_name,l.status==='planned'?'Simulated completed':l.status,l.amount_kobo])
 }
 const blob=new Blob([rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'})
 const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='PaySplit-SIMULATED-transactions.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function Summary({report}:{report:SimulationReport}){
 return <><div className="metrics">{[['Simulated salary received',report.received_kobo],['Available test balance',report.available_kobo],['Simulated savings',report.savings_kobo],['Simulated beneficiary transfers',report.beneficiary_kobo]].map(([label,value])=><article className="panel" key={label}><small>{label}</small><h3>{amount(value)}</h3></article>)}</div>
 {report.destinations.length>0&&<><h3>Simulated destination totals</h3>{report.destinations.map(d=><p key={d.destination_id}>{d.destination_name} · {d.destination_kind==='wallet'?'Savings':'External transfer simulation'} · {amount(d.amount_kobo)}</p>)}</>}
 </>
}
function History({report,review,busy}:{report:SimulationReport,review?:(id:string)=>void,busy:boolean}){
 const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState('')
 async function pdf(){setExporting(true);setExportError('');try{const mod=await import('./pdf');await mod.simulationStatementPdf(report).download('PaySplit-SIMULATED-statement.pdf')}catch{setExportError('PDF export unavailable. Retry.')}finally{setExporting(false)}}
 return <><h3>Simulated transaction history</h3><button disabled={!report.credits.length} onClick={()=>download(report)}>Download simulated CSV statement</button><button disabled={exporting||!report.credits.length} onClick={()=>void pdf()}>Download simulated PDF statement</button>{exportError&&<p role="alert">{exportError}</p>}
 {report.truncated&&<p>Only the latest 200 credits and their allocations are included in this history and export. Totals cover all credits.</p>}
 {!report.credits.length&&<p>No simulated salary deposits yet.</p>}
 {report.credits.map(c=><details className="panel" key={c.id}><summary>Simulated salary deposit · {amount(c.amount_kobo)} · {date(c.credited_at)}</summary><p>Reference: sim:credit:{c.id}</p><p>Cycle: {c.cycle}</p>
 {c.run?<><p>Simulated {c.run.trigger_kind} split · {date(c.run.executed_at)} · Remaining {amount(c.run.remaining_kobo)}</p>{c.allocations.map(l=><p key={l.destination_id}>{l.destination_name} · {l.destination_kind==='wallet'?'Savings':'External beneficiary (no bank credit)'} · {amount(l.amount_kobo)} · {l.status==='planned'?'Simulated completed':'Skipped: '+l.status} · Requested {amount(l.requested_kobo)}</p>)}</>:<p>Awaiting scheduled or immediate split.</p>}
 {!c.run&&review&&<button disabled={busy} onClick={()=>review(c.id)}>Run Split Now · review</button>}</details>)}</>
}
async function customerRequest(userId:string,body:object){
 const session=(await client!.auth.getSession()).data.session
 if(!session||session.user.id!==userId)throw Error('Sign in again.')
 const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!r.ok)throw Error('Simulation request unavailable or review changed. Refresh before retrying.')
 return r.json()
}
export function CustomerSimulation({userId,transport}:{userId:string,transport?:(body:object)=>Promise<any>}){
 const [report,setReport]=useState<SimulationReport>(),[review,setReview]=useState<Review>(),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[visible,setVisible]=useState(false)
 const lock=useRef(false),alive=useRef(true)
 const call=(body:object)=>transport?transport(body):customerRequest(userId,body)
 async function refresh(){
  const r=await call({action:'simulation-summary'})
  if(r.state==='disabled'){if(alive.current)setVisible(false);return}
  if(r.state!=='ready'||r.mode!=='simulation')throw Error('Simulation unavailable.')
  if(alive.current){setReport(r);setVisible(true)}
 }
 useEffect(()=>{alive.current=true;void refresh().catch(()=>{if(alive.current){setVisible(true);setMessage('Simulation unavailable. Refresh to retry.')}});return()=>{alive.current=false}},[userId])
 async function run(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage('')
  try{await fn()}catch(e){if(alive.current){setReview(undefined);setMessage(e instanceof Error?e.message:'Request unavailable. Refresh.');await refresh().catch(()=>{})}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 if(!visible)return null
 if(!report)return <section className="finance"><p role="status">{message}</p><button disabled={busy} onClick={()=>void run(refresh)}>Retry simulation</button></section>
 return <section className="finance" aria-label="Simulation account"><section className="panel"><h2>Assessment simulation — test funds only</h2><p>Not a real wallet balance. No actual deposits, withdrawals or bank transfers. Simulation assumes zero provider fees.</p><button disabled={busy} onClick={()=>void run(refresh)}>Refresh simulated balances</button>
 <Summary report={report}/>
 {message&&<p role="status">{message}</p>}
 {review?.state==='ready'&&<article className="panel"><h3>Review immediate simulated split</h3><p>Scheduled date: {review.due_date} (Lagos). Deposit {amount(review.amount_kobo)}.</p>{review.lines.map(l=><p key={l.destination_id}>{l.destination_name} · {amount(l.amount_kobo)} · {l.status}</p>)}<p>Remaining from this deposit: {amount(review.remaining_kobo)}</p><button disabled={busy} onClick={()=>setReview(undefined)}>Cancel review</button><button className="button" disabled={busy} onClick={()=>void run(async()=>{const r=await call({action:'simulation-run',credit:review.credit_id,revision:review.revision,confirm:true});if(r.state!=='executed')throw Error('Split not executed: '+r.state);if(alive.current){setReview(undefined);setMessage('Simulated split recorded. No real funds moved.')}await refresh()})}>Confirm simulated split</button></article>}
 <History report={report} busy={busy} review={id=>void run(async()=>{setReview(undefined);const r=await call({action:'simulation-review',credit:id});if(r.state==='ready')setReview(r);else setMessage('Split unavailable: '+r.state)})}/></section></section>
}
export function AdminSimulation({owner,request}:{owner:string,request:Request}){
 const [report,setReport]=useState<SimulationReport>(),[draft,setDraft]=useState<{id:string,amount:number}>(),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[visible,setVisible]=useState(false)
 const lock=useRef(false),alive=useRef(true)
 async function refresh(){
  const r=await request<SimulationReport>('simulation_summary',owner)
  if(r.state==='disabled'){if(alive.current)setVisible(false);return}
  if(r.state!=='ready'||r.mode!=='simulation')throw Error('Customer simulation unavailable.')
  if(alive.current){setReport(r);setVisible(true)}
 }
 useEffect(()=>{alive.current=true;void refresh().catch(()=>{});return()=>{alive.current=false}},[owner])
 async function run(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage('')
  try{await fn()}catch(e){if(alive.current)setMessage(e instanceof Error?e.message:'Outcome unknown. Retry the same request ID.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 if(!visible)return null
 if(!report)return <section className="panel"><p role="status">{message}</p><button disabled={busy} onClick={()=>void run(refresh)}>Retry simulation</button></section>
 return <section className="panel" aria-label="Simulated salary funding"><h2>Simulated salary funding</h2><p>Test funds only. This never credits HePaid or any bank account.</p><Summary report={report}/>
 {message&&<p role="status">{message}</p>}
 {draft?<><p>Confirm simulated credit of {amount(draft.amount)}. Request: {draft.id}</p><button disabled={busy} onClick={()=>void run(async()=>{const r=await request<{state:string,id:string}>('simulation_credit',owner,{...draft,confirm:true});if(r.state!=='credited'||r.id!==draft.id)throw Error('Credit not confirmed. Retry the same request ID.');if(alive.current){setDraft(undefined);setMessage('Simulated salary credited.')}await refresh()})}>Confirm simulated credit</button><button disabled={busy} onClick={()=>{setDraft(undefined);void run(refresh)}}>Close review and refresh</button></>:<form onSubmit={e=>{e.preventDefault();try{setDraft({id:crypto.randomUUID(),amount:hundredths(String(new FormData(e.currentTarget).get('salary')))})}catch{setMessage('Enter a valid positive naira amount.')}}}><label>Simulated salary amount (₦)<input name="salary" inputMode="decimal" required disabled={busy}/></label><button className="button" disabled={busy}>Review simulated credit</button></form>}
 <button disabled={busy} onClick={()=>void run(refresh)}>Refresh simulation history</button><History report={report} busy={busy}/></section>
}
