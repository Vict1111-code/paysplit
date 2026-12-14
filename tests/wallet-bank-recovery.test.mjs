import test from 'node:test'
import assert from 'node:assert/strict'
import {matchBankTopUp,recoverBankTopUp} from '../server/wallet-bank-recovery.ts'
const uuid=n=>'a0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const target={id:uuid(1),customerId:uuid(2),reference:'salary_wallet_'+uuid(2)}
const product={productId:uuid(3),organizationId:uuid(4)}
const reference='va-fixture-1',paid='2026-12-14T10:00:00Z',later='2026-12-14T10:00:01Z'
const movement={id:uuid(5),type:'TopUp',reference,amount:9800,fee:200,balanceAfter:9800,createdAt:later}
const tx={id:uuid(6),reference,walletId:target.id,...product,mode:'Test',currency:'NGN',status:'Succeeded',
 source:'VirtualAccount',paymentMethod:'BankTransfer',virtualAccountId:uuid(7),amountRefunded:0,
 amount:10000,amountPaid:10000,fee:200,feePaidBy:'Recipient',paidAt:paid,sender:{accountNumber:'0000000001'}}
test('bank top-up matches payment and distinct movement IDs with exact net',()=>{
 const e=matchBankTopUp(target,product,movement,tx)
 assert.equal(e.payment,tx.id);assert.equal(e.movement,movement.id);assert.equal(e.net,9800)
 assert.equal(e.gross,10000);assert.equal(e.fee,200);assert.equal('sender' in e,false)
})
test('organization-paid fee must not reduce customer net',()=>{
 const e=matchBankTopUp(target,product,{...movement,amount:10000,fee:0},{...tx,feePaidBy:'Organization'})
 assert.equal(e.net,10000);assert.equal(e.fee,200)
 assert.throws(()=>matchBankTopUp(target,product,movement,{...tx,feePaidBy:'Organization'}))
})
test('wrong wallet, product, reference, live mode, refund or status are held',()=>{
 for(const patch of [{walletId:uuid(8)},{productId:uuid(8)},{organizationId:uuid(8)},{reference:'other'},
 {mode:'Live'},{currency:'USD'},{status:'Pending'},{amountRefunded:1},{amountPaid:1},{feePaidBy:null},{fee:201},{source:'Checkout'}])
 assert.throws(()=>matchBankTopUp(target,product,movement,{...tx,...patch}))
 assert.throws(()=>matchBankTopUp(target,product,{...movement,type:'Credit'},tx))
 assert.throws(()=>matchBankTopUp(target,product,{...movement,createdAt:'2026-12-13T10:00:00Z'},tx))
})
test('recovery uses only the requested reference and holds missing or duplicate statement evidence',async()=>{
 let lookups=0
 const reads={async verify(){return product},async movements(){return [movement]},async transaction(k,r){assert.equal(r,reference);lookups++;return tx}}
 assert.equal((await recoverBankTopUp('hp_test_sk_fixture',target,product,reference,reads)).state,'matched')
 for(const rows of [[],[movement,{...movement,id:uuid(9)}],[{...movement,type:'Credit'}]]){
  assert.equal((await recoverBankTopUp('hp_test_sk_fixture',target,product,reference,{...reads,async movements(){return rows}})).state,'reconciliation_required')
 }
 assert.equal(lookups,1)
 await assert.rejects(recoverBankTopUp('hp_live_sk_fixture',target,product,reference,reads))
})
test('unknown transaction or wrong product cannot produce evidence',async()=>{
 const reads={async verify(){return product},async movements(){return [movement]},async transaction(){throw Error('404')}}
 assert.equal((await recoverBankTopUp('hp_test_sk_fixture',target,product,reference,reads)).state,'reconciliation_required')
 assert.equal((await recoverBankTopUp('hp_test_sk_fixture',target,product,reference,{...reads,async verify(){return {...product,productId:uuid(9)}}})).state,'reconciliation_required')
})
