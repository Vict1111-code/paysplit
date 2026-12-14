import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {WalletSplitRuns} from '../../src/WalletSplitRuns'
import '../../src/style.css'
import '../../src/finance.css'
async function transport(body:object){
 const r=await fetch('/api/payments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(!r.ok)throw Error('Request held. Refresh before retrying.')
 return r.json()
}
function Fixture(){
 const [refreshes,setRefreshes]=useState(0)
 return <div className="workspace"><p>Balance refreshes: {refreshes}</p><WalletSplitRuns userId="af000000-0000-4000-8000-000000000001" refresh={async()=>{setRefreshes(n=>n+1)}} transport={transport}/></div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
