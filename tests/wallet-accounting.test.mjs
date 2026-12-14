import test from 'node:test'
import assert from 'node:assert/strict'
import {planWalletSalary,reserveWalletPayout,settleWalletPayout} from '../server/wallet-accounting.ts'
const rule=(id,kind,method,value,feeBudget=null)=>({id,kind,method,value,feeBudget})
test('salary allocation uses gross percentage, net capacity and fees in supplied priority order',()=>{
 const p=planWalletSalary(60000000,59900000,[
  rule('family','beneficiary','fixed',10000000,10000),
  rule('second','beneficiary','fixed',5000000,5000),
  rule('savings','wallet','fixed',20000000),
  rule('emergency','wallet','percentage',1000)])
 assert.equal(p.customerDepositFee,100000)
 assert.equal(p.lines[3].requested,6000000)
 assert.equal(p.remaining,18885000)
 assert.equal(p.lines.reduce((sum,l)=>sum+l.requested+l.feeReserved,0)+p.remaining,p.net)
})
test('skip unaffordable rules in full and continue, retain rounding remainder',()=>{
 const p=planWalletSalary(10000,9000,[rule('too-big','wallet','fixed',9500),
  rule('fee','beneficiary','fixed',8950,100),rule('small','wallet','percentage',5000)])
 assert.deepEqual(p.lines.map(l=>l.state),['skipped','skipped','wallet'])
 assert.equal(p.remaining,4000)
 const pennies=planWalletSalary(3,3,[rule('a','wallet','percentage',5000),rule('b','wallet','percentage',5000)])
 assert.equal(pennies.remaining,1)
})
test('unknown net or eligible fee policy fail closed, invalid values and duplicate rules rejected',()=>{
 assert.throws(()=>planWalletSalary(10000,null,[]))
 assert.throws(()=>planWalletSalary(10000,10001,[]))
 assert.throws(()=>planWalletSalary(10000,10000,[rule('a','beneficiary','fixed',5000)]))
 assert.throws(()=>planWalletSalary(10000,10000,[rule('a','wallet','fixed',1.5)]))
 assert.throws(()=>planWalletSalary(10000,10000,[rule('a','wallet','fixed',1),rule('a','wallet','fixed',1)]))
 assert.equal(planWalletSalary(10000,10000,[rule('a','beneficiary','fixed',99)]).lines[0].reason,'provider_limit')
})
test('pending keeps full reservation; success posts principal and actual fee exactly once',()=>{
 const a=reserveWalletPayout(10000,500)
 const p=settleWalletPayout(10000,500,a,{status:'Pending',fee:200})
 assert.equal(p.next.reserved,10500)
 const s=settleWalletPayout(10000,500,p.next,{status:'Succeeded',fee:200})
 assert.deepEqual([s.principalDelta,s.feeDelta,s.reservationDelta],[10000,200,-10500])
 const replay=settleWalletPayout(10000,500,s.next,{status:'Succeeded',fee:200})
 assert.deepEqual([replay.principalDelta,replay.feeDelta,replay.reservationDelta],[0,0,0])
})
test('failed transfer releases reservation without expense; late conflicting outcome holds',()=>{
 const a=reserveWalletPayout(10000,500)
 const f=settleWalletPayout(10000,500,a,{status:'Failed',fee:200})
 assert.deepEqual([f.principalDelta,f.feeDelta,f.reservationDelta],[0,0,-10500])
 assert.equal(settleWalletPayout(10000,500,f.next,{status:'Succeeded',fee:200}).kind,'hold')
})
test('reversal requires fee evidence and refunds principal, and optionally fee, exactly once',()=>{
 const s=settleWalletPayout(10000,500,reserveWalletPayout(10000,500),{status:'Succeeded',fee:200})
 assert.equal(settleWalletPayout(10000,500,s.next,{status:'Reversed',fee:200}).reason,'reversal_fee_unverified')
 for(const retained of [0,200]){
  const r=settleWalletPayout(10000,500,s.next,{status:'Reversed',fee:200,reversalFeeRetained:retained})
  assert.deepEqual([r.principalDelta,r.feeDelta],[-10000,retained-200])
  const replay=settleWalletPayout(10000,500,r.next,{status:'Reversed',fee:200,reversalFeeRetained:retained})
  assert.deepEqual([replay.principalDelta,replay.feeDelta],[0,0])
 }
})
test('fee overrun or change is a reconciliation hold, not a synthetic failure',()=>{
 const a=reserveWalletPayout(10000,500)
 assert.equal(settleWalletPayout(10000,500,a,{status:'Succeeded',fee:501}).reason,'fee_exceeds_reservation')
 const p=settleWalletPayout(10000,500,a,{status:'Pending',fee:200})
 assert.equal(settleWalletPayout(10000,500,p.next,{status:'Succeeded',fee:201}).reason,'provider_fee_changed')
})
