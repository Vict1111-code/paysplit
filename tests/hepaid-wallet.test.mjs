import test from 'node:test'
import assert from 'node:assert/strict'
import {readWallet,creditWallet,parseWalletCredit} from '../server/hepaid-wallet.ts'
const key='hp_test_sk_fixture'
const target={reference:'salary_wallet_fixture',id:'00000000-0000-4000-8000-000000000001',customerId:'fixture-owner'}
const request={reference:'salary_credit_fixture',amount:10000,narration:'Sandbox salary test'}
const wallet={id:target.id,reference:target.reference,mode:'Test',status:'Active',currency:'NGN',
  customer:{externalId:target.customerId},link:null,balance:{available:0,inTransit:0}}
const result={id:'00000000-0000-4000-8000-000000000002',reference:request.reference,wallet:target.reference,
  sourceWallet:null,batchReference:null,amount:10000,currency:'NGN',narration:request.narration,createdAt:'2026-12-14T16:00:00Z'}
const ok=data=>Response.json({success:true,data,error:null})
test('wallet credit binds provider account, owner, test mode, amount and idempotency key',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
   calls.push({url,init})
   return init.method==='GET'?ok(wallet):ok(result)
 })
 const receipt=await creditWallet(key,target,request)
 assert.equal(receipt.payment,result.id)
 assert.equal(receipt.amount_kobo,10000)
 assert.equal(calls.length,2)
 assert.equal(new URL(calls[0].url).pathname,'/v1/wallets/'+target.reference)
 assert.equal(new URL(calls[1].url).pathname,'/v1/wallets/'+target.reference+'/credits')
 assert.equal(calls[1].init.headers['Idempotency-Key'],request.reference)
 assert.deepEqual(JSON.parse(calls[1].init.body),request)
})
test('wallet preflight rejects wrong identity, live/closed/linked wallet or malformed balance before POST',async t=>{
 let item=wallet
 const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
   assert.equal(init.method,'GET')
   return ok(item)
 })
 await assert.rejects(creditWallet('hp_live_sk_fixture',target,request))
 assert.equal(mock.mock.callCount(),0)
 for(const change of [{id:result.id},{reference:'different'},{mode:'Live'},{status:'Closed'},
   {customer:{externalId:'different'}},{link:{status:'Active'}},{balance:{available:-1,inTransit:0}}]){
   item={...wallet,...change}
   await assert.rejects(creditWallet(key,target,request))
 }
 item=wallet
 assert.equal((await readWallet(key,target)).available,0)
})
test('credit response mismatch is never accepted as confirmed',()=>{
 for(const change of [{id:'bad'},{reference:'other'},{wallet:'other'},{sourceWallet:'other'},
  {batchReference:'other'},{amount:9999},{currency:'USD'},{narration:'other'},{createdAt:'bad'}])
   assert.throws(()=>parseWalletCredit({...result,...change},target,request))
})
test('uncertain credit performs no automatic retry; same immutable request reuses identical key and body',async t=>{
 const posts=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
   if(init.method==='GET')return ok(wallet)
   posts.push([init.headers['Idempotency-Key'],init.body])
   return posts.length===1?new Response(null,{status:503}):ok(result)
 })
 await assert.rejects(creditWallet(key,target,request))
 assert.equal(posts.length,1)
 await creditWallet(key,target,request)
 assert.equal(posts.length,2)
 assert.deepEqual(posts[0],posts[1])
})
test('invalid money and references fail before any network call',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected network')})
 for(const change of [{amount:0},{amount:-1},{amount:1.5},{amount:Number.MAX_SAFE_INTEGER+1},{reference:'../bad'},{narration:''}])
  await assert.rejects(creditWallet(key,target,{...request,...change}))
 assert.equal(mock.mock.callCount(),0)
})
