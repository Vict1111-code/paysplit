// Dev-only fixture: real UI, local mocked HTTP, synthetic camera stream.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {NativeKyc,KycProgress} from '../../src/NativeKyc'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/finance.css'
import '../../src/kyc.css'
import type {CameraDetectorFactory} from '../../src/camera-guidance'
import type {FaceBox} from '../../shared/camera-guidance'
const fixtureGuide:CameraDetectorFactory=async()=>({detect:()=>{const w=window as typeof window&{fixtureFaces?:FaceBox[]};return w.fixtureFaces??[{x:.31,y:.23,width:.38,height:.54}]},close:()=>{}})
const owner='b5100000-0000-4000-8000-000000000001'
async function transport(userId:string,body:object){
 if(userId!==owner)throw Error('Unexpected fixture owner')
 const r=await fetch('/api/kyc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const v=await r.json()
 if(!r.ok)throw Error(v.message||'Verification unavailable.')
 return v
}
function Fixture(){
 const [mounted,setMounted]=useState(true),[complete,setComplete]=useState(0),[step,setStep]=useState<2|3>(2)
 return <div className="workspace"><button onClick={()=>setMounted(v=>!v)}>Toggle fixture</button><p>Completion count: {complete}</p>{mounted&&<section className="panel kyc-flow"><KycProgress current={step} profileComplete={true} verified={complete>0}/><div className="kyc-fields"><NativeKyc userId={owner} onAvailability={()=>{}} onStep={setStep} onComplete={async()=>{setComplete(x=>x+1)}} transport={transport} createGuide={new URLSearchParams(location.search).has('real')?undefined:fixtureGuide}><p>Hosted verification fallback</p></NativeKyc></div></section>}</div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
