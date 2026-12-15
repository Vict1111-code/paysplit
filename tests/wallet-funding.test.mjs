import test from 'node:test'
import assert from 'node:assert/strict'
import {submitClaimedWalletFunding,submitReviewedWalletFunding,fundingConfiguration} from '../server/wallet-funding.ts'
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

const uid=n=>'c1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const product={productId:uid(1),organizationId:uid(2)}
const env={PAYSPLIT_WALLET_FUNDING:'true',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_RECOVERY:'true',HEPAID_SECRET_KEY:key,HEPAID_PRODUCT_ID:product.productId,HEPAID_ORGANIZATION_ID:product.organizationId}
const reviewed={...claim,id:uid(3),customer:uid(4),wallet_id:uid(5),reference:'salary_credit_'+uid(3),wallet_reference:'salary_wallet_'+uid(4)}
const reviewedReceipt={...receipt,payment:uid(6),reference:reviewed.reference,wallet:reviewed.wallet_reference}
test('reviewed funding is disabled by default and invalid config cannot claim',async()=>{
 let calls=0
 const port={async claim(){calls++;return reviewed},async confirm(){calls++}}
 const provider={async verify(){calls++;return product},async credit(){calls++;return reviewedReceipt}}
 assert.equal((await submitReviewedWalletFunding(port,reviewed.id,{},provider)).state,'disabled')
 for(const overrides of [{PAYSPLIT_ACCOUNTING_FENCE:'false'},{PAYSPLIT_WALLET_RECOVERY:'false'},{HEPAID_SECRET_KEY:'hp_live_sk_fixture'},{HEPAID_PRODUCT_ID:'bad'}])
  await assert.rejects(submitReviewedWalletFunding(port,reviewed.id,{...env,...overrides},provider))
 await assert.rejects(submitReviewedWalletFunding(port,reviewed.id,env,{...provider,async verify(){return {...product,productId:uid(9)}}}))
 assert.equal(calls,0)
})
test('reviewed funding verifies product before claim, only one write, exact receipt',async()=>{
 let claimed=false,calls=0,confirmed=0
 const port={async claim(){if(claimed)return null;claimed=true;return reviewed},async confirm(r){assert.deepEqual(r,reviewedReceipt);confirmed++}}
 const provider={async verify(){return product},async credit(){assert.equal(claimed,true);calls++;return reviewedReceipt}}
 const results=await Promise.all([submitReviewedWalletFunding(port,reviewed.id,env,provider),submitReviewedWalletFunding(port,reviewed.id,env,provider)])
 assert.deepEqual(results.map(r=>r.state).sort(),['confirmed','not_claimed'])
 assert.equal(calls,1);assert.equal(confirmed,1)
})
test('reviewed ambiguous credit remains claimed; malformed receipt cannot confirm',async()=>{
 let claimed=false,calls=0,confirmed=0
 const port={async claim(){if(claimed)return null;claimed=true;return reviewed},async confirm(){confirmed++}}
 const provider={async verify(){return product},async credit(){calls++;return {...reviewedReceipt,payment:'bad'}}}
 assert.equal((await submitReviewedWalletFunding(port,reviewed.id,env,provider)).state,'unconfirmed')
 assert.equal((await submitReviewedWalletFunding(port,reviewed.id,env,provider)).state,'not_claimed')
 assert.equal(calls,1);assert.equal(confirmed,0)
})
