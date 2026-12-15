import React,{useEffect,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import {lagosDay} from '../shared/admin.ts'
import {walletStatementCsv,walletStatementRange,type WalletStatement} from '../shared/wallet-statement.ts'
import {historyLabels,type HistoryEntry} from '../shared/wallet-history.ts'
export function WalletStatementView({userId,simulation=false}:{userId:string,simulation?:boolean}){
 const today=lagosDay(new Date().toISOString())
 const [start,setStart]=useState(today.slice(0,8)+'01'),[end,setEnd]=useState(today)
 const [report,setReport]=useState<WalletStatement>()
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 const [revision,refresh]=useState(0),[exporting,setExporting]=useState(false)
 useEffect(()=>{
  let current=true
  setReport(undefined);setError('');setBusy(true)
  async function load(){
   walletStatementRange(start,end,today)
   const {data:{session}}=await client!.auth.getSession()
   if(!session||session.user.id!==userId)throw Error()
   const res=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'wallet-statement',start,end})})
   if(!res.ok)throw Error()
   const s=await res.json() as WalletStatement
   if(s.start!==start||s.end!==end||!Array.isArray(s.rows))throw Error()
   if(current)setReport(s)
  }
  load().catch(()=>{if(current)setError('Statement unavailable. Choose valid dates within 366 days. Reports exceeding 500 historical postings are not exported.')})
   .finally(()=>{if(current)setBusy(false)})
  return ()=>{current=false}
 },[userId,start,end,today,revision])
 async function download(format:'csv'|'pdf',row?:HistoryEntry){
  if(!report||report.start!==start||report.end!==end)return
  setExporting(true);setError('')
  try{
   const filename=(simulation?'PaySplit-SIMULATED-':'PaySplit-wallet-')+start+'-'+end
   if(format==='pdf'){
    const pdf=await import('./pdf')
    if(row)await pdf.walletEntryPdf(row).download('PaySplit-'+row.reference.replaceAll(':','-')+'.pdf')
    else await pdf.walletStatementPdf(report).download(filename+'.pdf')
   }else{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([walletStatementCsv(report)],{type:'text/csv;charset=utf-8'}))
    a.download=filename+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
   }
  }catch{setError('Could not export report. Retry.')}finally{setExporting(false)}
 }
 const ready=report&&report.start===start&&report.end===end
 return <section className="panel" id="wallet-statement">
  <h2>{simulation?'Simulated salary ledger statement':'Wallet salary ledger statement'}</h2>
  <p>Posted entries, West Africa Time. Internal savings are not external payments. Excludes pending reservations.</p>
  <div className="reportTools">
   <label>From<input type="date" max={end||today} value={start} onChange={e=>setStart(e.target.value)}/></label>
   <label>Through<input type="date" min={start} max={today} value={end} onChange={e=>setEnd(e.target.value)}/></label>
   <button disabled={busy} onClick={()=>refresh(x=>x+1)}>Refresh</button>
   <button disabled={!ready||busy||exporting} onClick={()=>download('pdf')}>Download PDF</button>
   <button disabled={!ready||busy||exporting} onClick={()=>download('csv')}>Export CSV</button>
  </div>
  {error&&<p role="alert">{error}</p>}
  {busy&&<p role="status">Loading statement…</p>}
  {ready&&<>
   <div className="metrics">{([['Opening',report.openingKobo],['Credits',report.incomingKobo],['Debits',report.outgoingKobo],['Closing',report.closingKobo]]).map(([label,value])=>
    <article key={label}>{label}<strong>{money(BigInt(value))}</strong></article>)}</div>
   {!report.rows.length&&<p>No posted movements in this period.</p>}
   {report.rows.map(r=><details key={r.reference}>
    <summary>{r.day} · {historyLabels[r.kind]} · {r.direction==='credit'?'+':'−'}{money(BigInt(r.amountKobo))}</summary>
    <p style={{overflowWrap:'anywhere'}}>{r.reference} · Balance {money(BigInt(r.balanceKobo))}</p>
    <button disabled={exporting} onClick={()=>download('pdf',r)}>PDF receipt</button>
   </details>)}
  </>}
 </section>
}
