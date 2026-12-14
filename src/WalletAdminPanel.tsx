import React,{useRef,useState} from 'react'
import {hundredths,money} from '../shared/plan.ts'
import {walletAdminMessage,type WalletAdminView,type WalletPrepare} from '../shared/wallet-admin.ts'
type Request=<T>(operation:string,target?:string,payload?:object)=>Promise<T>
export function WalletAdminPanel({owner,request}:{owner:string,request:Request}){
 const [view,setView]=useState<WalletAdminView>()
 const [draft,setDraft]=useState<WalletPrepare>()
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
 const guard=useRef(false)
 async function run(fn:()=>Promise<void>){
  if(guard.current)return
  guard.current=true;setBusy(true);setMessage('')
  try{await fn()}catch{setMessage('Request unavailable or review changed. Refresh the wallet status before retrying.')}
  finally{guard.current=false;setBusy(false)}
 }
 async function refresh(){
  const next=await request<WalletAdminView>('wallet_review',owner)
  setView(next);setDraft(undefined)
 }
 const ready=view?.state==='review_only'?view:undefined
 return <section className="panel">
  <h2>Wallet salary funding (staged)</h2>
  <p>Review a wallet and prepare an immutable sandbox request. Payment submission is not available here.</p>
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
   <h3>Funding status</h3><p>{walletAdminMessage(ready.funding_request)}</p>
   {ready.funding_request&&<p>Request {ready.funding_request.id} · {money(ready.funding_request.amount)} · {ready.funding_request.state}</p>}
   {!ready.funding_request&&(draft?<div>
    <p>Confirm preparation of {money(draft.amount)} for {ready.wallet_reference}. This does not move funds.</p>
    <p>Request ID · {draft.id}</p>
    <button className="button" disabled={busy} onClick={()=>void run(async()=>{
     const result=await request<{state:string,id?:string}>('wallet_prepare',owner,draft)
     if(result.id!==draft.id||!['ready','submitting','confirmed'].includes(result.state))throw Error('Preparation not confirmed')
     await refresh()
     setMessage('Preparation recorded. No payment was submitted.')
    })}>Confirm preparation</button>
    <button disabled={busy} onClick={()=>setDraft(undefined)}>Cancel review</button>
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
