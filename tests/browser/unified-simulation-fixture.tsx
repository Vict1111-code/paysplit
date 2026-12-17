import React,{useState,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {DashboardHome,type Actions} from '../../src/DashboardHome'
import {WalletHistoryView} from '../../src/WalletHistoryView'
import {WalletSplitRuns} from '../../src/WalletSplitRuns'
import {projectSimulation,simulationReview,type SimReport,type SimDestination} from '../../shared/simulation-projection'
import {historyLabels} from '../../shared/wallet-history'
import type {Home} from '../../shared/dashboard-home'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/finance.css'
const id=(n:number)=>'e5100000-0000-4000-8000-'+String(n).padStart(12,'0')
const date=new Date().toISOString(),cycle=new Date(Date.now()+3600000).toISOString().slice(0,7)
const lines=[{destination_id:id(2),destination_name:'Savings Wallet',destination_kind:'wallet' as const,requested_kobo:10000000,amount_kobo:10000000,status:'planned',priority:1,available_kobo:50000000},{destination_id:id(3),destination_name:'Emergency',destination_kind:'wallet' as const,requested_kobo:7500000,amount_kobo:7500000,status:'planned',priority:2,available_kobo:40000000},{destination_id:id(4),destination_name:'My Mother',destination_kind:'beneficiary' as const,requested_kobo:15000000,amount_kobo:15000000,status:'planned',priority:3,available_kobo:32500000}]
const destinations:SimDestination[]=lines.map(l=>({id:l.destination_id,kind:l.destination_kind,name:l.destination_name,category:l.destination_kind==='wallet'?'Savings':'Family',note:'',target_kobo:null,bank:null,account_number:null}))
const make=(done:boolean)=>{const report:SimReport={state:'ready',mode:'simulation',received_kobo:'50000000',available_kobo:done?'17500000':'50000000',savings_kobo:done?'17500000':'0',beneficiary_kobo:done?'15000000':'0',truncated:false,credits:[{id:id(1),amount_kobo:50000000,credited_at:date,cycle,run:done?{trigger_kind:'manual',executed_at:date,remaining_kobo:17500000}:null,allocations:done?lines:[]}]};return projectSimulation(report,destinations,{expected_kobo:50000000,payday:30})}
function Fixture(){
 const [done,setDone]=useState(false),[page,setPage]=useState('dashboard'),[revision,refresh]=useState(0)
 const load=useCallback(async():Promise<Home>=>{const p=make(done);return {balance:BigInt(p.analytics.balances.spendable_kobo),reserved:0n,savings:BigInt(p.savings.totalKobo),payday:30,rules:3,months:p.analytics.months.map(m=>({cycle:m.cycle,net:BigInt(m.net),saved:BigInt(m.saved),sent:BigInt(m.sent),fees:0n})),wallets:p.savings.destinations.map(w=>({id:w.id,name:w.name,category:w.category,balance:BigInt(w.balanceKobo),target:null})),activity:p.history.rows.map(e=>({id:e.reference,label:e.destination??historyLabels[e.kind],kind:e.kind==='saving'?'wallet':e.kind==='payout'?'beneficiary':'salary',date:e.postedAt,state:'simulated',amount:BigInt(e.amountKobo),direction:e.direction})),accounts:[],notices:[]}},[done])
 const actions=Object.fromEntries(['configure','create','transactions','rules','wallets','account','activity','notifications','onboard'].map(k=>[k,()=>setPage(k)])) as Actions
 async function transport(body:any){const p=make(done);if(body.action==='wallet-history')return p.history;if(body.action==='wallet-split-history')return p.splits;if(body.action==='wallet-split-review')return done?{state:'no_credit'}:simulationReview({state:'ready',credit_id:id(1),revision:'a'.repeat(32),amount_kobo:50000000,remaining_kobo:17500000,lines});if(body.action==='wallet-split-run'&&body.confirm===true){setDone(true);return {state:'executed'}}throw Error('Unexpected request')}
 return <div className="workspace figma-workspace"><nav><button onClick={()=>setPage('dashboard')}>Dashboard</button><button onClick={()=>setPage('transactions')}>Transactions</button></nav><p className="simulation-mode-notice">Assessment mode · Test funds only</p>{page==='dashboard'?<DashboardHome name="Test customer" ready profile load={load} revision={revision} actions={actions}/>:page==='transactions'?<WalletHistoryView userId={id(5)} transport={transport} showStatement={false} simulation/>:page==='activity'?<WalletSplitRuns userId={id(5)} refresh={async()=>refresh(n=>n+1)} transport={transport} simulation/>:null}</div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
