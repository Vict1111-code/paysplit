import React,{useEffect,useRef,useState} from 'react'
import {client} from './client'
import {Finance} from './Finance'
import {money} from '../shared/plan.ts'
import {setupIncome,setupReview,setupRevision,type SetupSnapshot} from '../shared/salary-setup.ts'
import {nextPayday} from '../shared/payday.ts'
import './salary-setup.css'
type Mode='legacy'|'wallet'
type Editor='wallet'|'beneficiary'|'rules'
export type SetupPort={read:()=>Promise<SetupSnapshot>,saveIncome:(income:ReturnType<typeof setupIncome>)=>Promise<void>}
function setupPort(owner:string):SetupPort{
 async function db(){
  const {data:{session}}=await client!.auth.getSession()
  if(!session||session.user.id!==owner)throw Error('Sign in again.')
  return client!
 }
 return {async read(){
  const c=await db()
  const [p,d,r]=await Promise.all([c.from('profiles').select('expected_kobo,payday').eq('user_id',owner).single(),c.from('destinations').select('*',{count:'exact'}).eq('user_id',owner).order('id').limit(201),c.from('split_rules').select('*',{count:'exact'}).eq('user_id',owner).order('destination_id').limit(201)])
  if(p.error||d.error||r.error||!p.data||!d.data||!r.data||d.data.length>200||r.data.length>200||d.count!==d.data.length||r.count!==r.data.length)throw Error('Complete saved plan unavailable. Retry.')
  return {salary:p.data.expected_kobo,payday:p.data.payday,destinations:d.data,rules:r.data}
 },async saveIncome(income){
  const c=await db(),r=await c.from('profiles').update(income).eq('user_id',owner).select('expected_kobo,payday').single()
  if(r.error||r.data?.expected_kobo!==income.expected_kobo||r.data?.payday!==income.payday)throw Error('Could not confirm saved income. Check active rules and retry.')
 }}
}
const steps=[{name:'Income',sub:'Salary info',icon:'₦'},{name:'Wallets',sub:'Savings pocket',icon:'▤'},{name:'Recipients',sub:'Beneficiary',icon:'♙'},{name:'Rules',sub:'Split strategy',icon:'≡'}]
export function SalarySetup({userId,mode,onClose,onFinish,port,renderEditor}:{userId:string,mode:Mode,onClose:()=>void,onFinish:()=>void,port?:SetupPort,renderEditor?:(kind:Editor)=>React.ReactNode}){
 const io=useRef(port??setupPort(userId)).current
 const [step,setStep]=useState(0),[snapshot,setSnapshot]=useState<SetupSnapshot>(),[salary,setSalary]=useState(''),[day,setDay]=useState('')
 const [review,setReview]=useState<SetupSnapshot>(),[busy,setBusy]=useState(true),[error,setError]=useState('')
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false),alive=useRef(true)
 useEffect(()=>{
  alive.current=true;const node=dialog.current!;node.showModal()
  void reload(true)
  return()=>{alive.current=false;node.close()}
 },[])
 async function reload(initial=false){
  if(lock.current)return
  lock.current=true;setBusy(true);setError('')
  try{const s=await io.read();if(!alive.current)return;setSnapshot(s);if(initial){setSalary(s.salary===null?'':String(s.salary/100));setDay(s.payday===null?'':String(s.payday))}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Unable to load setup.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function saveIncome(e:React.FormEvent){
  e.preventDefault()
  if(lock.current)return
  lock.current=true;setBusy(true);setError('')
  try{const input=setupIncome(salary,day);await io.saveIncome(input);const s=await io.read();if(s.salary!==input.expected_kobo||s.payday!==input.payday)throw Error('Income changed. Review saved values before continuing.');if(alive.current){setSnapshot(s);setStep(1)}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not save income.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function next(){
  if(lock.current)return
  lock.current=true;setBusy(true);setError('')
  try{const s=await io.read();if(!alive.current)return;setSnapshot(s);if(step<3)setStep(step+1);else{setupReview(s);setReview(s)}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:'Unable to load saved plan.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function finish(){
  if(lock.current||!review)return
  lock.current=true;setBusy(true);setError('')
  try{const latest=await io.read();if(!alive.current)return;const result=setupReview(latest)
   if(setupRevision(latest)!==setupRevision(review)){setSnapshot(latest);setReview(latest);setError('Saved plan changed. Review the new allocation before confirming.');return}
   if(!result.valid||result.activeCount===0)throw Error('Activate at least one valid split rule before completing setup.')
   onFinish()
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Could not confirm setup.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const result=review?setupReview(review):null
 const kind:Editor=step===1?'wallet':step===2?'beneficiary':'rules'
 return <dialog ref={dialog} className="salary-setup" aria-labelledby="salary-setup-title" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
  <header className="salary-setup-header"><button type="button" className="setup-close" aria-label="Close salary setup" disabled={busy} onClick={onClose}>×</button><h2 id="salary-setup-title">Configure your Salary Partitions</h2><p>Complete four steps to configure automated payroll distribution.</p></header>
  <ol className="setup-steps">{steps.map((item,i)=><li key={item.name} aria-current={i===step?'step':undefined} data-done={i<step}><span aria-hidden="true">{i<step?'✓':item.icon}</span><strong>{item.name}</strong><small>{item.sub}</small></li>)}</ol>
  <p className="setup-note">Each saved change is retained if you leave. This setup does not transfer money; active rules can run on future eligible salary.</p>
  {error&&<p role="alert">{error}</p>}
  {!snapshot?<><p role="status">{busy?'Loading saved configuration…':'Saved configuration unavailable.'}</p>{!busy&&<button onClick={()=>reload(true)}>Retry</button>}</>:review&&result?<>
   <h3>Review your saved salary plan</h3><div className="setup-summary"><p>Expected monthly salary <strong>{money(review.salary!)}</strong></p><p>Next estimated payday <strong>{nextPayday(review.payday!).toLocaleDateString('en-NG',{timeZone:'UTC',dateStyle:'medium'})}</strong></p></div>
   {result.lines.map(a=><div key={a.id} className="setup-line"><span>#{a.priority} · {a.destination}</span><strong>{a.status==='planned'?money(a.amount):'Cannot allocate'}</strong></div>)}
   <p>Estimated remainder <strong>{money(result.remaining)}</strong></p>
   {result.draftCount>0&&<p>{result.draftCount} draft rule(s) excluded from active allocation.</p>}
   {result.hasBeneficiaries&&<p>Estimate excludes unverified transfer fees. Beneficiary execution remains held until fee policy is confirmed.</p>}
   {!result.valid&&<p role="alert">Active rules exceed the expected salary or contain an invalid allocation.</p>}
   {!result.activeCount&&<p>Activate a split rule to complete setup, or close and finish later.</p>}
   <footer><button disabled={busy} onClick={()=>setReview(undefined)}>Go back</button><button className="button" disabled={busy||!result.valid||!result.activeCount} onClick={finish}>Complete setup &amp; launch dashboard</button></footer>
  </>:step===0?<form onSubmit={saveIncome}><h3>Salary Income Source</h3><p>Use your dedicated salary account. Expected income is a planning estimate, not a deposit.</p><label>Expected salary amount (₦)<input inputMode="decimal" required value={salary} onChange={e=>setSalary(e.target.value)}/></label><label>Expected payday of month<select required value={day} onChange={e=>setDay(e.target.value)}><option value="">Choose day</option>{Array.from({length:31},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select></label><p>Months without that day use their final day.</p><footer><button type="button" disabled={busy} onClick={onClose}>Skip for now</button><button className="button" disabled={busy}>Save and next</button></footer></form>:<>
   <h3>{step===1?'Create your wallets':step===2?'Add verified recipients':'Create your split rules'}</h3>
   <p>{step===1?'Create savings destinations and optional targets.':step===2?'Optional: resolve a bank account before saving.':'Review and activate each rule individually. Existing active rules are included in the final estimate.'}</p>
   {renderEditor?renderEditor(kind):<Finance key={kind} userId={userId} initial={kind} accountingMode={mode} showRules={()=>{}} setup/>}
   <footer><button disabled={busy} onClick={()=>setStep(step-1)}>Go back</button><button className="button" disabled={busy} onClick={next}>{step===3?'Review saved plan':'Next'}</button></footer>
  </>}
 </dialog>
}
