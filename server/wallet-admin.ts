import type {SupabaseClient} from '@supabase/supabase-js'
import {walletAdminInput,walletAdminEnabled} from '../shared/wallet-admin.ts'
// Called only after the bearer token is verified. RPCs recheck the admin session.
export async function walletAdminOperation(db:SupabaseClient,actor:string,session:string,operation:unknown,target:unknown,payload:unknown,env:Record<string,string|undefined>=process.env){
 let input:ReturnType<typeof walletAdminInput>
 try{input=walletAdminInput(operation,target,payload)}catch{return {status:400,body:{state:'invalid'}}}
 if(!walletAdminEnabled(env))return {status:200,body:{state:'disabled'}}
 const args={actor_id:actor,session_key:session,owner_id:input.owner}
 if(input.operation==='wallet_review'){
  const r=await db.rpc('review_wallet_funding',args)
  if(r.error||!r.data)throw Error('Wallet review unavailable')
  if(r.data.state==='denied')return {status:403,body:{state:'denied'}}
  if(r.data.state==='held')return {status:200,body:{state:'held'}}
  if(r.data.state!=='review_only'||r.data.customer!==input.owner||r.data.funding_enabled!==false)throw Error('Invalid review')
  // SQL projection is intentionally masked; never forward raw table records.
  return {status:200,body:r.data}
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
