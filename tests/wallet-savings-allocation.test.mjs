import test from 'node:test'
import assert from 'node:assert/strict'
import {allocateVerifiedSavings} from '../server/wallet-savings-allocation.ts'
const id=n=>'ac000000-0000-4000-8000-'+String(n).padStart(12,'0')
const target={id:id(1),customerId:id(2),reference:'salary_wallet_'+id(2)}
const product={productId:id(3),organizationId:id(4)}
const env={PAYSPLIT_WALLET_AUTO_SAVINGS:'true',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_RECOVERY:'true',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:product.productId,HEPAID_ORGANIZATION_ID:product.organizationId}
const movement={id:id(5),type:'Credit',reference:'fixture',amount:10000,fee:0,balanceAfter:10000,createdAt:'2026-12-14T10:00:00Z'}
const snapshot={owner:target.customerId,wallet_id:target.id,wallet_reference:target.reference,blocked:false,movements:[],salary:10000,savings:0,reserved:0,active_rules:[],first_payment:id(6),allocation_cycle:'2026-12-01'}
test('disabled or wrong product cannot allocate',async()=>{
 let calls=0
 const port={async snapshot(){calls++;return snapshot},async allocate(){calls++;return {state:'executed'}}}
 const reads={async verify(){return {...product,productId:id(9)}},async balance(){calls++;return {available:10000,inTransit:0}},async movements(){calls++;return [movement]}}
 assert.equal((await allocateVerifiedSavings(port,target,{},reads)).state,'disabled')
 assert.equal(calls,0)
 assert.equal((await allocateVerifiedSavings(port,target,env,reads)).state,'held')
 assert.equal(calls,1)
})
test('stable complete statement reaches atomic allocation RPC',async()=>{
 let calls=0
 const port={async snapshot(){return snapshot},async allocate(s,at,available,transit,movements){calls++;assert.equal(s,snapshot);assert.ok(Date.parse(at));assert.equal(available,10000);assert.equal(transit,0);assert.deepEqual(movements,[{id:movement.id,type:'Credit',reference:'fixture',amount:10000,fee:0}]);return {state:'executed'}}}
 const reads={async verify(){return product},async balance(){return {available:10000,inTransit:0}},async movements(){return [movement]}}
 assert.equal((await allocateVerifiedSavings(port,target,env,reads)).state,'executed')
 assert.equal(calls,1)
})
test('missing movement, changing balance or blocked local snapshot holds',async()=>{
 let calls=0
 const port={async snapshot(){return snapshot},async allocate(){calls++;return {state:'executed'}}}
 const reads={async verify(){return product},async balance(){return {available:10000,inTransit:0}},async movements(){return []}}
 assert.equal((await allocateVerifiedSavings(port,target,env,reads)).state,'held')
 let b=0
 assert.equal((await allocateVerifiedSavings(port,target,env,{...reads,async movements(){return [movement]},async balance(){return {available:10000+b++,inTransit:0}}})).state,'held')
 assert.equal((await allocateVerifiedSavings({...port,async snapshot(){return {...snapshot,blocked:true}}},target,env,reads)).state,'held')
 assert.equal(calls,0)
})
