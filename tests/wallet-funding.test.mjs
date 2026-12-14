import test from 'node:test'
import assert from 'node:assert/strict'
import {submitClaimedWalletFunding} from '../server/wallet-funding.ts'
const claim={id:'request',customer:'owner',wallet_id:'wallet-id',wallet_reference:'salary_wallet_owner',
 reference:'salary_credit_request',amount:10000,narration:'PaySplit sandbox salary funding'}
const key='hp_test_sk_fixture'
const receipt={payment:'payment',reference:claim.reference,wallet:claim.wallet_reference,amount_kobo:10000,paid:'2026-12-14T16:00:00Z'}
test('single claim allows only one provider call across concurrent submissions',async()=>{
 let claimed=false, calls=0, confirms=0
 const port={async claim(){if(claimed)return null;claimed=true;return claim},async confirm(r){assert.deepEqual(r,receipt);confirms++}}
 const credit=async(k,t,r)=>{calls++;assert.equal(k,key);assert.equal(t.customerId,claim.customer);assert.equal(r.reference,claim.reference);return receipt}
 const results=await Promise.all([submitClaimedWalletFunding(port,key,credit),submitClaimedWalletFunding(port,key,credit)])
 assert.equal(calls,1);assert.equal(confirms,1)
 assert.deepEqual(results.map(r=>r.state).sort(),['confirmed','not_claimed'])
})
test('ambiguous provider outcome or persistence failure does not retry',async()=>{
 for(const failAt of ['credit','confirm']){
  let claimed=false,calls=0
  const port={async claim(){if(claimed)return null;claimed=true;return claim},async confirm(){if(failAt==='confirm')throw Error('database unavailable')}}
  const credit=async()=>{calls++;if(failAt==='credit')throw Error('timeout');return receipt}
  assert.equal((await submitClaimedWalletFunding(port,key,credit)).state,'unconfirmed')
  assert.equal((await submitClaimedWalletFunding(port,key,credit)).state,'not_claimed')
  assert.equal(calls,1)
 }
})
test('live key cannot claim and mismatched receipt cannot confirm',async()=>{
 let claims=0,confirms=0
 const port={async claim(){claims++;return claim},async confirm(){confirms++}}
 await assert.rejects(submitClaimedWalletFunding(port,'hp_live_sk_fixture',async()=>receipt))
 assert.equal(claims,0)
 assert.equal((await submitClaimedWalletFunding(port,key,async()=>({...receipt,amount_kobo:9999}))).state,'unconfirmed')
 assert.equal(confirms,0)
})
