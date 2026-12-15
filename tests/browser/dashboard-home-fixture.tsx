import React,{useState,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {DashboardHome,type Actions} from '../../src/DashboardHome'
import {cycles,type Home} from '../../shared/dashboard-home'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/finance.css'
function Fixture(){
 const [ready,setReady]=useState(false),[action,setAction]=useState('')
 const load=useCallback(async():Promise<Home>=>({balance:ready?75000n:0n,savings:ready?25000n:0n,reserved:0n,payday:25,rules:ready?1:0,months:cycles().map((cycle,i)=>({cycle,net:ready&&i===5?100000n:0n,saved:ready&&i===5?25000n:0n,sent:0n,fees:0n})),wallets:ready?[{id:'w',name:'Emergency Buffer',category:'Emergency',balance:25000n,target:100000n}]:[],activity:ready?[{id:'r',label:'Emergency Buffer',kind:'wallet',date:new Date().toISOString(),state:'posted',amount:25000n,direction:'debit'}]:[],notices:[],accounts:ready?[{bank:'Fixture Bank',accountName:'Fixture',accountNumber:'0000000091'}]:[]}),[ready])
 const actions=Object.fromEntries(['configure','create','transactions','rules','wallets','account','activity','notifications','onboard'].map(k=>[k,()=>setAction(k)])) as Actions
 return <div className="workspace figma-workspace"><button onClick={()=>setReady(x=>!x)}>Toggle verified fixture</button><span>Action: {action}</span><DashboardHome name="Victor" ready={ready} profile={true} load={load} revision={Number(ready)} actions={actions}/></div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
