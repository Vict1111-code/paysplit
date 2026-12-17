import test from 'node:test'
import assert from 'node:assert/strict'
import {provisionFreshWallet,walletOnboardingConfiguration} from '../server/wallet-onboarding.ts'
const id=n=>'b5100000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner={customerId:id(1),email:'fixture@example.invalid'},identity={method:'bvn',number:'00000000000',name:'Fixture'}
const env={PAYSPLIT_WALLET_ONBOARDING:'true',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_RECOVERY:'false',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:id(2),HEPAID_ORGANIZATION_ID:id(3)}
const wallet={wallet_id:id(4),wallet_reference:'salary_wallet_'+id(1),customer_id:id(1),accounts:[]}
test('durable claim before one create; lost response recovered using GET only',async()=>{
 let claimed=false,posts=0,gets=0,completed=0
 const port={async claim(){if(claimed)return 'recover';claimed=true;return 'claimed'},async complete(w){assert.equal(w,wallet);completed++;return true}}
 const reads={async verify(k,p){return p},async create(){assert.equal(claimed,true);posts++;throw Error('lost response')},async recover(){gets++;return wallet},async balance(){return {available:0,inTransit:0}},async movements(){return []}}
 await assert.rejects(provisionFreshWallet(port,owner,identity,env,reads))
 assert.equal(await provisionFreshWallet(port,owner,identity,env,reads),'verified')
 assert.deepEqual([posts,gets,completed],[1,1,1])
})
test('disabled, held, wrong identity, nonempty wallet and unknown movement never activate',async()=>{
 let calls=0
 const port={async claim(){return 'recover'},async complete(){calls++;return true}}
 const reads={async verify(k,p){return p},async create(){throw Error()},async recover(){return wallet},async balance(){return {available:0,inTransit:0}},async movements(){return []}}
 await assert.rejects(provisionFreshWallet(port,owner,identity,{},reads))
 await assert.rejects(provisionFreshWallet({...port,async claim(){return 'held'}},owner,identity,env,reads))
 await assert.rejects(provisionFreshWallet(port,owner,identity,env,{...reads,async recover(){return {...wallet,customer_id:id(9)}}}))
 await assert.rejects(provisionFreshWallet(port,owner,identity,env,{...reads,async balance(){return {available:1,inTransit:0}}}))
 await assert.rejects(provisionFreshWallet(port,owner,identity,env,{...reads,async movements(){return [{}]}}))
 assert.equal(calls,0)
})

test('wallet onboarding has a separate gate from financial recovery',()=>{
 assert.equal(walletOnboardingConfiguration(env).product.productId,id(2))
 assert.equal(walletOnboardingConfiguration({...env,PAYSPLIT_WALLET_ONBOARDING:'false'}),null)
 for(const patch of [{PAYSPLIT_ACCOUNTING_FENCE:'false'},{HEPAID_SECRET_KEY:'hp_live_sk_fixture'},{HEPAID_PRODUCT_ID:'invalid'},{HEPAID_ORGANIZATION_ID:''}])assert.throws(()=>walletOnboardingConfiguration({...env,...patch}))
})
