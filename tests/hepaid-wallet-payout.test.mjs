import test from 'node:test'
import assert from 'node:assert/strict'
import {submitWalletPayout,reconcileWalletPayout,parseWalletPayout} from '../server/hepaid-wallet.ts'
const owner='50000000-0000-4000-8000-000000000001'
const target={id:'50000000-0000-4000-8000-000000000002',customerId:owner,reference:'salary_wallet_'+owner}
const key='hp_test_sk_fixture'
const request={reference:'wallet_payout_fixture',amount:5000,reservedFee:100,narration:'Sandbox allocation',
 recipient:{bankCode:'035',accountNumber:'0000000001',accountName:'Synthetic Recipient'}}
const wallet={id:target.id,reference:target.reference,customer:{externalId:owner},mode:'Test',currency:'NGN',status:'Active',link:null,
 balance:{available:10000,inTransit:0}}
const receipt={id:'50000000-0000-4000-8000-000000000003',reference:request.reference,sourceWallet:target.reference,batchReference:null,
 mode:'Test',currency:'NGN',amount:5000,fee:100,status:'Pending',recipient:request.recipient,narration:request.narration,createdAt:'2026-12-14T10:00:00Z'}
const ok=data=>Response.json({success:true,data,error:null})
test('wallet payout binds source, recipient, amount and stable provider reference',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls.push({url,init})
  return ok(calls.length===1?wallet:calls.length===2?request.recipient:receipt)
 })
 const r=await submitWalletPayout(key,target,request)
 assert.equal(r.status,'Pending')
 assert.equal(r.fee,100)
 assert.equal(r.feeExceedsReservation,false)
 assert.equal(calls.length,3)
 assert.equal(new URL(calls[0].url).pathname,'/v1/wallets/'+target.reference)
 assert.equal(new URL(calls[1].url).pathname,'/v1/banks/resolve')
 assert.equal(new URL(calls[2].url).pathname,'/v1/transfers')
 assert.equal(calls[2].init.headers['Idempotency-Key'],request.reference)
 const body=JSON.parse(calls[2].init.body)
 assert.equal(body.sourceWallet,target.reference)
 assert.equal(body.amount,request.amount)
 assert.deepEqual(body.recipient,request.recipient)
 assert.equal('reservedFee' in body,false)
})
test('invalid, linked, wrong-owner, insufficient or renamed destination prevents payout submission',async t=>{
 let current=wallet, recipient=request.recipient
 const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(init.method,'GET')
  return ok(new URL(url).pathname.includes('/wallets/')?current:recipient)
 })
 await assert.rejects(submitWalletPayout('hp_live_sk_fixture',target,request))
 await assert.rejects(submitWalletPayout(key,target,{...request,amount:99}))
 assert.equal(mock.mock.callCount(),0)
 for(const changes of [{link:{status:'Active'}},{mode:'Live'},{customer:{externalId:'other'}},{balance:{available:5099,inTransit:0}}]){
  current={...wallet,...changes}
  await assert.rejects(submitWalletPayout(key,target,request))
 }
 current=wallet
 recipient={...request.recipient,accountName:'Different recipient'}
 await assert.rejects(submitWalletPayout(key,target,request))
})
test('matching provider receipt retains status and fee; mismatch cannot confirm',()=>{
 for(const status of ['Pending','Processing','Succeeded','Failed','Reversed'])
  assert.equal(parseWalletPayout({...receipt,status},target,request).status,status)
 assert.equal(parseWalletPayout({...receipt,fee:101},target,request).feeExceedsReservation,true)
 for(const patch of [{sourceWallet:null},{sourceWallet:'other'},{mode:'Live'},{currency:'USD'},{amount:5001},{fee:-1},
  {status:'Unknown'},{reference:'other'},{recipient:{...receipt.recipient,accountNumber:'0000000002'}}])
   assert.throws(()=>parseWalletPayout({...receipt,...patch},target,request))
})
test('unknown submission result is not retried; reconciliation is GET only even on 404',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls.push({url,init})
  if(init.method==='POST')return new Response(null,{status:503})
  if(new URL(url).pathname.includes('/wallets/'))return ok(wallet)
  if(new URL(url).pathname.includes('/banks/'))return ok(request.recipient)
  return new Response(null,{status:404})
 })
 await assert.rejects(submitWalletPayout(key,target,request))
 await assert.rejects(reconcileWalletPayout(key,target,request))
 assert.equal(calls.filter(c=>c.init.method==='POST').length,1)
 assert.equal(calls.at(-1).init.method,'GET')
 assert.equal(new URL(calls.at(-1).url).pathname,'/v1/transfers/'+request.reference)
})
