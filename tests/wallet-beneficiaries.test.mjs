import test from 'node:test'
import assert from 'node:assert/strict'
import {beneficiaryReport} from '../shared/wallet-beneficiaries.ts'
const id=n=>'de100000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=id(1),destination=id(2),at='2026-12-14T10:00:00Z'
const d={id:destination,user_id:owner,kind:'beneficiary',name:'Fixture',category:'Family',bank:'Fixture bank',account_number:'0000000001'}
const op=(n,state)=>({id:id(n),user_id:owner,destination_id:destination,reference:'wallet_payout_'+id(n),amount:3000,fee_budget:200,state,
 actual_fee:['reserved','submitting'].includes(state)?null:100,retained_fee:state==='reversed'?100:null,claimed_at:state==='reserved'?null:at})
const post=(prefix,n,debit,credit,amount)=>({reference:prefix+':'+id(n),user_id:owner,posted_at:at,debit,credit,amount_kobo:amount})
const o=[op(3,'succeeded'),op(4,'reversed'),op(5,'pending'),op(6,'failed'),op(7,'reserved')]
const p=[post('payout',3,'salary','clearing',3000),post('payout-fee',3,'salary','fee',100),
 post('payout',4,'salary','clearing',3000),post('payout-return',4,'clearing','salary',3000),post('payout-fee',4,'salary','fee',100)]
test('settled principal excludes reversals, reserved includes budgets, retained fee is posted',()=>{
 const r=beneficiaryReport(owner,[d],1,o,o.length,p,p.length,'6400')
 assert.equal(r.settledKobo,'3000');assert.equal(r.postedFeeKobo,'200');assert.equal(r.reservedKobo,'6400')
 const x=r.beneficiaries[0];assert.equal(x.accountSuffix,'0001');assert.equal('account_number' in x,false)
 assert.equal(x.recent[4].observedFeeKobo,null);assert.equal(x.recent[2].postedFeeKobo,'0')
})
test('rejects cross-owner, orphan, mismatched and truncated evidence',()=>{
 for(const args of [
 [owner,[d],2,o,o.length,p,p.length,'6400'],[owner,[d],1,o,o.length+1,p,p.length,'6400'],
 [owner,[d],1,o,o.length,p.slice(1),p.length-1,'6400'],[owner,[d],1,o,o.length,p,p.length,'6401'],
 [owner,[d],1,[{...o[0],user_id:id(9)},...o.slice(1)],o.length,p,p.length,'6400'],
 [owner,[d],1,o,o.length,[...p,post('payout',9,'salary','clearing',100)],p.length+1,'6400']
 ])assert.throws(()=>beneficiaryReport(...args))
})
test('empty activity and fee-only reversal are represented without fabricated settlement',()=>{
 assert.deepEqual(beneficiaryReport(owner,[],0,[],0,[],0,'0'),{beneficiaries:[],settledKobo:'0',reservedKobo:'0',postedFeeKobo:'0'})
 const r=beneficiaryReport(owner,[d],1,[op(4,'reversed')],1,[post('payout-fee',4,'salary','fee',100)],1,'0')
 assert.equal(r.settledKobo,'0');assert.equal(r.postedFeeKobo,'100')
})
