// Vite dev-only test fixture. Real production panel with fake HTTP transport.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {WalletAdminPanel} from '../../src/WalletAdminPanel'
import '../../src/style.css'
import '../../src/admin.css'
const owner='ab000000-0000-4000-8000-000000000001'
const other='ab000000-0000-4000-8000-000000000002'
async function request<T>(operation:string,target?:string,payload?:object):Promise<T>{
 const r=await fetch('/api/admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation,target,payload})})
 if(!r.ok)throw Error('Mock API unavailable')
 return r.json()
}
function Fixture(){
 const [customer,setCustomer]=useState(owner)
 return <div className="workspace admin"><div className="adminBody">
 <button onClick={()=>setCustomer(customer===owner?other:owner)}>Switch fixture customer</button>
 <WalletAdminPanel key={customer} owner={customer} request={request}/>
 </div></div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
