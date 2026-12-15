import React,{useState} from 'react'
import {money,plan,type Destination,type PlanRule} from '../shared/plan.ts'
const colors=['#2fa6ea','#173e57','#168a97','#254a92','#86c8ec','#687990']
const value=(r:PlanRule)=>r.kind==='fixed'?money(r.amount):r.amount/100+'%'
const percent=(n:bigint,d:bigint)=>d>0n?Number(n*10000n/d)/100:0
export function SplitRuleDirectory({salary,rules,destinations,busy,onEdit,onPause,onDelete}:{salary:number,rules:PlanRule[],destinations:Destination[],busy:boolean,onEdit:(id:string)=>void,onPause:(rule:PlanRule)=>void,onDelete:(id:string)=>void}){
 const [filter,setFilter]=useState('all'),[query,setQuery]=useState('')
 const name=(id:string)=>destinations.find(d=>d.id===id)?.name??'Destination unavailable'
 const preview=salary>0?plan(salary,rules):null,total=BigInt(salary),remaining=preview?.remaining??0n,allocated=total-remaining
 const segments=(preview?.allocations??[]).filter(a=>a.amount>0n)
 const rows=rules.filter(r=>(filter==='all'||r.status===filter)&&(r.name+' '+name(r.destination_id)).toLowerCase().includes(query.trim().toLowerCase()))
 return <div className="split-directory">
 <section className="split-summary" aria-label="Expected salary allocation">
 <div className="split-summary-metrics"><div><span>Expected monthly salary</span><strong>{salary?money(salary):'Not configured'}</strong></div><div><span>Estimated allocation</span><strong>{preview?money(allocated):'—'}</strong></div><div><span>Estimated remaining</span><strong className="split-remaining">{preview?money(remaining):'—'}</strong></div></div>
 <div className="split-progress-label"><span>Allocation progress: {preview?percent(allocated,total).toFixed(1)+'%':'—'} of expected salary</span><span>{preview?money(remaining)+' unallocated':'Save a salary estimate'}</span></div>
 <div className="split-progress" role="img" aria-label={preview?'Estimated allocation '+money(allocated)+'; remaining '+money(remaining):'No expected salary configured'}>{segments.map((a,i)=><span key={a.id} style={{width:percent(a.amount,total)+'%',background:colors[i%colors.length]}}/>)}</div>
 <div className="split-legend">{segments.map((a,i)=><span key={a.id}><i style={{background:colors[i%colors.length]}}/>{name(a.id)}</span>)}<span><i/>Unallocated estimate</span></div>
 <p>Planning estimate only. Not the posted salary balance. Transfer fees are not included.</p></section>
 <section className="split-rule-panel" aria-label="All salary rules"><div className="split-rule-toolbar"><h2>All Salary Rules</h2><div><input type="search" aria-label="Search salary rules" placeholder="Search" value={query} onChange={e=>setQuery(e.target.value)}/><div className="split-filters">{['all','active','paused','draft'].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div></div></div>
 <div className="split-table-wrap"><table role="table" aria-label="Salary rules"><thead><tr><th>Rule name / priority</th><th>Destination</th><th>Method</th><th>Created</th><th>Estimated allocation</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map(r=>{const line=preview?.allocations.find(a=>a.id===r.destination_id);return <tr key={r.destination_id}><td data-label="Rule / priority"><strong>{r.name}</strong><small>Priority {r.priority}</small></td><td data-label="Destination">{name(r.destination_id)}</td><td data-label="Method">{value(r)}</td><td data-label="Created">{new Date(r.created_at).toLocaleDateString('en-NG',{timeZone:'Africa/Lagos'})}</td><td data-label="Estimated allocation">{line?(line.status==='planned'?money(line.amount):'Cannot allocate'):'—'}</td><td data-label="Status"><span className="split-rule-status" data-status={r.status}>{r.status}</span></td><td data-label="Actions"><div className="split-row-actions"><button disabled={busy} onClick={()=>onEdit(r.destination_id)}>Edit</button><button disabled={busy} onClick={()=>onPause(r)}>{r.status==='active'?'Pause':r.status==='paused'?'Resume':'Activate'}</button><button disabled={busy} onClick={()=>onDelete(r.destination_id)}>Delete</button></div></td></tr>})}</tbody></table></div>
 {!rows.length&&<div className="split-rule-empty">{rules.length?'No matching rules.':'No salary rules yet. Create a rule for a saved destination.'}</div>}
 <footer>Showing {rows.length} of {rules.length} rules</footer></section></div>
}
