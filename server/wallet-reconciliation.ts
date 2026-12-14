// Read-only reconciliation candidate; a balanced snapshot is not permission to pay.
export type WalletBalance={available:number,inTransit:number}
export type ReconciliationSnapshot={
 salaryLiability:number,savingsLiability:number,
 // All amounts are kobo. Local unsubmitted reservations remain in available.
 unsubmittedReserved:number,
 // For a provider-confirmed Pending/Processing transfer, amount plus actual fee
 // is in transit; retain its local full reservation until terminal settlement.
 submittedReserved:number,providerPendingAmountAndFee:number,
 unresolvedCredits:number,unconfirmedSubmissions:number,unsettledTerminalTransfers:number,
 feeExceptions:number,unsupportedMovements:number,
 // A verified complete statement is required. Equal balances alone prove nothing
 // about the identity of individual credits or missing offsetting movements.
 statementCoverageVerified:boolean,
 localRevisionBefore:string,localRevisionAfter:string,
 providerBefore:WalletBalance,providerAfter:WalletBalance
}
function integer(v:number,name:string){
 if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid '+name)
 return BigInt(v)
}
export function reconcileWalletBalance(s:ReconciliationSnapshot){
 const salary=integer(s.salaryLiability,'salary liability'),savings=integer(s.savingsLiability,'savings liability')
 const unsent=integer(s.unsubmittedReserved,'unsubmitted reservation'),sent=integer(s.submittedReserved,'submitted reservation')
 const transit=integer(s.providerPendingAmountAndFee,'pending provider amount and fee')
 const beforeAvailable=integer(s.providerBefore.available,'provider available')
 const beforeTransit=integer(s.providerBefore.inTransit,'provider transit')
 const available=integer(s.providerAfter.available,'provider available')
 const actualTransit=integer(s.providerAfter.inTransit,'provider transit')
 const holds:string[]=[]
 for(const [name,value] of [
  ['unresolved_credit',s.unresolvedCredits],['unconfirmed_submission',s.unconfirmedSubmissions],
  ['unsettled_transfer',s.unsettledTerminalTransfers],['fee_exception',s.feeExceptions],
  ['unsupported_movement',s.unsupportedMovements]
 ] as const){if(integer(value,name)>0n)holds.push(name)}
 if(s.statementCoverageVerified!==true)holds.push('statement_unverified')
 if(!s.localRevisionBefore||s.localRevisionBefore!==s.localRevisionAfter||
 beforeAvailable!==available||beforeTransit!==actualTransit)holds.push('snapshot_changed')
 const liability=salary+savings
 if(unsent+sent>salary||transit>sent)holds.push('invalid_reservation')
 const expectedAvailable=liability-transit
 if(expectedAvailable<0n)holds.push('invalid_liability')
 const availableDelta=available-expectedAvailable
 const transitDelta=actualTransit-transit
 const totalDelta=available+actualTransit-liability
 if(availableDelta!==0n||transitDelta!==0n||totalDelta!==0n)holds.push('balance_mismatch')
 return {
  state:holds.length?'hold' as const:'matched_snapshot' as const,
  holds,
  // Strings preserve precision for sums beyond JS safe-integer range.
  liabilityKobo:liability.toString(),
  locallySpendableKobo:(salary-unsent-sent).toString(),
  expectedAvailableKobo:expectedAvailable.toString(),
  expectedInTransitKobo:transit.toString(),
  availableDeltaKobo:availableDelta.toString(),
  inTransitDeltaKobo:transitDelta.toString(),
  totalDeltaKobo:totalDelta.toString()
 }
}
