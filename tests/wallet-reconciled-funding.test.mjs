import test from 'node:test'
import assert from 'node:assert/strict'
import {submitReconciledFunding} from '../server/wallet-reconciled-funding.ts'
const id=n=>'ad100000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=id(1),request=id(2),wallet=id(3),product={productId:id(4),organizationId:id(5)}
const env={PAYSPLIT_WALLET_SUBMISSION:'true',PAYSPLIT_WALLET_ADMIN:'true',PAYSPLIT_WALLET_FUNDING:'true',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_RECOVERY:'true',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:product.productId,HEPAID_ORGANIZATION_ID:product.organizationId}
function fixture(){
 let calls=0,claims=0,reads=0,claimed=false
 const snapshot={owner,wallet_id:wallet,wallet_reference:'salary_wallet_'+owner,request,amount:100000,blocked:false,salary:0,savings:0,reserved:0,movements:[]}
 const port={async snapshot(){return snapshot},async claim(s,at,available,transit,rows){claims++;assert.deepEqual(s,snapshot);assert.deepEqual(rows,[]);assert.equal(available,0);assert.equal(transit,0);if(claimed)return null;claimed=true;return {id:request,customer:owner,wallet_id:wallet,wallet_reference:snapshot.wallet_reference,reference:'salary_credit_'+request,amount:100000,narration:'PaySplit sandbox salary funding'}},async confirm(){}}
 const provider={async verify(){return product},async balance(){reads++;return {available:0,inTransit:0}},async movements(){return []},async credit(){calls++;return {payment:id(6),reference:'salary_credit_'+request,wallet:snapshot.wallet_reference,amount_kobo:100000,paid:new Date().toISOString()}}}
 return {port,provider,counts:()=>({calls,claims,reads})}
}
test('additional submission flag is disabled by default',async()=>{
 const f=fixture()
 assert.equal((await submitReconciledFunding(f.port,owner,request,{...env,PAYSPLIT_WALLET_SUBMISSION:undefined},f.provider)).state,'disabled')
 assert.deepEqual(f.counts(),{calls:0,claims:0,reads:0})
})
test('balance mismatch, in transit and incomplete statement never claim or write',async()=>{
 for(const balance of [{available:1,inTransit:0},{available:0,inTransit:1}]){
  const f=fixture()
  assert.equal((await submitReconciledFunding(f.port,owner,request,env,{...f.provider,async balance(){return balance}})).state,'not_claimed')
  assert.equal(f.counts().claims,0);assert.equal(f.counts().calls,0)
 }
})
test('only a reconciled single claim can invoke provider credit',async()=>{
 const f=fixture()
 const results=await Promise.all([submitReconciledFunding(f.port,owner,request,env,f.provider),submitReconciledFunding(f.port,owner,request,env,f.provider)])
 assert.deepEqual(results.map(x=>x.state).sort(),['confirmed','not_claimed'])
 assert.equal(f.counts().calls,1)
})
