import React,{useEffect,useRef,useState} from 'react'
import {client} from './client'
import {useCameraGuidance,type CameraDetectorFactory} from './camera-guidance'
import {guidanceMessages} from '../shared/camera-guidance.ts'
async function request(userId:string,body:object){
 const {data:{session}}=await client!.auth.getSession()
 if(!session||session.user.id!==userId)throw Error('Sign in again.')
 const r=await fetch('/api/kyc',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)})
 const v=await r.json()
 if(!r.ok)throw Error(typeof v.message==='string'?v.message:'Verification unavailable.')
 return v
}
export function KycProgress({current,profileComplete,verified}:{current:1|2|3,profileComplete:boolean,verified:boolean}){
 const labels=['Profile Basics','Identity Verification','Biometrics / Liveness'];return <aside className="kyc-steps" aria-label="Account verification progress"><svg className="kyc-illustration" viewBox="0 0 160 120" aria-hidden="true"><rect x="37" y="16" width="61" height="86" rx="8" fill="#fff" stroke="#b3dafa"/><rect x="49" y="28" width="37" height="26" rx="4" fill="#c4e6ff"/><circle cx="67" cy="36" r="5" fill="#379fe9"/><path d="M58 49q9-15 18 0M49 65h37M49 75h27M49 85h32" fill="none" stroke="#379fe9" strokeWidth="4" strokeLinecap="round"/><rect x="92" y="40" width="33" height="48" rx="5" fill="#d8edff" stroke="#aad5fa"/><path d="M100 65l6 6 11-15" fill="none" stroke="#2fa6ea" strokeWidth="4" strokeLinecap="round"/></svg><ol>{labels.map((label,i)=>{const n=i+1,done=n===1?profileComplete:verified;return <li key={label} data-done={done} aria-current={!done&&n===current?'step':undefined}><span className="kyc-step-dot" aria-hidden="true">{done?'✓':n}</span><span>{label}</span></li>})}</ol><p>We use your profile details and test capture only to verify your account and support salary account setup.</p></aside>
}
export function NativeKyc({userId,onComplete,onAvailability,onStep,children,transport=request,createGuide}:{userId:string,onComplete:()=>Promise<void>,onAvailability:(value:boolean)=>void,onStep?:(step:2|3)=>void,children:React.ReactNode,transport?:typeof request,createGuide?:CameraDetectorFactory}){
 const [availability,setAvailability]=useState<boolean>(),[reason,setReason]=useState(''),[state,setState]=useState('new'),[method,setMethod]=useState<'bvn'|'nin'>('bvn'),[number,setNumber]=useState(''),[consent,setConsent]=useState(false)
 const [testIdentities,setTestIdentities]=useState<{bvn:string,nin:string}|null>(null)
 const [autoCapture,setAutoCapture]=useState(true),[countdown,setCountdown]=useState<number|null>(null)
 const captureClaimed=useRef(false)
 const [step,setStep]=useState(2),[busy,setBusy]=useState(false),[camera,setCamera]=useState(false),[error,setError]=useState('')
 useEffect(()=>{onStep?.(step===3?3:2)},[step,onStep])
 const stream=useRef<MediaStream|null>(null),video=useRef<HTMLVideoElement>(null),alive=useRef(true),working=useRef(false)
 const guide=useCameraGuidance(camera,video,createGuide)
 function stop(){setCountdown(null);stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;setCamera(false)}
 async function status(){
  const r=await transport(userId,{action:'status'})
  if(!alive.current)return
  setAvailability(r.available===true);setReason(typeof r.reason==='string'?r.reason:'');onAvailability(r.available===true);setState(r.state??'new')
  const ids=r.sandboxTestIdentities
  setTestIdentities(r.available===true&&typeof ids?.bvn==='string'&&/^\d{11}$/.test(ids.bvn)&&typeof ids?.nin==='string'&&/^\d{11}$/.test(ids.nin)?{bvn:ids.bvn,nin:ids.nin}:null)
  if(r.state==='complete')await onComplete()
 }
 useEffect(()=>{alive.current=true;void status().catch(()=>{if(alive.current)setError('Unable to check verification availability. Refresh.')})
 return()=>{alive.current=false;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null}},[userId])
 async function openCamera(){
  if(working.current)return
  working.current=true;captureClaimed.current=false;setBusy(true);setError('')
  try{
   const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false})
   if(!alive.current){media.getTracks().forEach(t=>t.stop());return}
   stream.current=media;setCamera(true)
  }catch{if(alive.current)setError('Camera access was not available. Allow camera access and retry.')}
  finally{working.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{if(camera&&video.current&&stream.current){video.current.srcObject=stream.current;void video.current.play().catch(()=>setError('Camera could not start.'))}},[camera])
 async function submit(automatic=false){
  if(!alive.current||captureClaimed.current||working.current||!camera||!stream.current?.getVideoTracks().some(t=>t.readyState==='live')||!guide.canCapture()||!video.current?.videoWidth||!consent||!/^\d{11}$/.test(number))return
  if(automatic&&(!autoCapture||guide.automaticReadySince()===null))return
  captureClaimed.current=true;working.current=true
  const v=video.current,canvas=document.createElement('canvas'),scale=Math.min(1,640/Math.max(v.videoWidth,v.videoHeight));canvas.width=Math.round(v.videoWidth*scale);canvas.height=Math.round(v.videoHeight*scale)
  const context=canvas.getContext('2d');if(!context){working.current=false;setError('Capture unavailable.');stop();return}
  let image:string
  try{context.drawImage(v,0,0,canvas.width,canvas.height);image=canvas.toDataURL('image/jpeg',0.8).split(',')[1];if(!image)throw Error('Capture unavailable.')}
  catch{working.current=false;stop();setError('Capture unavailable. Enable camera and try again.');return}
  finally{canvas.width=0;canvas.height=0}
  stop();setBusy(true);setError('')
  try{const result=await transport(userId,{action:'verify',method,number,image,consent:true});if(result.state!=='complete')throw Error('Verification outcome unavailable. Refresh.');setNumber('');setConsent(false);setState('complete');await onComplete()}
  catch(e){setNumber('');setConsent(false);setStep(2);setError(e instanceof Error?e.message:'Verification unavailable.');await status().catch(()=>{});await onComplete().catch(()=>{})}
  finally{working.current=false;if(alive.current)setBusy(false)}
 }
 // An uninterrupted two-second ready period, after the user explicitly enables the camera.
 const latestSubmit=useRef(submit)
 useEffect(()=>{latestSubmit.current=submit})
 useEffect(()=>{
  setCountdown(null)
  if(!camera||!autoCapture||busy||!consent||step!==3||guide.code!=='ready')return
  const began=performance.now()
  const timer=setInterval(()=>{
   const ready=guide.automaticReadySince()
   if(ready===null||captureClaimed.current||working.current||!stream.current){setCountdown(null);return}
   const remaining=2000-(performance.now()-Math.max(began,ready))
   if(remaining>0){setCountdown(Math.ceil(remaining/1000));return}
   setCountdown(null);void latestSubmit.current(true)
  },100)
  return()=>clearInterval(timer)
 },[camera,autoCapture,busy,consent,step,guide.code])
 async function recover(){
  if(working.current)return
  working.current=true;setBusy(true);setError('')
  try{const result=await transport(userId,{action:'recover'});if(result.state!=='complete')throw Error('Recovery outcome unavailable. Refresh.');setState('complete');await onComplete()}catch(e){setError(e instanceof Error?e.message:'Recovery unavailable.')}
  finally{working.current=false;if(alive.current)setBusy(false)}
 }
 if(availability===false)return <div className="native-kyc"><h3>In-app identity verification</h3>{reason==='hosted_review'?<p role="status">Your earlier verification attempt is preserved. Contact the assessment operator for account review before starting native verification. No external verification session will open.</p>:reason==='hosted_existing'?<><p role="status">An earlier hosted verification attempt is saved. Check its status; moving to in-app verification requires account review.</p>{children}</>:<><p role="status">In-app verification is currently unavailable in this sandbox. Your account remains unverified. No external verification session will be opened.</p><button type="button" onClick={()=>{setAvailability(undefined);setError('');void status().catch(()=>setError('Verification unavailable.'))}}>Retry availability</button></>}</div>
 if(availability===undefined)return <><p role="status">{error||'Checking verification options…'}</p>{error&&<button onClick={()=>{setError('');void status().catch(()=>setError('Verification unavailable.'))}}>Retry</button>}</>
 return <div className="native-kyc">
 <p className="kyc-sandbox-note">Sandbox assessment only. Use Dojah test identities and a consented test capture. Never enter real identity documents.</p>
 {state==='verified'?<><h3>Identity verified</h3><p>Recover the original salary account without creating another wallet.</p><button disabled={busy} onClick={recover}>Recover salary account</button></>:state==='complete'?<p role="status">Salary account ready. Refreshing…</p>:step===2?<form onSubmit={e=>{e.preventDefault();if(consent&&/^\d{11}$/.test(number)){setStep(3);setError('')}}}>
 <div className="kyc-form-heading"><h3>Identity verification · Step 2 of 3</h3><p>Provide government identification credentials for the supported verification region.</p></div><div className="kyc-region-options"><div className="kyc-region" data-selected="true"><strong>Nigeria identity</strong><small>BVN · NIN</small><span aria-hidden="true">●</span></div><div className="kyc-region" aria-disabled="true"><strong>International ID</strong><small>Not available in this sandbox</small></div></div><fieldset className="kyc-methods" disabled={busy}><legend>Select identity verification method</legend>{(['bvn','nin'] as const).map(x=><label key={x}><input type="radio" name="native-method" checked={method===x} onChange={()=>{setMethod(x);setNumber('')}}/>{x.toUpperCase()}</label>)}</fieldset>
 <label className="kyc-number-field">{method.toUpperCase()} test number<input autoComplete="off" inputMode="numeric" pattern="[0-9]{11}" maxLength={11} required value={number} onChange={e=>setNumber(e.target.value.replace(/\D/g,''))}/></label>
 {testIdentities&&<div className="kyc-test-identity"><div><strong>Sandbox test identity</strong><small>Use Dojah’s documented test {method.toUpperCase()} instead of real identity data.</small></div><button type="button" disabled={busy} onClick={()=>{setNumber(testIdentities[method]);setConsent(false);setError('')}}>Use sandbox test {method.toUpperCase()}</button></div>}
 <label className="kyc-consent"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/> I consent to sending the test identity and camera capture to Dojah for verification.</label>
 <button className="button kyc-continue" disabled={busy||!consent||number.length!==11}>Continue to biometrics</button></form>:<>
 <div className="kyc-form-heading"><h3>Biometrics / Liveness · Step 3 of 3</h3><p>Follow the live positioning tips. Keep your face inside the oval in even lighting. With automatic capture enabled, your image is captured and sent to Dojah after you hold the correct position for two seconds. You can turn it off or stop the camera at any time before capture.</p></div>
 <label className="kyc-auto-capture"><input type="checkbox" checked={autoCapture} disabled={busy} onChange={e=>{setAutoCapture(e.target.checked);setCountdown(null)}}/> Automatically capture and verify when ready</label>
 {camera?<><div className="native-camera" data-guidance={guide.code}><video ref={video} autoPlay muted playsInline aria-label="Camera preview"/>{countdown!==null&&<span className="kyc-capture-countdown" aria-hidden="true">{countdown}</span>}</div><div className="camera-guidance" data-guidance={guide.code} role="status" aria-live="polite" aria-atomic="true"><span aria-hidden="true">{guide.code==='ready'?'✓':guide.code==='loading'?'…':'◎'}</span><div><strong>{countdown!==null&&guide.code==='ready'?'Hold still — capturing in '+countdown:guidanceMessages[guide.code]}</strong><small>{guide.code==='unavailable'?'Manual positioning only; provider verification still required.':'Live capture guidance · not identity approval'}</small></div></div><button className="button" disabled={busy||!['ready','unavailable'].includes(guide.code)} onClick={()=>void submit()}>Capture and verify</button><button disabled={busy} onClick={stop}>Stop camera</button></>:<button className="button" disabled={busy} onClick={openCamera}>Enable camera</button>}
 <button className="kyc-back" disabled={busy} onClick={()=>{stop();setStep(2)}}>Back</button></>}
 {busy&&<p role="status">Processing verification…</p>}{error&&<p role="alert">{error}</p>}</div>
}
