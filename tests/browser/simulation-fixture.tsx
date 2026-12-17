import React from 'react'
import {createRoot} from 'react-dom/client'
import {AdminSimulation,CustomerSimulation} from '../../src/SimulationPanel'
import '../../src/style.css'
import '../../src/finance.css'
const owner='e5100000-0000-4000-8000-000000000002'
async function post(path:string,body:object){
 const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!r.ok)throw Error('Mock request unavailable')
 return r.json()
}
createRoot(document.getElementById('root')!).render(<div className="workspace"><AdminSimulation owner={owner} request={(operation,target,payload)=>post('/api/admin',{operation,target,payload})}/><CustomerSimulation userId={owner} transport={body=>post('/api/payments',body)}/></div>)
