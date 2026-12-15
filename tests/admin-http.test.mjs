import test from 'node:test'
import assert from 'node:assert/strict'
import {createAdminHandler} from '../server/admin-http.ts'
const id=n=>'ad000000-0000-4000-8000-'+String(n).padStart(12,'0')
const actor=id(1),session=id(2),owner=id(3),wallet=id(4),requestId=id(5)
const env={VITE_SUPABASE_URL:'https://fixture.invalid',SUPABASE_SECRET_KEY:'fixture',PAYSPLIT_WALLET_ADMIN:'true',PAYSPLIT_ACCOUNTING_FENCE:'true'}
const token=(claims={sub:actor,session_id:session})=>'fixture.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.fixture'
function fixture(overrides={}){
 const calls=[]
 const handler=createAdminHandler({
  env:()=>({...env,...overrides.env}),
  client:()=>({auth:{async getUser(t){calls.push(['auth',t]);return overrides.auth??{data:{user:{id:actor,email_confirmed_at:'yes'}},error:null}}},
   async rpc(name,args){calls.push([name,args]);return overrides.rpc??{data:{state:'review_only',customer:owner,funding_enabled:false},error:null}}}),
  submitFunding:overrides.submitFunding,
  async checkPayin(){throw Error('Provider submission forbidden')},async syncAccount(){throw Error('Sync forbidden')}
 })
 const send=async({method='POST',bearer=token(),body={operation:'wallet_review',target:owner}}={})=>{
  const headers={'Content-Type':'application/json'}
  if(bearer!==null)headers.Authorization='Bearer '+bearer
  const r=await handler.fetch(new Request('https://fixture.invalid/api/admin',{method,headers,...(method==='GET'?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}))
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  return {status:r.status,body:await r.json()}
 }
 return {calls,send}
}
test('method, missing token, rejected token and unverified email do not reach RPC',async()=>{
 const f=fixture()
 assert.equal((await f.send({method:'GET'})).status,405)
 assert.equal((await f.send({bearer:null})).status,401)
 assert.equal(f.calls.length,0)
 for(const auth of [{data:{user:null},error:Error('denied')},{data:{user:{id:actor,email_confirmed_at:null}},error:null}]){
  const bad=fixture({auth});assert.equal((await bad.send()).status,401);assert.equal(bad.calls.length,1)
 }
})
test('verified token claims must identify the same actor and UUID session',async()=>{
 const f=fixture()
 for(const bearer of ['broken',token({sub:id(9),session_id:session}),token({sub:actor}),token({sub:actor,session_id:'bad'})])
  assert.equal((await f.send({bearer})).status,401)
 assert.ok(f.calls.every(([name])=>name==='auth'))
})
test('malformed JSON, invalid payload, unknown operation and wallet submit rejected',async()=>{
 const f=fixture()
 for(const body of ['{',null,[],{operation:'wallet_review',target:'invalid'},{operation:'wallet_review',target:owner,payload:null},{operation:'wallet_submit',target:owner},{operation:'wallet_prepare',target:owner,payload:{amount:1.1}}])
  assert.equal((await f.send({body})).status,400)
 assert.ok(f.calls.every(([name])=>name==='auth'))
})
test('actor/session taken only from verified identity; disabled wallet admin never calls RPC',async()=>{
 const f=fixture()
 assert.equal((await f.send({body:{operation:'wallet_review',target:owner,actor_id:id(9),session_key:id(9),payload:{actor_id:id(9)}}})).status,200)
 assert.deepEqual(f.calls[1],['review_wallet_funding',{actor_id:actor,session_key:session,owner_id:owner}])
 const d=fixture({env:{PAYSPLIT_WALLET_ADMIN:'false'}})
 assert.deepEqual(await d.send(),{status:200,body:{state:'disabled'}})
 assert.equal(d.calls.length,1)
})
test('database denial and conflict mapped to HTTP; no raw errors disclosed',async()=>{
 const denied=fixture({rpc:{data:{state:'denied'},error:null}})
 assert.equal((await denied.send()).status,403)
 const conflict=fixture({rpc:{data:{state:'review_changed'},error:null}})
 const body={operation:'wallet_prepare',target:owner,payload:{id:requestId,wallet,revision:'a'.repeat(64),amount:10000}}
 assert.equal((await conflict.send({body})).status,409)
 const error=fixture({rpc:{data:null,error:{message:'private error'}}})
 assert.deepEqual(await error.send(),{status:503,body:{}})
})
test('legacy overview remains routed through existing admin RPC',async()=>{
 const f=fixture({rpc:{data:{customers:[]},error:null}})
 assert.deepEqual(await f.send({body:{operation:'overview'}}),{status:200,body:{customers:[]}})
 assert.equal(f.calls[1][0],'admin_console')
})

test('cancellation is gated and binds original actor, owner, request and reason',async()=>{
 const body={operation:'wallet_cancel',target:owner,payload:{id:requestId,reason:'stale_review'}}
 const f=fixture({rpc:{data:{state:'cancelled',id:requestId,replay:false},error:null}})
 assert.deepEqual(await f.send({body}),{status:200,body:{state:'cancelled',id:requestId,replay:false}})
 assert.deepEqual(f.calls[1],['cancel_reviewed_wallet_funding',{actor_id:actor,session_key:session,owner_id:owner,request_id:requestId,reason:'stale_review'}])
 const invalid=fixture();assert.equal((await invalid.send({body:{...body,payload:{id:requestId,reason:'refund'}}})).status,400);assert.equal(invalid.calls.length,1)
 const blocked=fixture({rpc:{data:{state:'held'},error:null}});assert.equal((await blocked.send({body})).status,409)
 const wrong=fixture({rpc:{data:{state:'cancelled',id:id(99),replay:false},error:null}});assert.equal((await wrong.send({body})).status,503)
 const disabled=fixture({env:{PAYSPLIT_WALLET_ADMIN:'false'}});assert.equal((await disabled.send({body})).body.state,'disabled');assert.equal(disabled.calls.length,1)
})

test('submission confirmation is disabled by default and binds every reviewed field',async()=>{
 const cycle='2026-12-01',revision='a'.repeat(64)
 const body={operation:'wallet_submit',target:owner,payload:{id:requestId,wallet,revision,amount:10000,cycle,confirm:true}}
 const config={PAYSPLIT_WALLET_SUBMISSION:'true',PAYSPLIT_WALLET_FUNDING:'true',PAYSPLIT_WALLET_RECOVERY:'true',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:id(10),HEPAID_ORGANIZATION_ID:id(11)}
 let submissions=0
 const submitFunding=async(db,a,s,u,q,e)=>{submissions++;assert.equal(a,actor);assert.equal(s,session);assert.equal(u,owner);assert.deepEqual(q,body.payload);return {state:'unconfirmed'}}
 const data={state:'review_only',customer:owner,wallet_id:wallet,review_revision:revision,funding_cycle:cycle,funding_request:{id:requestId,amount:10000,cycle,state:'ready',can_submit:true}}
 const disabled=fixture({submitFunding})
 assert.equal((await disabled.send({body})).status,503);assert.equal(disabled.calls.length,1)
 const valid=fixture({env:config,submitFunding,rpc:{data,error:null}})
 for(const change of [{confirm:false},{amount:10001},{wallet:id(98)},{revision:'b'.repeat(64)},{cycle:'2027-01-01'}]){
  const r=await valid.send({body:{...body,payload:{...body.payload,...change}}});assert.ok([400,409].includes(r.status))
 }
 assert.equal(submissions,0)
 assert.deepEqual(await valid.send({body}),{status:202,body:{state:'unconfirmed',id:requestId}})
 assert.equal(submissions,1)
})

test('customer inspection returns no financial report after admin denial',async()=>{
 const f=fixture({rpc:{data:{denied:true},error:null}})
 assert.equal((await f.send({body:{operation:'customer',target:owner}})).status,403)
 assert.equal(f.calls.length,2)
})
test('legacy inspection works before candidate schema is installed',async()=>{
 const f=fixture({env:{PAYSPLIT_ACCOUNTING_FENCE:'false'},rpc:{data:{profile:{id:owner},revision:'fixture',destinations:[],rules:[]},error:null}})
 const r=await f.send({body:{operation:'customer',target:owner}})
 assert.equal(r.status,200);assert.deepEqual(r.body.financial,{mode:'legacy'});assert.equal(f.calls.length,2)
})
test('customer mismatch is rejected before any financial reads',async()=>{
 const f=fixture({rpc:{data:{profile:{id:id(99)},revision:'fixture'},error:null}})
 assert.equal((await f.send({body:{operation:'customer',target:owner}})).status,409);assert.equal(f.calls.length,2)
})

test('wallet overview is gated, session bound and rejects extra inputs',async()=>{
 const body={operation:'wallet_overview'}
 const f=fixture({rpc:{data:{state:'denied'},error:null}})
 assert.equal((await f.send({body})).status,403)
 assert.deepEqual(f.calls[1],['wallet_admin_overview',{actor_id:actor,session_key:session}])
 const d=fixture({env:{PAYSPLIT_ACCOUNTING_FENCE:'false'}})
 assert.deepEqual(await d.send({body}),{status:200,body:{state:'disabled'}})
 assert.equal(d.calls.length,1)
 assert.equal((await f.send({body:{...body,target:owner}})).status,400)
})

test('onboarding sandbox denies all admin financial operations before RPC',async()=>{
 const f=fixture({env:{PAYSPLIT_SANDBOX_STAGE:'onboarding',HEPAID_SECRET_KEY:'hp_test_sk_fixture'}})
 for(const operation of ['submit','reconcile','wallet_review','wallet_prepare','wallet_cancel','wallet_submit']){
  assert.deepEqual(await f.send({body:{operation,target:owner,payload:{}}}),{status:503,body:{code:'SANDBOX_FINANCIAL_HELD'}})
 }
 assert.ok(f.calls.every(([name])=>name==='auth'))
})

test('hosted preparation is session-bound, opt-in, and incapable of submitting',async()=>{
 const ref='abcdefghijklmnopqrst',shared='bcdefghijklmnopqrstu'
 const env={VERCEL_ENV:'production',PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'true',PAYSPLIT_SANDBOX_STAGE:'onboarding',PAYSPLIT_ASSESSMENT_FUNDING_PREPARATION:'true',PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF:ref,PAYSPLIT_SHARED_PROJECT_REF:shared,VITE_SUPABASE_URL:'https://'+ref+'.supabase.co',PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:'sb_secret_fixture',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_ONBOARDING:'true',PAYSPLIT_CUSTOM_KYC:'true',PAYSPLIT_WALLET_ADMIN:'false',HEPAID_SECRET_KEY:'hp_test_sk_fixture'}
 const submitFunding=async()=>assert.fail('Unexpected provider submission')
 const review=fixture({env,submitFunding});const result=await review.send();assert.equal(result.status,200);assert.equal(result.body.submission_enabled,false);assert.deepEqual(review.calls[1],['review_wallet_funding',{actor_id:actor,session_key:session,owner_id:owner}])
 const payload={id:requestId,wallet,revision:'a'.repeat(64),amount:10000}
 const prepare=fixture({env,submitFunding,rpc:{data:{id:requestId,state:'ready',replay:false},error:null}})
 assert.equal((await prepare.send({body:{operation:'wallet_prepare',target:owner,payload}})).status,200)
 assert.deepEqual(prepare.calls[1],['prepare_reviewed_wallet_funding',{actor_id:actor,session_key:session,owner_id:owner,request_id:requestId,reviewed_wallet:wallet,reviewed_revision:payload.revision,amount_kobo:10000}])
 const cancel=fixture({env,submitFunding,rpc:{data:{id:requestId,state:'cancelled',replay:false},error:null}})
 assert.equal((await cancel.send({body:{operation:'wallet_cancel',target:owner,payload:{id:requestId,reason:'admin_withdrawal'}}})).status,200)
 const denied=fixture({env,submitFunding,rpc:{data:{state:'denied'},error:null}});assert.equal((await denied.send()).status,403)
 const blocked=fixture({env,submitFunding});assert.deepEqual(await blocked.send({body:{operation:'wallet_submit',target:owner,payload:{...payload,cycle:'2026-12-01',confirm:true}}}),{status:503,body:{code:'SANDBOX_FINANCIAL_HELD'}});assert.equal(blocked.calls.length,1)
})
