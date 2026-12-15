import React, { useEffect, useState } from 'react'
import { client } from './client'
import { lagosDay } from '../shared/admin.ts'
import { money } from '../shared/plan.ts'
import { csv, statement, validRange, type Posting, type Statement, type Entry } from '../shared/statement.ts'
import './statements.css'

async function loadStatement(userId:string,start:string,end:string) {
  if (!validRange(start,end)) throw Error('Choose a valid date range.')
  const cutoff=new Date(end+'T00:00:00+01:00')
  cutoff.setUTCDate(cutoff.getUTCDate()+1)
  const entries:Posting[]=[]
  // Include earlier movements to derive the opening balance. Never truncate at a single API page.
  for (;;) {
    const {data,error}=await client!.from('journal')
      .select('reference,posted_at,debit,credit,amount_kobo')
      .eq('user_id',userId).lt('posted_at',cutoff.toISOString())
      .order('posted_at').order('reference').range(entries.length,entries.length+499)
    if (error) throw error
    entries.push(...data)
    if (data.length<500) break
  }
  const ids=entries.filter(r=>lagosDay(r.posted_at)>=start && /^(wallet|payout|return):[a-f0-9-]{36}$/.test(r.reference))
    .map(r=>r.reference.split(':')[1])
  const labels=new Map<string,string>()
  for (let i=0;i<ids.length;i+=50) {
    const {data,error}=await client!.from('allocations').select('id,label')
      .eq('user_id',userId).in('id',ids.slice(i,i+50))
    if (error) throw error
    for (const row of data) labels.set(row.id,row.label)
  }
  return statement(start,end,entries,labels)
}

export function Statements({userId}:{userId:string}) {
  const today=lagosDay(new Date().toISOString())
  const [start,setStart]=useState(today.slice(0,8)+'01')
  const [end,setEnd]=useState(today)
  const [report,setReport]=useState<Statement>()
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [revision,refresh]=useState(0)
  const [type,setType]=useState('')
  const [search,setSearch]=useState('')
  const [exporting,setExporting]=useState(false)
  useEffect(()=>{
    let current=true
    setLoading(true)
    setReport(undefined)
    setError('')
    loadStatement(userId,start,end).then(data=>{if(current)setReport(data)})
      .catch(()=>{if(current)setError(validRange(start,end)?'Could not load posted activity. Refresh to retry.':'Choose valid dates in chronological order.')})
      .finally(()=>{if(current)setLoading(false)})
    return ()=>{current=false}
  },[userId,start,end,revision])

  async function download(format:'csv'|'pdf',row?:Entry) {
    if (!report) return
    setExporting(true)
    setError('')
    const file='PaySplit-'+report.start+'-'+report.end
    try {
      if (format==='pdf') {
        const pdf=await import('./pdf')
        if (row) await pdf.receiptPdf(row).download('PaySplit-'+row.reference.replace(':','-')+'.pdf')
        else await pdf.statementPdf(report).download(file+'.pdf')
      } else {
        const link=document.createElement('a')
        link.download=file+'.csv'
        link.href=URL.createObjectURL(new Blob([csv(report)],{type:'text/csv;charset=utf-8'}))
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),1000)
      }
    } catch { setError('Download failed. Please try again.') }
    finally { setExporting(false) }
  }
  const rows=report?.rows.filter(r=>r.reference.startsWith(type) && (r.description+' '+r.reference).toLowerCase().includes(search.trim().toLowerCase())).reverse()
  return <section className="statements legacy-transactions">
    <div className="transaction-heading"><div><h1>Transactions</h1><p className="transaction-breadcrumb">Dashboard / Transactions</p></div>
      <button disabled={loading} onClick={()=>refresh(v=>v+1)}>Refresh</button></div>
    <div className="panel">
      <h2>Salary account statement</h2>
      <p>Posted movements only. Dates use West Africa Time. Downloads cover the entire selected period.</p>
      <div className="reportTools">
        <label>From<input type="date" max={end||today} value={start} onChange={e=>setStart(e.target.value)}/></label>
        <label>Through<input type="date" min={start} max={today} value={end} onChange={e=>setEnd(e.target.value)}/></label>
        <button className="button" disabled={exporting||!report} onClick={()=>download('pdf')}>Download PDF</button>
        <button disabled={exporting||!report} onClick={()=>download('csv')}>Export CSV</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {(loading||exporting) && <p role="status">{loading?'Loading transactions…':'Preparing download…'}</p>}
    </div>
    {report && <>
      <div className="metrics">{(['opening','incoming','outgoing','closing'] as const).map(k=>
        <article key={k}>{k}<strong>{money(report[k])}</strong></article>)}</div>
      <div className="panel transaction-ledger">
        <h2>Transaction &amp; Splits History</h2>
        <div className="reportTools">
        <label>Movement type<select value={type} onChange={e=>setType(e.target.value)}>
          <option value="">All types</option><option value="deposit:">Salary credits</option>
          <option value="wallet:">Wallet allocations</option><option value="payout:">Bank payouts</option>
          <option value="return:">Reversals</option>
        </select></label>
        <label>Search transactions<input type="search" value={search} placeholder="Destination or reference" onChange={e=>setSearch(e.target.value)}/></label>
        </div>
        {!rows?.length && <p>{report.rows.length?'No matching transactions.':'No posted transactions for this period.'}</p>}
        {rows?.map(row=><details key={row.reference}>
          <summary>{row.day} · {row.description} · {row.credit==='salary'?'+':'−'}{money(row.amount_kobo)}</summary>
          <p>Posted · {row.reference}<br/>Balance after movement · {money(row.balance)}</p>
          <button disabled={exporting} onClick={()=>download('pdf',row)}>Download PDF receipt</button>
        </details>)}
      </div>
    </>}
  </section>
}
