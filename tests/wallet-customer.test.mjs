import test from 'node:test'
import assert from 'node:assert/strict'
import {salaryAccountView,walletPlanBalances} from '../shared/wallet-customer.ts'
const id=n=>'ba000000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=id(1),registry={user_id:owner,wallet_id:id(2),wallet_reference:'salary_wallet_'+owner,kyc_reference:'fixture-kyc'},kyc={user_id:owner,state:'verified',account_id:null,provider_ref:'fixture-kyc'}
const row={user_id:owner,bank_code:'035',bank:'Fixture Bank',account_number:'0000000001',account_name:'Fixture Customer'}
test('salary account projection exposes only owned bank coordinates',()=>{
 assert.deepEqual(salaryAccountView(owner,registry,kyc,[row],1),{accounts:[{bank:row.bank,accountNumber:row.account_number,accountName:row.account_name}]})
 for(const [w,k,b,n] of [[{...registry,user_id:id(3)},kyc,[row],1],[registry,{...kyc,account_id:id(4)},[row],1],[registry,{...kyc,provider_ref:'other'},[row],1],[registry,kyc,[{...row,user_id:id(3)}],1],[registry,kyc,[row],2],[registry,kyc,[row,row],2]])assert.throws(()=>salaryAccountView(owner,w,k,b,n))
})
test('wallet planning uses exact complete savings projection; no legacy zero fallback',()=>{
 const destinations=[{id:id(1),kind:'wallet'},{id:id(2),kind:'wallet'},{id:id(3),kind:'beneficiary'}]
 const rows=[{id:id(1),balanceKobo:'1250'},{id:id(2),balanceKobo:'0'}]
 assert.deepEqual(walletPlanBalances(destinations,{destinations:rows,totalKobo:'1250'}),{[id(1)]:1250n,[id(2)]:0n})
 for(const report of [{destinations:rows.slice(0,1),totalKobo:'1250'},{destinations:[...rows,rows[0]],totalKobo:'2500'},{destinations:rows,totalKobo:'0'},{destinations:[{id:id(3),balanceKobo:'1250'},rows[1]],totalKobo:'1250'}])assert.throws(()=>walletPlanBalances(destinations,report))
})
