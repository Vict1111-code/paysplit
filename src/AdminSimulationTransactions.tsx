import React,{useEffect,useState} from 'react'
import {AdminFinancialTable,FinancialState} from './AdminFinancialTable'
import {historyLabels,type HistoryEntry} from '../shared/wallet-history.ts'
import {parseHistory} from '../shared/transaction-directory.ts'
import {money} from '../shared/plan.ts'
type Row=HistoryEntry&{customer:string}
type Request=<T>(operation:string,target?:string,payload?:object)=>Promise<T>
export function AdminSimulationTransactions({request,name,inspect,compact=false}:{request:Request,name:(id:string)=>string,inspect:(id:string)=>void,compact?:boolean}){
 const [rows,setRows]=useState<Row[]>(),[truncated,setTruncated]=useState(false),[error,setError]=useState(false),[revision,refresh]=useState(0)
 useEffect(()=>{let active=true;setRows(undefined);setError(false)
 request<{state:string,simulation:boolean,truncated:boolean,rows:(HistoryEntry&{customer:string})[]}>('simulation_transactions').then(v=>{
  if(v.state!=='available'||v.simulation!==true)throw Error()
  const history=parseHistory(v)
  const values=history.rows.map((e,i)=>{const customer=v.rows[i].customer;if(typeof customer!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customer))throw Error();return {...e,customer}})
  if(active){setRows(values);setTruncated(history.truncated)}
 }).catch(()=>{if(active)setError(true)})
 return()=>{active=false}},[request,revision])
 return <section className="panel admin-wallet-records"><div className="heading"><h2>{compact?'Recent transactions':'Transactions'}</h2><button onClick={()=>refresh(n=>n+1)}>Refresh transactions</button></div><p>Assessment mode · simulated salary deposits and allocations. No real bank transfers.</p>
 {error?<p role="alert">Transaction records unavailable. Refresh to retry.</p>:!rows?<p role="status">Loading transactions…</p>:<>
 {truncated&&<p>Latest 100 movements only. Open a customer for their individual statement.</p>}
 <AdminFinancialTable title="Salary and allocation history" columns={['Customer','Movement','Reference','Posted (WAT)','Status','Amount','Details']} rows={(compact?rows.slice(0,5):rows).map(r=>({key:r.reference,search:[name(r.customer),r.reference,historyLabels[r.kind],r.destination??'',r.postedAt].join(' '),cells:[name(r.customer),historyLabels[r.kind]+(r.destination?' · '+r.destination:''),r.reference,new Date(r.postedAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'}),<FinancialState state="Simulated"/>,(r.direction==='credit'?'+':'−')+money(BigInt(r.amountKobo)),<button onClick={()=>inspect(r.customer)}>Inspect customer</button>]}))}/></>}
 </section>
}
