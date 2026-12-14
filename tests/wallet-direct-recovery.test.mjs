import test from 'node:test'
import assert from 'node:assert/strict'
import {recoverClaimedFunding} from '../server/wallet-direct-recovery.ts'
const uuid=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0')
const row={id:uuid(1),customer:uuid(2),wallet_id:uuid(3),reference:'salary_credit_'+uuid(1),
 wallet_reference:'salary_wallet_'+uuid(2),amount:10000,narration:'PaySplit sandbox salary funding',state:'submitting',provider_payment:null}
const expected={productId:uuid(4),organizationId:uuid(5)}
const receipt={payment:uuid(6),reference:row.reference,wallet:row.wallet_reference,amount_kobo:10000,paid:'2026-12-14T10:00:00Z'}
const evidence={payment:receipt.payment,movement:uuid(7),reference:receipt.reference,net_kobo:10000,fee_kobo:0}
const reads={async verify(){return expected},async recover(k,t,r){assert.equal(t.id,row.wallet_id);assert.equal(r.reference,row.reference);return receipt},
 async movements(){return []},match(){return evidence}}
const key='hp_test_sk_fixture'
test('existing claimed request recovered with matching receipt and movement',async()=>{
 let commits=0
 const port={async load(){return row},async commit(r,e){assert.deepEqual(r,receipt);assert.deepEqual(e,evidence);commits++;return r.payment}}
 assert.deepEqual(await recoverClaimedFunding(port,key,expected,reads),{state:'posted',payment:receipt.payment})
 assert.equal(commits,1)
})
test('unclaimed and live mode rejected before provider reads',async()=>{
 const port={async load(){return {...row,state:'ready'}},async commit(){assert.fail('unexpected commit')}}
 const never={...reads,async verify(){assert.fail('unexpected read')}}
 assert.equal((await recoverClaimedFunding(port,key,expected,never)).state,'not_claimed')
 await assert.rejects(recoverClaimedFunding(port,'hp_live_sk_fixture',expected,never))
})
test('mismatched credit or missing movement does not write or retry',async()=>{
 const port={async load(){return row},async commit(){assert.fail('unexpected commit')}}
 for(const changed of [{...reads,async recover(){return {...receipt,amount_kobo:1}}},{...reads,match(){throw Error('missing movement')}},{...reads,match(){return {...evidence,fee_kobo:1}}}]){
  assert.equal((await recoverClaimedFunding(port,key,expected,changed)).state,'reconciliation_required')
 }
})
test('confirmed receipt mismatch and database failure stay held',async()=>{
 let commits=0
 const port={async load(){return {...row,state:'confirmed',provider_payment:uuid(8)}},async commit(){commits++;throw Error('database unavailable')}}
 assert.equal((await recoverClaimedFunding(port,key,expected,reads)).state,'reconciliation_required')
 assert.equal(commits,0)
 assert.equal((await recoverClaimedFunding({...port,async load(){return row}},key,expected,reads)).state,'reconciliation_required')
 assert.equal(commits,1)
})
