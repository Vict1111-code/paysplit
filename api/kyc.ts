import {sandboxFinancialHold} from '../server/sandbox-financial-hold.js'
import {assertNativeSandboxTarget} from '../server/native-sandbox-target.js'
import {createClient} from '@supabase/supabase-js'
import {accountingMode} from '../server/accounting-mode.js'
import {customKycEnabled,parseCustomKyc,verifyCustomIdentity} from '../server/custom-kyc.js'
import {completeFreshWallet,enrolledWalletOnboarding,walletOnboardingConfiguration} from '../server/wallet-onboarding.js'
import {serverSecret,ProviderError} from '../server/providers.js'
import {transition,type Row} from '../server/kyc-lifecycle.js'
const reply=(status:number,body:object={})=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
const custom=(ref:unknown)=>typeof ref==='string'&&ref.startsWith('custom_')
export default {async fetch(req:Request){
 if(req.method!=='POST')return reply(405)
 const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
 if(!token)return reply(401)
 try{
  const env=process.env
  const enabled=customKycEnabled(env)
  if(enabled){assertNativeSandboxTarget(env);if(!walletOnboardingConfiguration(env))return reply(503,{message:'Native verification is unavailable.'})}
  if(!env.VITE_SUPABASE_URL)return reply(503,{message:'Native verification is unavailable.'})
  const db=createClient(env.VITE_SUPABASE_URL,serverSecret(env),{auth:{persistSession:false,autoRefreshToken:false}})
  const {data:{user},error}=await db.auth.getUser(token)
  if(error||!user?.email_confirmed_at||!user.email)return reply(401)
  // Cap body before parsing; images are held in memory only.
  const reader=req.body?.getReader()
  if(!reader)return reply(400)
  const chunks:Uint8Array[]=[];let size=0
  for(;;){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>950000){await reader.cancel();return reply(413)}chunks.push(next.value)}
  let body
  try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return reply(400)}
  if(!['status','verify','recover'].includes(body?.action))return reply(400)
  const [profile,prior]=await Promise.all([db.from('profiles').select('country').eq('user_id',user.id).maybeSingle(),db.from('onboarding').select('*').eq('user_id',user.id).maybeSingle()])
  if(profile.error||prior.error)return reply(503)
  const row=prior.data
  // Never convert an existing hosted attempt into a new native attempt silently.
  const hosted=!!row&&!custom(row.provider_ref)&&['started','pending','verified'].includes(row.state)
  if(!enabled){
   if(body.action!=='status')return reply(503,{message:'In-app verification is not enabled.'})
   return reply(200,{available:false,reason:hosted?(sandboxFinancialHold(env)?'hosted_review':'hosted_existing'):'native_disabled'})
  }
  if(!walletOnboardingConfiguration(env))return reply(503,{message:'Native verification is unavailable.'})
  const mode=await accountingMode(db,user.id)
  if(mode==='wallet')return reply(200,{available:true,state:'complete'})
  const enrolled=mode==='frozen'&&await enrolledWalletOnboarding(db,user.id)
  const available=profile.data?.country==='NG'&&((mode==='legacy'&&!row)||(enrolled&&(!row||custom(row.provider_ref))))
  if(!available)return body.action==='status'?reply(200,{available:false,reason:hosted?(sandboxFinancialHold(env)?'hosted_review':'hosted_existing'):'native_held'}):reply(409,{message:'In-app verification is held for account review.'})
  // Only expose public test values after authentication and the isolated sandbox guard.
  if(body.action==='status')return reply(200,{available:true,state:row?.state??'new',sandboxTestIdentities:{bvn:'22222222222',nin:'70123456789'}})
  if(body.action==='recover'){
   if(!row||!custom(row.provider_ref)||row.state!=='verified')return reply(409,{message:'No verified provisioning attempt to recover.'})
   await completeFreshWallet(db,{customerId:user.id,email:user.email},row.provider_ref,{method:row.method,number:'',name:''},env,false)
   return reply(200,{available:true,state:'complete'})
  }
  const input=parseCustomKyc(body)
  if(row?.state==='verified')return reply(409,{message:'Identity already verified. Recover the original wallet.'})
  if(row&&(!custom(row.provider_ref)||!['pending','failed'].includes(row.state)||Date.now()-Date.parse(row.updated_at)<60000))return reply(429,{message:'Wait one minute before a new verification attempt.'})
  if(!enrolled){const r=await db.rpc('begin_wallet_onboarding',{owner_id:user.id});if(r.error||r.data!==true)return reply(409,{message:'Enrollment unavailable.'})}
  const values={user_id:user.id,method:input.method,state:'pending',provider_ref:'custom_'+crypto.randomUUID(),session_code:null,updated_at:new Date().toISOString()}
  const saved=await (row?db.from('onboarding').update(values).eq('user_id',user.id).eq('provider_ref',row.provider_ref).eq('state',row.state).eq('updated_at',row.updated_at):db.from('onboarding').insert(values)).select('*').maybeSingle()
  if(saved.error||!saved.data)return reply(409,{message:'Another verification attempt is active. Refresh.'})
  let identity
  try{identity=await verifyCustomIdentity(input,env)}catch(e){
   if(e instanceof ProviderError&&['CUSTOM_KYC_EVIDENCE','CUSTOM_KYC_LIVENESS'].includes(e.code)){
    await transition(db,saved.data as Row,'failed')
    return reply(422,{message:'Identity or liveness verification did not pass. Retry with provider test data.'})
   }
   throw e
  }
  const verified=await transition(db,saved.data as Row,'verified')
  await completeFreshWallet(db,{customerId:user.id,email:user.email},verified.provider_ref,identity,env)
  return reply(200,{available:true,state:'complete'})
 }catch(e){
  if(e instanceof ProviderError&&e.code==='CUSTOM_KYC_INPUT')return reply(400,{message:'Check consent, test identity and camera capture.'})
  return reply(503,{message:'Verification or account setup is held. Refresh before retrying.'})
 }
}}
