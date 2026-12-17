import test from 'node:test'
import assert from 'node:assert/strict'
import {projectSimulation,simulationStatement,simulationReview} from '../shared/simulation-projection.ts'
import {parseHistory} from '../shared/transaction-directory.ts'
import {parseAnalytics} from '../shared/wallet-analytics.ts'
import {walletPlanBalances} from '../shared/wallet-customer.ts'
import {walletStatementCsv} from '../shared/wallet-statement.ts'
const id=n=>'e5100000-0000-4000-8000-'+String(n).padStart(12,'0')
const credit={id:id(1),amount_kobo:50000000,credited_at:'2026-12-15T10:00:00Z',cycle:'2026-12',run:{trigger_kind:'manual',executed_at:'2026-12-15T10:01:00Z',remaining_kobo:17500000},allocations:[{destination_id:id(2),destination_name:'Savings',destination_kind:'wallet',requested_kobo:10000000,amount_kobo:10000000,status:'planned'},{destination_id:id(3),destination_name:'Emergency',destination_kind:'wallet',requested_kobo:7500000,amount_kobo:7500000,status:'planned'},{destination_id:id(4),destination_name:'Family',destination_kind:'beneficiary',requested_kobo:15000000,amount_kobo:15000000,status:'planned'}]}
const report={state:'ready',mode:'simulation',received_kobo:'50000000',available_kobo:'17500000',savings_kobo:'17500000',beneficiary_kobo:'15000000',truncated:false,credits:[credit]}
const destinations=[{id:id(2),kind:'wallet',name:'Savings',category:'Savings',note:'',target_kobo:20000000},{id:id(3),kind:'wallet',name:'Emergency',category:'Emergency',note:'',target_kobo:null},{id:id(4),kind:'beneficiary',name:'Family',category:'Family',bank:'Fixture',account_number:'0000000001',note:'',target_kobo:null}]
const profile={payday:30,expected_kobo:50000000}
const now=new Date('2026-12-15T12:00:00Z')
test('same dashboard, destination, history and statement contracts project the existing simulation',()=>{
 const p=projectSimulation(report,destinations,profile,now)
 const a=parseAnalytics({...p.analytics,balances:{...p.analytics.balances,mode:'wallet',state:'available'}})
 assert.equal(a.balances.spendable_kobo,'17500000')
 assert.equal(a.balances.savings_kobo,'17500000')
 assert.equal(a.months.at(-1).net,'50000000')
 assert.equal(a.months.at(-1).sent,'15000000')
 assert.equal(walletPlanBalances(destinations,p.savings)[id(2)],10000000n)
 assert.equal(p.beneficiaries.beneficiaries[0].settledKobo,'15000000')
 assert.equal(parseHistory(p.history).rows.length,4)
 assert.ok(parseHistory(p.history).rows.every(r=>r.simulation&&r.reference.startsWith('sim:')))
 assert.throws(()=>parseHistory({...p.history,simulation:false}))
 const s=simulationStatement(p.entries,'2026-12-01','2026-12-15')
 assert.equal(s.closingKobo,'17500000')
 assert.ok(walletStatementCsv(s).includes('SIMULATED'))
 assert.equal(p.splits.rows[0].lines.length,3)
})
test('does not substitute incomplete or inconsistent simulated balances',()=>{
 assert.throws(()=>projectSimulation({...report,truncated:true},destinations,profile,now))
 assert.throws(()=>projectSimulation({...report,available_kobo:'0'},destinations,profile,now))
})
test('manual split view preserves beneficiary allocations',()=>{
 const p=simulationReview({state:'ready',credit_id:id(1),revision:'a'.repeat(32),amount_kobo:50000000,remaining_kobo:17500000,lines:credit.allocations})
 assert.equal(p.lines[2].state,'beneficiary')
})
