import test from 'node:test'
import assert from 'node:assert/strict'
import {reconcileWalletBalance} from '../server/wallet-reconciliation.ts'
const snapshot={salaryLiability:6000,savingsLiability:4000,unsubmittedReserved:1000,
 submittedReserved:3100,providerPendingAmountAndFee:3050,unresolvedCredits:0,unconfirmedSubmissions:0,
 unsettledTerminalTransfers:0,feeExceptions:0,unsupportedMovements:0,statementCoverageVerified:true,
 localRevisionBefore:'rev1',localRevisionAfter:'rev1',
 providerBefore:{available:6950,inTransit:3050},providerAfter:{available:6950,inTransit:3050}}
test('reconciles salary plus savings and pending principal plus fee without double-subtracting reservations',()=>{
 const r=reconcileWalletBalance(snapshot)
 assert.equal(r.state,'matched_snapshot')
 assert.equal(r.liabilityKobo,'10000')
 assert.equal(r.locallySpendableKobo,'1900')
 assert.equal(r.expectedAvailableKobo,'6950')
 assert.equal(r.totalDeltaKobo,'0')
})
test('balance equality alone never clears missing statement or uncertain operations',()=>{
 const r=reconcileWalletBalance({...snapshot,statementCoverageVerified:false,unresolvedCredits:1,unconfirmedSubmissions:1})
 assert.equal(r.state,'hold')
 assert.deepEqual(r.holds,['unresolved_credit','unconfirmed_submission','statement_unverified'])
})
test('equal total with wrong available/transit breakdown is still a mismatch',()=>{
 const b={available:7000,inTransit:3000}
 const r=reconcileWalletBalance({...snapshot,providerBefore:b,providerAfter:b})
 assert.equal(r.totalDeltaKobo,'0')
 assert.equal(r.availableDeltaKobo,'50')
 assert.equal(r.inTransitDeltaKobo,'-50')
 assert.ok(r.holds.includes('balance_mismatch'))
})
test('changing snapshot, oversubscribed salary or excessive transit remain held',()=>{
 const r=reconcileWalletBalance({...snapshot,localRevisionAfter:'rev2',unsubmittedReserved:4000,providerPendingAmountAndFee:3200})
 assert.ok(r.holds.includes('snapshot_changed'))
 assert.ok(r.holds.includes('invalid_reservation'))
 assert.equal(r.state,'hold')
})
test('unsettled terminals, unknown movements and fee discrepancies block a matched balance',()=>{
 const r=reconcileWalletBalance({...snapshot,unsettledTerminalTransfers:1,unsupportedMovements:1,feeExceptions:1})
 assert.equal(r.state,'hold')
 assert.deepEqual(r.holds,['unsettled_transfer','fee_exception','unsupported_movement'])
})
test('rejects noninteger or negative money and preserves precision in total liabilities',()=>{
 assert.throws(()=>reconcileWalletBalance({...snapshot,salaryLiability:1.5}))
 assert.throws(()=>reconcileWalletBalance({...snapshot,savingsLiability:-1}))
 const r=reconcileWalletBalance({...snapshot,salaryLiability:Number.MAX_SAFE_INTEGER,savingsLiability:Number.MAX_SAFE_INTEGER})
 assert.equal(r.liabilityKobo,'18014398509481982')
})
