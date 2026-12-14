import {WalletStatementView} from './WalletStatementView'
import React,{useEffect,useRef,useState} from 'react'
import {client} from './client'
import {money} from '../shared/plan.ts'
import {lagosDay} from '../shared/admin.ts'
import {historyLabels,type WalletHistory,type HistoryEntry} from '../shared/wallet-history.ts'
import {parseHistory,filterHistory,historyPage,transactionGroup,bankRecoveryInput,type TransactionFilter} from '../shared/transaction-directory.ts'
import './statements.css'
const initial:TransactionFilter={group:'all',kind:'',query:'',start:'',end:''}
async function request(userId:string,body:object){
 const {data:{session}}=await client!.auth.getSession()
 if(!session||session.user.id!==userId)throw Error('Sign in again.')
 const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!r.ok)throw Error('Request unavailable. Refresh before retrying.')
 return r.json()
}
export function WalletHistoryView({userId,transport,showStatement=true}:{userId:string,transport?:(body:object)=>Promise<unknown>,showStatement?:boolean}){
 const [report,setReport]=useState<WalletHistory>(),[revision,refresh]=useState(0),[busy,setBusy]=useState(true),[error,setError]=useState('')
 const [filters,setFilters]=useState(initial),[page,setPage]=useState(1),[selected,setSelected]=useState<HistoryEntry>(),[exporting,setExporting]=useState(false)
 const [reference,setReference]=useState(''),[recovering,setRecovering]=useState(false),[recovery,setRecovery]=useState('')
 const lock=useRef(false),dialog=useRef<HTMLDialogElement>(null)
 const today=lagosDay(new Date().toISOString())
 const call=(body:object)=>transport?transport(body):request(userId,body)
 useEffect(()=>{
  let active=true;setBusy(true);setError('');setReport(undefined);setSelected(undefined)
  call({action:'wallet-history'}).then(parseHistory).then(v=>{if(active)setReport(v)}).catch(()=>{if(active)setError('Could not load wallet history. Refresh to retry.')}).finally(()=>{if(active)setBusy(false)})
  return()=>{active=false}
 },[userId,revision])
 useEffect(()=>{const d=dialog.current;if(selected&&d&&!d.open)d.showModal();return()=>{if(d?.open)d.close()}},[selected])
 function update(part:Partial<TransactionFilter>){setFilters(f=>({...f,...part}));setPage(1)}
 let rows:HistoryEntry[]=[],filterError=''
 try{if(report)rows=filterHistory(report.rows,filters,today)}catch(e){filterError=e instanceof Error?e.message:'Invalid filter'}
 const window=historyPage(rows,page)
 async function receipt(){
  if(!selected||exporting)return
  setExporting(true);setError('')
  try{const pdf=await import('./pdf');await pdf.walletEntryPdf(selected).download('PaySplit-'+selected.reference.replaceAll(':','-')+'.pdf')}
  catch{setError('Could not download journal receipt. Retry.')}
  finally{setExporting(false)}
 }
 async function recover(e:React.FormEvent){
  e.preventDefault();if(lock.current)return
  lock.current=true;setRecovering(true);setRecovery('')
  try{
   const body=bankRecoveryInput(reference)
   const r=await call(body)
   const state=r&&typeof r==='object'&&'state' in r?r.state:null
   if(state==='posted'){setRecovery('Credit reconciled and posted. Refreshing history.');setReference('');refresh(n=>n+1)}
   else setRecovery('Credit not confirmed. Reconciliation remains required. No new payment was submitted.')
  }catch(e){setRecovery(e instanceof Error?e.message:'Reconciliation unavailable.')}
  finally{lock.current=false;setRecovering(false)}
 }
 return <section className="statements transaction-directory">
 <div className="heading"><h1>Transactions</h1><button disabled={busy||recovering} onClick={()=>refresh(n=>n+1)}>Refresh history</button></div>
 <p>Recent posted salary-ledger movements only. Pending transfers and reservations are not posted entries. Sandbox only.</p>
 {busy&&<p role="status">Loading posted activity…</p>}{error&&<p role="alert">{error}</p>}
 {report&&<div className="panel"><h2>Transaction &amp; splits history</h2>
 {report.truncated&&<p>Latest 100 posted entries only. Use the statement below for the complete supported date range.</p>}
 <div className="transaction-tabs">{(['all','salary','wallet','beneficiary'] as const).map(g=><button key={g} aria-pressed={filters.group===g} onClick={()=>update({group:g,kind:''})}>{g==='all'?'All':g==='salary'?'Salary':g==='wallet'?'Wallet':'Beneficiary'}</button>)}</div>
 <div className="reportTools"><label>Search<input aria-label="Search transactions" type="search" value={filters.query} onChange={e=>update({query:e.target.value})} placeholder="Movement or reference"/></label><label>Movement type<select aria-label="Movement type" value={filters.kind} onChange={e=>update({kind:e.target.value})}><option value="">All types</option>{Object.entries(historyLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>From<input aria-label="History from" type="date" max={filters.end||today} value={filters.start} onChange={e=>update({start:e.target.value})}/></label><label>Through<input aria-label="History through" type="date" min={filters.start||undefined} max={today} value={filters.end} onChange={e=>update({end:e.target.value})}/></label><button onClick={()=>{setFilters(initial);setPage(1)}}>Clear filters</button></div>
 {filterError&&<p role="alert">{filterError}</p>}
 {!rows.length?<p>{report.rows.length?'No matching posted entries.':'No posted wallet activity yet.'}</p>:<div className="transaction-table-scroll"><table className="transaction-table"><thead><tr><th>Reference</th><th>Movement</th><th>Category</th><th>Posted (WAT)</th><th>Status</th><th>Amount (NGN)</th><th>Details</th></tr></thead><tbody>{window.rows.map(r=><tr key={r.reference}><td title={r.reference}>{r.reference.slice(0,22)}…</td><td>{historyLabels[r.kind]}</td><td>{transactionGroup(r.kind)}</td><td>{new Date(r.postedAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})}</td><td><span className="posted-label">Posted</span></td><td className={r.direction==='credit'?'transaction-credit':'transaction-debit'}>{r.direction==='credit'?'+':'−'}{money(BigInt(r.amountKobo))}</td><td><button onClick={()=>setSelected(r)}>View details</button></td></tr>)}</tbody></table></div>}
 <footer className="transaction-pages"><span>{window.total} matching of {report.rows.length} loaded entries</span><button disabled={window.page===1} onClick={()=>setPage(window.page-1)}>Previous</button><span>Page {window.page} of {window.pages}</span><button disabled={window.page===window.pages} onClick={()=>setPage(window.page+1)}>Next</button></footer></div>}
 {selected&&<dialog className="editor transaction-detail" ref={dialog} aria-labelledby="transaction-detail-title" onCancel={e=>{e.preventDefault();if(!exporting)setSelected(undefined)}}><h2 id="transaction-detail-title">Transaction details</h2><p><strong>{selected.direction==='credit'?'+':'−'}{money(BigInt(selected.amountKobo))}</strong></p><p>{historyLabels[selected.kind]} · Posted</p><p>Reference: {selected.reference}</p><p>Posted (WAT): {new Date(selected.postedAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})}</p><p>Journal receipt only; not proof of bank settlement. Later reversals appear separately.</p>{error&&<p role="alert">{error}</p>}<button disabled={exporting} onClick={()=>void receipt()}>Download PDF receipt</button><button disabled={exporting} onClick={()=>setSelected(undefined)}>Close details</button></dialog>}
 <section className="panel"><h2>Missing salary credit?</h2><p>Check the original HePaid bank credit reference. This verifies existing evidence and may recover a confirmed posting; it does not initiate a payment.</p><form onSubmit={recover} className="reportTools"><label>Provider transaction reference<input aria-label="Provider transaction reference" value={reference} maxLength={100} required onChange={e=>setReference(e.target.value)}/></label><button disabled={recovering||!reference.trim()}>{recovering?'Checking…':'Check existing credit'}</button></form>{recovery&&<p role="status">{recovery}</p>}</section>
 {showStatement&&<WalletStatementView key={userId+':'+revision} userId={userId}/>}
 </section>
}
