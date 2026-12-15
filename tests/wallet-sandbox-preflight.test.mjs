import test from 'node:test'
import assert from 'node:assert/strict'
import {sandboxPreflight} from '../server/wallet-sandbox-preflight.ts'
const id=n=>'ae100000-0000-4000-8000-'+String(n).padStart(12,'0')
const env={PAYSPLIT_SANDBOX_READONLY_PREFLIGHT:'true',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:id(1),HEPAID_ORGANIZATION_ID:id(2),PAYSPLIT_TEST_WALLET_OWNER:id(3),PAYSPLIT_TEST_WALLET_ID:id(4)}
function fixture(){
 const calls=[]
 const reads={async verify(k,e){calls.push('verify');return e},async balance(k,t){calls.push('balance');assert.equal(t.id,id(4));assert.equal(t.reference,'salary_wallet_'+id(3));return {available:0,inTransit:0}},async movements(){calls.push('movements');return []}}
 return {reads,calls}
}
test('disabled or live key cannot read provider',async()=>{
 const f=fixture()
 assert.equal((await sandboxPreflight({},f.reads)).state,'disabled')
 assert.equal((await sandboxPreflight({...env,HEPAID_SECRET_KEY:'hp_live_sk_fixture'},f.reads)).state,'held')
 assert.deepEqual(f.calls,[])
})
test('pinned product, matching wallet and stable empty statement',async()=>{
 const f=fixture()
 const r=await sandboxPreflight(env,f.reads)
 assert.equal(r.state,'read_only_pass')
 assert.deepEqual(f.calls,['verify','balance','movements','balance'])
 assert.ok(!JSON.stringify(r).includes(env.HEPAID_SECRET_KEY))
 assert.ok(!JSON.stringify(r).includes(id(4)))
})
test('wrong identity, nonempty wallet, changing balance or provider error holds',async()=>{
 const f=fixture()
 assert.equal((await sandboxPreflight(env,{...f.reads,async verify(){return {productId:id(9),organizationId:id(2)}}})).state,'held')
 assert.equal((await sandboxPreflight(env,{...f.reads,async balance(){return {available:100,inTransit:0}}})).state,'held')
 assert.equal((await sandboxPreflight(env,{...f.reads,async movements(){return [{}]}})).state,'held')
 let reads=0
 assert.equal((await sandboxPreflight(env,{...f.reads,async balance(){return {available:reads++,inTransit:0}}})).state,'held')
 const r=await sandboxPreflight(env,{...f.reads,async verify(){throw Error('private credentials or provider response')}})
 assert.equal(r.state,'held');assert.equal(r.reason,'provider_read_unavailable')
 assert.ok(!JSON.stringify(r).includes('private credentials'))
})
