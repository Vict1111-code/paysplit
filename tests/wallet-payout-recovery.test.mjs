import test from 'node:test'
import assert from 'node:assert/strict'
import {matchPayoutMovements,recoverClaimedPayout,PAYOUT_NARRATION} from '../server/wallet-payout-recovery.ts'
const uuid=n=>'b1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const row={id:uuid(1),user_id:uuid(2),wallet_id:uuid(3),wallet_reference:'salary_wallet_'+uuid(2),reference:'wallet_payout_'+uuid(1),
 amount:5000,fee_budget:200,state:'submitting',provider_payment:null,bank_code:'035',account_number:'0000000001',account_name:'Fixture',narration:PAYOUT_NARRATION}
const product={productId:uuid(4),organizationId:uuid(5)},key='hp_test_sk_fixture'
const receipt={payment:uuid(6),reference:row.reference,sourceWallet:row.wallet_reference,amount:5000,fee:100,status:'Succeeded',feeExceedsReservation:false}
const debit={id:uuid(7),type:'Withdrawal',reference:row.reference,amount:-5100,fee:100,balanceAfter:4900,createdAt:'2026-12-14T10:00:00Z'}
const refund={id:uuid(8),type:'WithdrawalReturned',reference:row.reference,amount:5100,fee:100,balanceAfter:10000,createdAt:'2026-12-14T11:00:00Z'}
const reversal={...refund,type:'WithdrawalReversed',amount:5000,fee:0,balanceAfter:9900}
test('pending and success require one exact withdrawal',()=>{
 for(const status of ['Pending','Processing','Succeeded'])assert.deepEqual(matchPayoutMovements([debit],{...receipt,status}),{debit:debit.id,refund:null,retainedFee:null})
 assert.throws(()=>matchPayoutMovements([],receipt))
 assert.throws(()=>matchPayoutMovements([debit,refund],receipt))
 assert.throws(()=>matchPayoutMovements([{...debit,amount:-5000}],receipt))
})
test('failure returns principal and fee; reversal retains fee',()=>{
 assert.equal(matchPayoutMovements([refund,debit],{...receipt,status:'Failed'}).refund,refund.id)
 assert.equal(matchPayoutMovements([reversal,debit],{...receipt,status:'Reversed'}).retainedFee,100)
 assert.throws(()=>matchPayoutMovements([reversal,debit],{...receipt,status:'Failed'}))
 assert.throws(()=>matchPayoutMovements([refund,debit],{...receipt,status:'Reversed'}))
 assert.throws(()=>matchPayoutMovements([],{...receipt,status:'Failed',fee:0}))
})
test('read-only recovery binds persisted recipient and settles matched evidence',async()=>{
 const reads={async verify(){return product},async transfer(k,t,r){assert.equal(r.narration,PAYOUT_NARRATION);assert.equal(r.recipient.accountNumber,row.account_number);assert.equal(t.id,row.wallet_id);return receipt},async movements(){return [debit]}}
 const port={async load(){return row},async commit(r,e){assert.equal(e.debit,debit.id);return 'settled'}}
 assert.equal((await recoverClaimedPayout(port,key,product,reads)).state,'settled')
 assert.equal((await recoverClaimedPayout({...port,async commit(){return 'hold_conflict'}},key,product,reads)).state,'reconciliation_required')
})
test('unclaimed, fee overrun and missing statement never settle',async()=>{
 const port={async load(){return row},async commit(){assert.fail('unexpected settlement')}}
 const reads={async verify(){return product},async transfer(){return {...receipt,fee:201}},async movements(){return []}}
 assert.equal((await recoverClaimedPayout(port,key,product,reads)).state,'reconciliation_required')
 assert.equal((await recoverClaimedPayout({...port,async load(){return {...row,state:'reserved'}}},key,product,reads)).state,'not_claimed')
 assert.equal((await recoverClaimedPayout(port,key,product,{...reads,async transfer(){return receipt}})).state,'reconciliation_required')
 await assert.rejects(recoverClaimedPayout(port,'hp_live_sk_fixture',product,reads))
})
