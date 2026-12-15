import test from 'node:test'
import assert from 'node:assert/strict'
import {provisionWallet,parseProvisionedWallet} from '../server/hepaid-wallet.ts'
const owner={customerId:'00000000-0000-4000-8000-000000000001',email:'fixture@example.invalid'}
const identity={method:'bvn',number:'98765432109',name:'Synthetic Test'}
const ref='salary_wallet_'+owner.customerId
const data={id:'00000000-0000-4000-8000-000000000002',reference:ref,mode:'Test',status:'Active',
 currency:'NGN',customer:{externalId:owner.customerId},link:null,balance:{available:0,inTransit:0},
 fundingAccount:{identityType:'Bvn',accounts:[{bankCode:'035',bankName:'Test bank',accountNumber:'0000000001',accountName:'Synthetic Test'}]}}
test('provisioning uses deterministic reference, verified identity and no phone linking',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
   calls.push([url,init])
   return Response.json({success:true,data,error:null})
 })
 const result=await provisionWallet('hp_test_sk_fixture',owner,identity)
 assert.equal(result.wallet_id,data.id)
 assert.equal(result.wallet_reference,ref)
 assert.equal(result.accounts[0].account_number,'0000000001')
 assert.equal(calls.length,1)
 const [url,init]=calls[0]
 assert.equal(new URL(url).pathname,'/v1/wallets')
 assert.equal(init.method,'POST')
 assert.equal(init.headers['Idempotency-Key'],ref)
 const body=JSON.parse(init.body)
 assert.deepEqual(body.identity,{type:'Bvn',number:identity.number})
 assert.equal(body.customer.externalId,owner.customerId)
 assert.equal('phone' in body.customer,false)
 assert.equal(JSON.stringify(result).includes(identity.number),false)
})
test('provisioning rejects invalid identity and live key before sending',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected network')})
 await assert.rejects(provisionWallet('hp_live_sk_fixture',owner,identity))
 for(const changes of [{number:'123'},{method:'other'},{name:''}])
   await assert.rejects(provisionWallet('hp_test_sk_fixture',owner,{...identity,...changes}))
 assert.equal(mock.mock.callCount(),0)
})
test('staging rejects funded, linked, wrong-owner or non-test accounts and invalid funding coordinates',()=>{
 for(const change of [{mode:'Live'},{status:'Pending'},{customer:{externalId:'other'}},
   {reference:'other'},{link:{status:'Pending'}},{balance:{available:1,inTransit:0}},
   {fundingAccount:null},{fundingAccount:{identityType:'Nin',accounts:data.fundingAccount.accounts}},
   {fundingAccount:{identityType:'Bvn',accounts:[{...data.fundingAccount.accounts[0],accountNumber:'invalid'}]}},
   {fundingAccount:{identityType:'Bvn',accounts:[...data.fundingAccount.accounts,...data.fundingAccount.accounts]}}])
   assert.throws(()=>parseProvisionedWallet({...data,...change},owner,'bvn'))
})
