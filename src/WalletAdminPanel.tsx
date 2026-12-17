import React,{useRef,useState} from 'react'
import {hundredths,money} from '../shared/plan.ts'
import {walletAdminMessage,type WalletAdminView,type WalletPrepare,type WalletCancellationReason} from '../shared/wallet-admin.ts'
type Request=<T>(operation:string,target?:string,payload?:object)=>Promise<T>
export function WalletAdminPanel({owner,request,simulation=false,onCredit}:{owner:string,request:Request,simulation?:boolean,onCredit?:()=>Promise<void>}){
 const [view,setView]=useState<WalletAdminView>()
 const [draft,setDraft]=useState<WalletPrepare>()
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const [submitting,setSubmitting]=useState(false)
 const [cancelling,setCancelling]=useState(false)
 const [reason,setReason]=useState<WalletCancellationReason>('stale_review')
 const guard=useRef(false)
 const [needsRefresh,setNeedsRefresh]=useState(false)
 const [testDraft,setTestDraft]=useState<{id:string,amount:number}>()
 const [testReviewed,setTestReviewed]=useState(false)
 async function run(fn:()=>Promise<void>){
  if(guard.current)return
  guard.current=true;setBusy(true);setMessage('')
  try{await fn()}catch{setMessage('Request unavailable or review changed. Refresh the wallet status before retrying.')}
  finally{guard.current=false;setBusy(false)}
 }
 async function refresh(){
  const next=await request<WalletAdminView>('wallet_review',owner)
  setView(next);setCancelling(false);setSubmitting(false)
  // Retain the original ID after an uncertain preparation if a fresh review
  // still has no request and the reviewed identity is unchanged.
  if(!needsRefresh||next.state!=='review_only'||next.funding_request||
   next.review_revision!==draft?.revision||next.wallet_id!==draft?.wallet)setDraft(undefined)
  setNeedsRefresh(false)
 }
 if(simulation)return <section className="panel">
  <h2>Wallet salary funding</h2><p>Assessment mode · test funds only. No money is sent to a bank or provider.</p>
  <button disabled={busy} onClick={()=>void run(async()=>{const r=await request<{state:string}>('simulation_summary',owner);if(r.state!=='ready')throw Error();setTestReviewed(true);await onCredit?.()})}>{testReviewed?'Refresh wallet review':'Review wallet account'}</button>
  {message&&<p role="status">{message}</p>}
  {testReviewed&&(testDraft?<div><p>Confirm simulated salary credit of {money(testDraft.amount)}.</p><p>Request ID · {testDraft.id}</p>
   <button className="button" disabled={busy} onClick={()=>void run(async()=>{const r=await request<{state:string,id:string}>('simulation_credit',owner,{...testDraft,confirm:true});if(r.state!=='credited'||r.id!==testDraft.id)throw Error();setTestDraft(undefined);setMessage('Simulated salary credited.');try{await onCredit?.()}catch{setMessage('Simulated salary credited. Refresh wallet review to load updated balances.')}})}>Confirm simulated credit</button>
   <button disabled={busy} onClick={()=>{setTestDraft(undefined);setTestReviewed(false)}}>Close review</button></div>:<form onSubmit={e=>{e.preventDefault();if(guard.current)return;try{setTestDraft({id:crypto.randomUUID(),amount:hundredths(String(new FormData(e.currentTarget).get('amount')))});setMessage('')}catch{setMessage('Enter a valid positive naira amount.')}}}><label>Salary amount (₦)<input name="amount" inputMode="decimal" required disabled={busy}/></label><button className="button" disabled={busy}>Review amount</button></form>)}
 </section>
 const ready=view?.state==='review_only'?view:undefined
 return <section className="panel">
  <h2>Wallet salary funding (staged)</h2>
  <p>Review a wallet and prepare an immutable sandbox request. Submission is available only when explicitly enabled and reconciled.</p>
  <button disabled={busy} onClick={()=>void run(refresh)}>{view?'Refresh wallet review':'Review wallet account'}</button>
  {message&&<p role="status">{message}</p>}
  {view?.state==='disabled'&&<p>Wallet administration is disabled.</p>}
  {view?.state==='held'&&<p>Wallet review unavailable for this accounting mode or customer.</p>}
  {ready&&<>
   <p>Wallet reference · {ready.wallet_reference}</p>
   {ready.banks.map(b=><p key={b.bank_code+'-'+b.suffix}>{b.bank} · •••• {b.suffix}</p>)}
   <h3>Reviewed active rules</h3>
   {!ready.rules.length&&<p>No active rules.</p>}
   {ready.rules.map(r=><p key={r.id}>#{r.priority} {r.name} → {r.destination} · {r.kind==='fixed'?money(r.amount):r.amount/100+'%'} · {r.destination_kind}</p>)}
   {ready.rules.some(r=>r.destination_kind==='beneficiary')&&<p>External beneficiary allocation is held pending verified fees.</p>}
   <h3>Funding status</h3>
   {!ready.submission_enabled&&<p role="status">Preparation only. Submitting credits and moving money are disabled.</p>}
   {ready.funding_cycle&&<p>Current funding cycle · {ready.funding_cycle.slice(0,7)} (WAT)</p>}<p>{walletAdminMessage(ready.funding_request)}</p>
   {ready.funding_request&&<p>Request {ready.funding_request.id} · {money(ready.funding_request.amount)} · {ready.funding_request.state}{ready.funding_request.cycle&&' · Cycle '+ready.funding_request.cycle.slice(0,7)}</p>}
   {ready.funding_request?.state==='ready'&&ready.funding_request.can_cancel&&!submitting&&(
    cancelling?<div>
     <p>Cancel this unclaimed funding request? The original record remains in the audit history. No refund or transfer occurs.</p>
     <label>Cancellation reason<select value={reason} disabled={busy||needsRefresh} onChange={e=>setReason(e.target.value as WalletCancellationReason)}>
      <option value="stale_review">Outdated wallet review</option><option value="admin_withdrawal">Administrator withdrawal</option>
     </select></label>
     {needsRefresh&&<p role="alert">Refresh wallet status before retrying cancellation.</p>}
     <button disabled={busy||needsRefresh} onClick={()=>void run(async()=>{
      const id=ready.funding_request!.id
      setNeedsRefresh(true)
      const result=await request<{state:string,id?:string}>('wallet_cancel',owner,{id,reason})
      if(result.state!=='cancelled'||result.id!==id)throw Error('Unmatched cancellation')
      const next=await request<WalletAdminView>('wallet_review',owner)
      if(next.state!=='review_only'||next.funding_request?.id===id)throw Error('Cancellation status unavailable')
      setView(next);setDraft(undefined);setCancelling(false);setNeedsRefresh(false)
      setMessage('Unclaimed request cancelled. No funds moved.')
     })}>Confirm cancellation</button>
     <button disabled={busy||needsRefresh} onClick={()=>setCancelling(false)}>Keep request</button>
    </div>:<button disabled={busy||needsRefresh} onClick={()=>{setReason('stale_review');setCancelling(true)}}>Cancel prepared request</button>
   )}
   {ready.submission_enabled&&ready.funding_request?.state==='ready'&&ready.funding_request.can_submit&&!cancelling&&(
    submitting?<div>
     <p>Confirm sandbox submission of {money(ready.funding_request.amount)} for {ready.wallet_reference} · {ready.funding_request.cycle}. A provider credit may occur. This does not confirm ledger posting.</p>
     {needsRefresh&&<p role="alert">Refresh authoritative status. Do not retry an unresolved submission.</p>}
     <button disabled={busy||needsRefresh} onClick={()=>void run(async()=>{
      const q={id:ready.funding_request!.id,wallet:ready.wallet_id,revision:ready.review_revision,amount:ready.funding_request!.amount,cycle:ready.funding_request!.cycle,confirm:true}
      setNeedsRefresh(true)
      const result=await request<{state:string,id?:string}>('wallet_submit',owner,q)
      if(result.id!==q.id||!['confirmed','unconfirmed'].includes(result.state))throw Error('Submission outcome unavailable')
      const next=await request<WalletAdminView>('wallet_review',owner)
      if(next.state!=='review_only'||next.funding_request?.id!==q.id||next.funding_request.state==='ready')throw Error('Submission status unavailable')
      setView(next);setSubmitting(false);setNeedsRefresh(false)
      setMessage('Submission status refreshed. Ledger posting requires verified statement evidence.')
     })}>Confirm sandbox submission</button>
     <button disabled={busy||needsRefresh} onClick={()=>setSubmitting(false)}>Keep prepared request</button>
    </div>:<button disabled={busy||needsRefresh} onClick={()=>setSubmitting(true)}>Review sandbox submission</button>
   )}
   {!ready.funding_request&&(draft?<div>
    <p>Confirm preparation of {money(draft.amount)} for {ready.wallet_reference}. This does not move funds.</p>
    <p>Request ID · {draft.id}</p>
    {needsRefresh&&<p role="alert">Refresh wallet status before retrying this request.</p>}
    <button className="button" disabled={busy||needsRefresh} onClick={()=>void run(async()=>{
     setNeedsRefresh(true)
     const result=await request<{state:string,id?:string}>('wallet_prepare',owner,draft)
     if(result.id!==draft.id||!['ready','submitting','confirmed'].includes(result.state))throw Error('Preparation not confirmed')
     const next=await request<WalletAdminView>('wallet_review',owner)
     if(next.state!=='review_only'||next.funding_request?.id!==draft.id)throw Error('Preparation status unavailable')
     setView(next);setDraft(undefined);setNeedsRefresh(false)
     setMessage('Preparation recorded. No payment was submitted.')
    })}>Confirm preparation</button>
    <button disabled={busy||needsRefresh} onClick={()=>setDraft(undefined)}>Cancel review</button>
   </div>:<form onSubmit={e=>{
    e.preventDefault();if(guard.current)return
    try{const amount=hundredths(String(new FormData(e.currentTarget).get('amount')))
     setDraft({id:crypto.randomUUID(),wallet:ready.wallet_id,revision:ready.review_revision,amount});setMessage('')
    }catch{setMessage('Enter a valid positive naira amount.')}
   }}><label>Salary amount (₦)<input name="amount" inputMode="decimal" required disabled={busy}/></label>
   <button disabled={busy} className="button">Review amount</button></form>)}
  </>}
 </section>
}
