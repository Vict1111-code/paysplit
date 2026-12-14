import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {DestinationDirectory} from '../../src/DestinationDirectory'
import type {Destination,PlanRule} from '../../shared/plan'
import '../../src/style.css'
import '../../src/finance.css'
const d=(id:string,kind:Destination['kind'],name:string,category:string,target:number|null=null):Destination=>({id,kind,name,category,note:'',target_kobo:target,bank:kind==='beneficiary'?'Fixture Bank':null,account_number:kind==='beneficiary'?'0000000091':null,account_name:kind==='beneficiary'?'Fixture Person':null})
const destinations=[d('a','wallet','Emergency fund','Emergency',100000),d('b','wallet','Rent fund','Rent',50000),d('c','beneficiary','Family support','Family'),...Array.from({length:11},(_,i)=>d('x'+i,'beneficiary','Recipient '+i,'Bills'))]
const rules:PlanRule[]=[{destination_id:'c',name:'Family',kind:'fixed',amount:10000,priority:1,status:'paused',created_at:'2026-12-14'}]
function Fixture(){const [kind,setKind]=useState<Destination['kind']>('wallet'),[action,setAction]=useState('')
 return <section className="finance"><p role="status">Action: {action}</p><DestinationDirectory key={kind} kind={kind} destinations={destinations} rules={rules} balances={{a:25000n,b:70000n}} busy={false} setup={false} onKind={setKind} onAction={(a,id)=>setAction(a+':'+id)}/></section>}
createRoot(document.getElementById('root')!).render(<Fixture/>)
