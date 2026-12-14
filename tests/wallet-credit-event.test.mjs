import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBankWalletCredit} from '../server/wallet-credit-event.ts'
const owner='40000000-0000-4000-8000-000000000001',wallet='40000000-0000-4000-8000-000000000003'
const event={id:'40000000-0000-4000-8000-000000000007',type:'wallet.credited',mode:'Test',data:{
 transaction:{id:'40000000-0000-4000-8000-000000000006',walletId:wallet,mode:'Test',status:'Succeeded',currency:'NGN',
 source:'VirtualAccount',paymentMethod:'BankTransfer',amountRefunded:0,amount:20000,amountPaid:20000,fee:200,
 feePaidBy:'Recipient',paidAt:'2026-12-14T10:00:00Z',sender:{accountNumber:'0000000001'}},
 wallet:{id:wallet,reference:'salary_wallet_'+owner,mode:'Test',status:'Active',currency:'NGN',
 customer:{externalId:owner,email:'fixture@example.invalid'},link:null}}}
test('bank credit parser retains fee evidence but drops personal data',()=>{
 const r=parseBankWalletCredit(event)
 assert.equal(r.gross,20000);assert.equal(r.fee,200);assert.equal(r.payer,'Recipient');assert.equal(r.owner_id,owner)
 assert.equal('sender' in r,false);assert.equal('customer' in r,false)
 assert.equal(parseBankWalletCredit({...event,data:{...event.data,transaction:{...event.data.transaction,feePaidBy:'Organization'}}}).payer,'Organization')
})
test('rejects mismatched or unconfirmed provider events',()=>{
 for(const patch of [{walletId:owner},{mode:'Live'},{status:'Pending'},{amountPaid:1},{amountRefunded:1},{fee:20001},{feePaidBy:null},{paidAt:'bad'},{paymentMethod:'Card'}])
  assert.throws(()=>parseBankWalletCredit({...event,data:{...event.data,transaction:{...event.data.transaction,...patch}}}))
 for(const patch of [{reference:'wrong'},{mode:'Live'},{customer:{externalId:'wrong'}}])
  assert.throws(()=>parseBankWalletCredit({...event,data:{...event.data,wallet:{...event.data.wallet,...patch}}}))
 assert.throws(()=>parseBankWalletCredit({...event,type:'payment.succeeded'}))
})
