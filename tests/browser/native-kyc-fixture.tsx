// Dev-only fixture: real UI, local mocked HTTP, synthetic camera stream.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {NativeKyc} from '../../src/NativeKyc'
import '../../src/style.css'
import '../../src/finance.css'
import '../../src/kyc.css'
const owner='b5100000-0000-4000-8000-000000000001'
async function transport(userId:string,body:object){
 if(userId!==owner)throw Error('Unexpected fixture owner')
 const r=await fetch('/api/kyc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const v=await r.json()
 if(!r.ok)throw Error(v.message||'Verification unavailable.')
 return v
}
function Fixture(){
 const [mounted,setMounted]=useState(true),[complete,setComplete]=useState(0)
 return <div className="workspace"><button onClick={()=>setMounted(v=>!v)}>Toggle fixture</button><p>Completion count: {complete}</p>{mounted&&<section className="panel kyc-flow"><aside className="kyc-steps"><h3>Complete KYC</h3><ol><li data-done="true">Profile Basics</li><li>Identity Verification</li><li>Biometrics / Liveness</li></ol></aside><div className="kyc-fields"><NativeKyc userId={owner} onAvailability={()=>{}} onComplete={async()=>{setComplete(x=>x+1)}} transport={transport}><p>Hosted verification fallback</p></NativeKyc></div></section>}</div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
