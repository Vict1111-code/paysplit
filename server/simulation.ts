import type {SupabaseClient} from '@supabase/supabase-js'
import {assertNativeSandboxTarget} from './native-sandbox-target.js'
import type {Config} from './providers.js'
export const simulationUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export function simulationEnabled(env:Config){
 if(env.PAYSPLIT_ASSESSMENT_SIMULATION!=='true'||env.VERCEL_ENV!=='production'||env.PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT!=='true')return false
 try{assertNativeSandboxTarget(env);return true}catch{return false}
}
export function simulationSession(token:string,owner:string){
 try{const parts=token.split('.');if(parts.length!==3)return null
 const c=JSON.parse(Buffer.from(parts[1],'base64url').toString())
 return c.sub===owner&&simulationUuid(c.session_id)?c.session_id:null
 }catch{return null}
}
export async function simulationRpc(db:SupabaseClient,name:string,args?:object){
 const result=await db.rpc(name,args)
 if(result.error||!result.data||typeof result.data.state!=='string')throw Error('Simulation unavailable')
 const state=result.data.state
 return {status:state==='denied'?403:state==='invalid'?400:['held','conflict','review-changed'].includes(state)?409:200,body:result.data}
}
export async function simulationAdmin(db:SupabaseClient,actor:string,session:string,owner:unknown,operation:string,payload:Record<string,unknown>,env:Config){
 if(!simulationEnabled(env))return {status:200,body:{state:'disabled'}}
 if(!simulationUuid(owner))return {status:400,body:{state:'invalid'}}
 const credit=operation==='simulation_credit'
 if(credit&&(!simulationUuid(payload.id)||typeof payload.amount!=='number'||!Number.isSafeInteger(payload.amount)||payload.amount<1||payload.amount>999999999999||payload.confirm!==true))return {status:400,body:{state:'invalid'}}
 if(!credit&&operation!=='simulation_summary')return {status:400,body:{state:'invalid'}}
 return simulationRpc(db,'simulation_admin',{actor_id:actor,session_key:session,owner_id:owner,operation:credit?'credit':'summary',request_id:credit?payload.id:null,amount_kobo:credit?payload.amount:null})
}
export async function simulationCustomer(db:SupabaseClient,actor:string,token:string,body:Record<string,unknown>,env:Config){
 if(!simulationEnabled(env))return {status:200,body:{state:'disabled'}}
 const session=simulationSession(token,actor)
 if(!session)return {status:401,body:{state:'denied'}}
 const op=body.action==='simulation-summary'?'summary':body.action==='simulation-review'?'review':body.action==='simulation-run'?'run':null
 if(!op||op!=='summary'&&!simulationUuid(body.credit)||op==='run'&&(body.confirm!==true||typeof body.revision!=='string'||!/^[a-f0-9]{32}$/.test(body.revision)))return {status:400,body:{state:'invalid'}}
 return simulationRpc(db,'simulation_customer',{actor_id:actor,session_key:session,operation:op,payment_id:op==='summary'?null:body.credit,reviewed:op==='run'?body.revision:null})
}
