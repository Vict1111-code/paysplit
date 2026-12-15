import React,{useEffect,useRef,useState} from 'react'
import {client} from './client'
async function request(userId:string,body:object){
 const {data:{session}}=await client!.auth.getSession()
 if(!session||session.user.id!==userId)throw Error('Sign in again.')
 const r=await fetch('/api/kyc',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)})
 const v=await r.json()
 if(!r.ok)throw Error(typeof v.message==='string'?v.message:'Verification unavailable.')
 return v
}
export function NativeKyc({userId,onComplete,onAvailability,children,transport=request}:{userId:string,onComplete:()=>Promise<void>,onAvailability:(value:boolean)=>void,children:React.ReactNode,transport?:typeof request}){
 const [availability,setAvailability]=useState<boolean>(),[reason,setReason]=useState(''),[state,setState]=useState('new'),[method,setMethod]=useState('bvn'),[number,setNumber]=useState(''),[consent,setConsent]=useState(false)
 const [step,setStep]=useState(2),[busy,setBusy]=useState(false),[camera,setCamera]=useState(false),[error,setError]=useState('')
 const stream=useRef<MediaStream|null>(null),video=useRef<HTMLVideoElement>(null),alive=useRef(true),working=useRef(false)
 function stop(){stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;setCamera(false)}
 async function status(){
  const r=await transport(userId,{action:'status'})
  if(!alive.current)return
  setAvailability(r.available===true);setReason(typeof r.reason==='string'?r.reason:'');onAvailability(r.available===true);setState(r.state??'new')
  if(r.state==='complete')await onComplete()
 }
 useEffect(()=>{alive.current=true;void status().catch(()=>{if(alive.current)setError('Unable to check verification availability. Refresh.')})
 return()=>{alive.current=false;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null}},[userId])
 async function openCamera(){
  if(working.current)return
  working.current=true;setBusy(true);setError('')
  try{
   const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false})
   if(!alive.current){media.getTracks().forEach(t=>t.stop());return}
   stream.current=media;setCamera(true)
  }catch{if(alive.current)setError('Camera access was not available. Allow camera access and retry.')}
  finally{working.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{if(camera&&video.current&&stream.current){video.current.srcObject=stream.current;void video.current.play().catch(()=>setError('Camera could not start.'))}},[camera])
 async function submit(){
  if(working.current||!video.current?.videoWidth||!consent||!/^\d{11}$/.test(number))return
  const v=video.current,canvas=document.createElement('canvas'),scale=Math.min(1,640/Math.max(v.videoWidth,v.videoHeight));canvas.width=Math.round(v.videoWidth*scale);canvas.height=Math.round(v.videoHeight*scale)
  const context=canvas.getContext('2d');if(!context){setError('Capture unavailable.');stop();return}
  context.drawImage(v,0,0,canvas.width,canvas.height)
  const image=canvas.toDataURL('image/jpeg',0.8).split(',')[1];canvas.width=0;canvas.height=0
  stop();working.current=true;setBusy(true);setError('')
  try{const result=await transport(userId,{action:'verify',method,number,image,consent:true});if(result.state!=='complete')throw Error('Verification outcome unavailable. Refresh.');setNumber('');setConsent(false);setState('complete');await onComplete()}
  catch(e){setNumber('');setConsent(false);setStep(2);setError(e instanceof Error?e.message:'Verification unavailable.');await status().catch(()=>{});await onComplete().catch(()=>{})}
  finally{working.current=false;if(alive.current)setBusy(false)}
 }
 async function recover(){
  if(working.current)return
  working.current=true;setBusy(true);setError('')
  try{const result=await transport(userId,{action:'recover'});if(result.state!=='complete')throw Error('Recovery outcome unavailable. Refresh.');setState('complete');await onComplete()}catch(e){setError(e instanceof Error?e.message:'Recovery unavailable.')}
  finally{working.current=false;if(alive.current)setBusy(false)}
 }
 if(availability===false)return <div className="native-kyc"><h3>In-app identity verification</h3>{reason==='hosted_existing'?<><p role="status">An earlier hosted verification attempt is saved. Check its status; moving to in-app verification requires account review.</p>{children}</>:<><p role="status">In-app verification is currently unavailable in this sandbox. Your account remains unverified. No external verification session will be opened.</p><button type="button" onClick={()=>{setAvailability(undefined);setError('');void status().catch(()=>setError('Verification unavailable.'))}}>Retry availability</button></>}</div>
 if(availability===undefined)return <><p role="status">{error||'Checking verification options…'}</p>{error&&<button onClick={()=>{setError('');void status().catch(()=>setError('Verification unavailable.'))}}>Retry</button>}</>
 return <div className="native-kyc">
 <p>Sandbox assessment only. Use Dojah test identities and a consented test capture. Never enter real identity documents.</p>
 {state==='verified'?<><h3>Identity verified</h3><p>Recover the original salary account without creating another wallet.</p><button disabled={busy} onClick={recover}>Recover salary account</button></>:state==='complete'?<p role="status">Salary account ready. Refreshing…</p>:step===2?<form onSubmit={e=>{e.preventDefault();if(consent&&/^\d{11}$/.test(number)){setStep(3);setError('')}}}>
 <h3>Identity verification · Step 2 of 3</h3><fieldset disabled={busy}><legend>Choose ID type</legend>{['bvn','nin'].map(x=><label key={x}><input type="radio" name="native-method" checked={method===x} onChange={()=>{setMethod(x);setNumber('')}}/>{x.toUpperCase()}</label>)}</fieldset>
 <label>{method.toUpperCase()} test number<input autoComplete="off" inputMode="numeric" pattern="[0-9]{11}" maxLength={11} required value={number} onChange={e=>setNumber(e.target.value.replace(/\D/g,''))}/></label>
 <label><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/> I consent to sending the test identity and camera capture to Dojah for verification.</label>
 <button className="button" disabled={busy||!consent||number.length!==11}>Continue to biometrics</button></form>:<>
 <h3>Biometrics / Liveness · Step 3 of 3</h3><p>Position your face within the camera frame in good lighting. Dojah evaluates liveness and identity matching.</p>
 {camera?<><div className="native-camera"><video ref={video} autoPlay muted playsInline aria-label="Camera preview"/></div><button className="button" disabled={busy} onClick={submit}>Capture and verify</button><button disabled={busy} onClick={stop}>Stop camera</button></>:<button className="button" disabled={busy} onClick={openCamera}>Enable camera</button>}
 <button disabled={busy} onClick={()=>{stop();setStep(2)}}>Back</button></>}
 {busy&&<p role="status">Processing verification…</p>}{error&&<p role="alert">{error}</p>}</div>
}
