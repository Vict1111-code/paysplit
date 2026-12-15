import test from 'node:test'
import assert from 'node:assert/strict'
import {readWalletBankTransaction} from '../server/hepaid-wallet.ts'
import {recoverAndPostBankTopUp} from '../server/wallet-bank-recovery.ts'
const uuid=n=>'a1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const target={id:uuid(1),customerId:uuid(2),reference:'salary_wallet_'+uuid(2)}
const expected={productId:uuid(3),organizationId:uuid(4)}
const reference='va-fixture-1',paid='2026-12-14T10:00:00Z'
const tx={id:uuid(5),reference,...expected,mode:'Test',status:'Succeeded',amount:10000,currency:'NGN',amountPaid:10000,amountRefunded:0,fee:200,feeBearer:'Organization',feePaidBy:'Recipient',paidAt:paid,source:'VirtualAccount',paymentMethod:'BankTransfer',virtualAccountId:uuid(6),walletId:target.id,sender:{accountName:'Fixture'},customer:{email:'fixture@example.invalid'}}
const movement={id:uuid(7),type:'TopUp',reference,amount:9800,fee:200,balanceAfter:9800,createdAt:paid}
const key='hp_test_sk_fixture'
const reads={async verify(){return expected},async movements(){return [movement]},async transaction(){return tx}}
test('documented transaction lookup is GET only and strips PII',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(new URL(url).pathname,'/v1/transactions/'+reference)
  assert.equal(init.method,'GET');assert.equal(init.body,undefined)
  return Response.json({success:true,data:tx,error:null})
 })
 const r=await readWalletBankTransaction(key,reference)
 assert.equal(r.id,tx.id);assert.equal(r.feePaidBy,'Recipient')
 assert.equal('sender' in r,false);assert.equal('customer' in r,false)
 await assert.rejects(readWalletBankTransaction('hp_live_sk_fixture',reference))
 assert.equal(mock.mock.callCount(),1)
})
test('verified recovery passes normalized evidence into atomic port',async()=>{
 let calls=0
 const port={async commit(e){calls++;assert.equal(e.payment,tx.id);assert.equal(e.movement,movement.id);assert.equal(e.net,9800);return e.payment}}
 assert.deepEqual(await recoverAndPostBankTopUp(key,target,expected,reference,reads,port),{state:'posted',payment:tx.id})
 assert.equal(calls,1)
})
test('lookup ambiguity and persistence failures remain held',async()=>{
 let calls=0
 const port={async commit(){calls++;throw Error('DB unavailable')}}
 const bad={...reads,async transaction(){return {...tx,status:'PartiallyRefunded'}}}
 assert.equal((await recoverAndPostBankTopUp(key,target,expected,reference,bad,port)).state,'reconciliation_required')
 assert.equal(calls,0)
 assert.equal((await recoverAndPostBankTopUp(key,target,expected,reference,reads,port)).state,'reconciliation_required')
 assert.equal(calls,1)
})
