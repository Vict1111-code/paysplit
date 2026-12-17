import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {SplitRuleDirectory} from '../../src/SplitRuleDirectory'
import {SalarySetup,type SetupPort} from '../../src/SalarySetup'
import type {SetupSnapshot} from '../../shared/salary-setup'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/finance.css'
const owner='b5100000-0000-4000-8000-000000000001'
const snapshot:SetupSnapshot={salary:null,payday:null,destinations:[],rules:[]}
const port:SetupPort={async read(){return structuredClone(snapshot)},async saveIncome(v){snapshot.salary=v.expected_kobo;snapshot.payday=v.payday}}
function Fixture(){
 const [open,setOpen]=useState(true),[finished,setFinished]=useState(false)
 return <div className="workspace"><button onClick={()=>setOpen(true)}>Open salary setup</button><p>{finished?'Setup completed':'Setup not completed'}</p>
 {!open&&<SplitRuleDirectory salary={snapshot.salary??0} rules={snapshot.rules} destinations={snapshot.destinations} busy={false} onEdit={()=>{}} onPause={()=>{}} onDelete={()=>{}}/>}
 {open&&<SalarySetup userId={owner} mode="wallet" port={port} onClose={()=>setOpen(false)} onFinish={()=>{setFinished(true);setOpen(false)}} renderEditor={kind=><div><p>Isolated {kind} editor fixture</p>{kind==='wallet'?<button onClick={()=>{if(!snapshot.destinations.length)snapshot.destinations.push({id:'wallet',kind:'wallet',name:'Emergency',category:'Emergency',note:'',target_kobo:null,bank:null,account_name:null,account_number:null})}}>Save fixture wallet</button>:kind==='rules'?<button onClick={()=>{snapshot.rules=[{destination_id:'wallet',name:'Savings',priority:1,kind:'percentage',amount:2500,status:'active',created_at:'2026-12-14'}]}}>Activate fixture rule</button>:null}</div>}/>}
 </div>}
Object.assign(window,{changeFixtureRule:()=>{snapshot.rules[0].amount=3000}})
createRoot(document.getElementById('root')!).render(<Fixture/>)
