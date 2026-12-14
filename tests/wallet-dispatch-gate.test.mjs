import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeDispatchStatement,claimWithReconciliation} from '../server/wallet-dispatch-gate.ts'
const target={id:'wallet',customerId:'owner',reference:'salary_wallet_owner'}
const expected={productId:'product',organizationId:'org'},key='hp_test_sk_fixture'
const snapshot={owner:target.customerId,wallet_id:target.id,wallet_reference:target.reference,blocked:false,movements:[],salary:10000,savings:0,reserved:5100}
const row={id:'m',type:'TopUp',reference:'fixture',amount:10000,fee:0,balanceAfter:10000,createdAt:'2026-12-14T10:00:00Z'}
const reads={async verify(){return expected},async balance(){return {available:10000,inTransit:0}},async movements(){return [row]}}
test('normalization proves zero opening balance and rejects duplicate, broken or incomplete chains',()=>{
 assert.deepEqual(normalizeDispatchStatement([row],10000),[{id:'m',type:'TopUp',reference:'fixture',amount:10000,fee:0}])
 assert.throws(()=>normalizeDispatchStatement([row],10001))
 assert.throws(()=>normalizeDispatchStatement([{...row,amount:9999}],10000))
 assert.throws(()=>normalizeDispatchStatement([row,row],10000))
})
test('claim forwards trusted snapshot and exact statement but performs no transfer',async()=>{
 const port={async snapshot(){return snapshot},async claim(s,at,a,i,m){assert.equal(s,snapshot);assert.ok(Date.parse(at));assert.equal(a,10000);assert.equal(i,0);assert.equal(m[0].id,'m');return {id:'operation'}}}
 assert.equal((await claimWithReconciliation(port,key,target,expected,reads)).state,'claimed')
 assert.equal((await claimWithReconciliation({...port,async claim(){return null}},key,target,expected,reads)).state,'held')
})
test('blocked local state, in-transit balance, product mismatch, and incomplete history hold',async()=>{
 const port={async snapshot(){return snapshot},async claim(){assert.fail('unexpected claim')}}
 assert.equal((await claimWithReconciliation({...port,async snapshot(){return {...snapshot,blocked:true}}},key,target,expected,reads)).state,'held')
 for(const changed of [{...reads,async balance(){return {available:10000,inTransit:1}}},{...reads,async movements(){return []}},{...reads,async verify(){return {...expected,productId:'wrong'}}}]){
  assert.equal((await claimWithReconciliation(port,key,target,expected,changed)).state,'held')
 }
 await assert.rejects(claimWithReconciliation(port,'hp_live_sk_fixture',target,expected,reads))
})
