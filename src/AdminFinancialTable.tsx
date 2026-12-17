import React,{useState} from 'react'
type Row={key:string,search:string,cells:React.ReactNode[]}
export function AdminFinancialTable({title,columns,rows,empty='No recorded activity.'}:{title:string,columns:string[],rows:Row[],empty?:string}){
 const [query,setQuery]=useState(''),[page,setPage]=useState(1)
 const matches=rows.filter(r=>r.search.toLowerCase().includes(query.trim().toLowerCase()))
 const pages=Math.max(1,Math.ceil(matches.length/10)),current=Math.min(page,pages)
 return <section className="admin-financial-table" aria-label={title}><div className="admin-financial-toolbar"><h3>{title}</h3><input type="search" aria-label={'Search '+title.toLowerCase()} placeholder="Search records" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></div>
 <table role="table" aria-label={title}><thead role="rowgroup"><tr role="row">{columns.map(c=><th key={c} role="columnheader">{c}</th>)}</tr></thead><tbody role="rowgroup">{matches.slice((current-1)*10,current*10).map(r=><tr role="row" key={r.key}>{r.cells.map((c,i)=><td key={i} role="cell" data-label={columns[i]}>{c}</td>)}</tr>)}</tbody></table>
 {!matches.length&&<p>{rows.length?'No matching records.':empty}</p>}
 <footer className="admin-pagination"><span>{matches.length} matching of {rows.length} loaded · Page {current} of {pages}</span><button type="button" disabled={current===1} onClick={()=>setPage(current-1)}>Previous</button><button type="button" disabled={current===pages} onClick={()=>setPage(current+1)}>Next</button></footer></section>
}
export function FinancialState({state}:{state:string}){return <span className="admin-financial-state" data-state={state.toLowerCase()}>{state}</span>}
