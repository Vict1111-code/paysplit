import {assessmentFundingPreparationAllowed,sandboxFinancialHold} from './sandbox-financial-hold.js'
import type {SupabaseClient} from '@supabase/supabase-js'
import {fundingConfiguration} from './wallet-funding.js'
import {walletAdminInput,walletAdminEnabled,type WalletSubmit} from '../shared/wallet-admin.js'
export type SubmitFunding=(db:SupabaseClient,actor:string,session:string,owner:string,confirmation:WalletSubmit,env:Record<string,string|undefined>)=>Promise<{state:string}>
function submissionEnabled(env:Record<string,string|undefined>){
 if(env.PAYSPLIT_WALLET_SUBMISSION!=='true'||env.PAYSPLIT_WALLET_ADMIN!=='true')return false
 try{return fundingConfiguration(env)!==null}catch{return false}
}
// Called only after the bearer token is verified. RPCs recheck the admin session.
export async function walletAdminOperation(db:SupabaseClient,actor:string,session:string,operation:unknown,target:unknown,payload:unknown,env:Record<string,string|undefined>=process.env,submitFunding?:SubmitFunding){
 let input:ReturnType<typeof walletAdminInput>
 try{input=walletAdminInput(operation,target,payload)}catch{return {status:400,body:{state:'invalid'}}}
 const hosted=sandboxFinancialHold(env)
 if(hosted&&!assessmentFundingPreparationAllowed(input.operation,env))return {status:503,body:{state:'disabled'}}
 if(!hosted&&!walletAdminEnabled(env))return {status:200,body:{state:'disabled'}}
 const args={actor_id:actor,session_key:session,owner_id:input.owner}
 if(input.operation==='wallet_review'){
  const r=await db.rpc('review_wallet_funding',args)
  if(r.error||!r.data)throw Error('Wallet review unavailable')
  if(r.data.state==='denied')return {status:403,body:{state:'denied'}}
  if(r.data.state==='held')return {status:200,body:{state:'held'}}
  if(r.data.state!=='review_only'||r.data.customer!==input.owner||r.data.funding_enabled!==false)throw Error('Invalid review')
  // SQL projection is intentionally masked; never forward raw table records.
  return {status:200,body:{...r.data,submission_enabled:!hosted&&!!submitFunding&&submissionEnabled(env)}}
 }
 if(input.operation==='wallet_submit'){
  if(!submitFunding||!submissionEnabled(env))return {status:503,body:{state:'disabled'}}
  const q=input.submission
  // Reauthorize and bind the explicit confirmation before any provider read.
  const review=await db.rpc('review_wallet_funding',args)
  if(review.error||!review.data)throw Error('Submission review unavailable')
  if(review.data.state==='denied')return {status:403,body:{state:'denied'}}
  const active=review.data.funding_request
  if(review.data.state!=='review_only'||review.data.customer!==input.owner||review.data.wallet_id!==q.wallet||
   review.data.review_revision!==q.revision||review.data.funding_cycle!==q.cycle||
   active?.id!==q.id||active.amount!==q.amount||active.cycle!==q.cycle||active.state!=='ready'||active.can_submit!==true)
   return {status:409,body:{state:'held',id:q.id}}
  try{
   const result=await submitFunding(db,actor,session,input.owner,q,env)
   if(result.state==='confirmed')return {status:202,body:{state:'confirmed',id:q.id}}
   if(result.state==='not_claimed')return {status:409,body:{state:'held',id:q.id}}
   if(result.state==='disabled')return {status:503,body:{state:'disabled'}}
   return {status:202,body:{state:'unconfirmed',id:q.id}}
  }catch{return {status:202,body:{state:'unconfirmed',id:q.id}}}
 }
 if(input.operation==='wallet_cancel'){
  const q=input.cancellation
  const r=await db.rpc('cancel_reviewed_wallet_funding',{...args,request_id:q.id,reason:q.reason})
  if(r.error||!r.data)throw Error('Cancellation status unavailable; refresh')
  if(r.data.state==='denied')return {status:403,body:{state:'denied'}}
  if(r.data.state==='invalid')return {status:400,body:{state:'invalid'}}
  if(['held','conflict'].includes(r.data.state))return {status:409,body:{state:r.data.state}}
  if(r.data.state!=='cancelled'||r.data.id!==q.id||typeof r.data.replay!=='boolean')throw Error('Unmatched cancellation')
  return {status:200,body:{state:'cancelled',id:r.data.id,replay:r.data.replay}}
 }
 const q=input.request
 const r=await db.rpc('prepare_reviewed_wallet_funding',{...args,request_id:q.id,reviewed_wallet:q.wallet,reviewed_revision:q.revision,amount_kobo:q.amount})
 if(r.error||!r.data)throw Error('Funding preparation unavailable; refresh status')
 if(r.data.state==='denied')return {status:403,body:{state:'denied'}}
 if(['held','review_changed','conflict','cancelled'].includes(r.data.state))return {status:409,body:{state:r.data.state}}
 if(!['ready','submitting','confirmed'].includes(r.data.state)||r.data.id!==q.id||typeof r.data.replay!=='boolean')
 throw Error('Unmatched funding preparation')
 return {status:200,body:{state:r.data.state,id:r.data.id,replay:r.data.replay}}
}
