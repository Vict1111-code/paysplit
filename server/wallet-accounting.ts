// Staged, pure accounting contract. No provider calls or database mutations.
const MAX_MONEY=999999999999
function money(value:number,name:string) {
 if(!Number.isSafeInteger(value)||value<0||value>MAX_MONEY)throw Error('Invalid '+name)
 return value
}
function total(a:number,b:number) { return money(a+b,'total') }
export type WalletRule={
 id:string,kind:'wallet'|'beneficiary',method:'fixed'|'percentage',value:number,
 // Rules MUST be supplied in DB order: priority, creation time, destination ID.
 // A fee budget must be supplied for every eligible beneficiary from a verified policy.
 feeBudget:number|null
}
export type WalletPlanLine={
 id:string,requested:number,feeReserved:number,state:'wallet'|'payout'|'skipped',
 reason:'zero'|'provider_limit'|'insufficient'|null
}
export function planWalletSalary(gross:number,net:number|null,rules:readonly WalletRule[]) {
 money(gross,'gross')
 if(gross===0||net===null)throw Error('Verified net salary required')
 money(net,'net')
 if(net>gross)throw Error('Net exceeds gross')
 let remaining=net
 const seen=new Set<string>()
 const lines:WalletPlanLine[]=[]
 for(const rule of rules){
  if(!rule.id||seen.has(rule.id))throw Error('Invalid or duplicate rule')
  seen.add(rule.id)
  if(rule.kind!=='wallet'&&rule.kind!=='beneficiary')throw Error('Invalid destination')
  if(rule.method!=='fixed'&&rule.method!=='percentage')throw Error('Invalid rule method')
  money(rule.value,'rule value')
  if(rule.value===0||(rule.method==='percentage'&&rule.value>10000))throw Error('Invalid rule value')
  const requested=rule.method==='fixed'?rule.value:Number(BigInt(gross)*BigInt(rule.value)/10000n)
  const skipped=(reason:WalletPlanLine['reason'])=>lines.push({id:rule.id,requested,feeReserved:0,state:'skipped',reason})
  if(requested===0){skipped('zero');continue}
  if(rule.kind==='beneficiary'&&(requested<100||requested>10000000000)){skipped('provider_limit');continue}
  if(requested>remaining){skipped('insufficient');continue}
  let fee=0
  if(rule.kind==='beneficiary'){
   if(rule.feeBudget===null)throw Error('Verified payout fee budget required')
   fee=money(rule.feeBudget,'fee budget')
  }
  if(fee>remaining-requested){skipped('insufficient');continue}
  remaining-=requested+fee
  lines.push({id:rule.id,requested,feeReserved:fee,state:rule.kind==='wallet'?'wallet':'payout',reason:null})
 }
 return {gross,net,customerDepositFee:gross-net,remaining,lines}
}
export type PayoutStatus='Pending'|'Processing'|'Succeeded'|'Failed'|'Reversed'
export type PayoutSnapshot={
 status:'Reserved'|PayoutStatus, fee:number|null, principalPosted:number, feePosted:number, reserved:number
}
export function reserveWalletPayout(amount:number,feeBudget:number):PayoutSnapshot{
 money(amount,'amount');money(feeBudget,'fee budget')
 if(amount<100||amount>10000000000)throw Error('Provider transfer amount outside limits')
 return {status:'Reserved',fee:null,principalPosted:0,feePosted:0,reserved:total(amount,feeBudget)}
}
export type PayoutObservation={status:PayoutStatus,fee:number, reversalFeeRetained?:number}
export function settleWalletPayout(amount:number,feeBudget:number,previous:PayoutSnapshot,observation:PayoutObservation) {
 const initial=reserveWalletPayout(amount,feeBudget)
 const fee=money(observation.fee,'provider fee')
 const hold=(reason:string)=>({kind:'hold' as const,reason})
 const states=['Reserved','Pending','Processing','Succeeded','Failed','Reversed']
 if(!states.includes(previous.status))throw Error('Invalid stored status')
 for(const value of [previous.principalPosted,previous.feePosted,previous.reserved])money(value,'stored posting')
 if(previous.status==='Reserved'){
  if(previous.fee!==null||previous.principalPosted!==0||previous.feePosted!==0||previous.reserved!==initial.reserved)
   throw Error('Invalid reservation')
 }else{
  if(previous.fee===null)throw Error('Missing prior provider fee')
  money(previous.fee,'stored fee')
  if(previous.fee>feeBudget)throw Error('Invalid stored fee')
  const inflight=previous.status==='Pending'||previous.status==='Processing'
  if(previous.reserved!==(inflight?initial.reserved:0)||
    previous.principalPosted!==(previous.status==='Succeeded'?amount:0)||
    (previous.status==='Succeeded'?previous.feePosted!==previous.fee:
      previous.status==='Reversed'?(previous.feePosted!==0&&previous.feePosted!==previous.fee):previous.feePosted!==0))
    throw Error('Invalid stored posting')
 }
 if(!['Pending','Processing','Succeeded','Failed','Reversed'].includes(observation.status))
   throw Error('Invalid provider status')
 if(fee>feeBudget)return hold('fee_exceeds_reservation')
 if(previous.fee!==null&&previous.fee!==fee)return hold('provider_fee_changed')
 const status=observation.status
 const allowed:Record<PayoutSnapshot['status'],readonly PayoutStatus[]>={
  Reserved:['Pending','Processing','Succeeded','Failed','Reversed'],
  Pending:['Pending','Processing','Succeeded','Failed','Reversed'],
  Processing:['Processing','Succeeded','Failed','Reversed'],
  Succeeded:['Succeeded','Reversed'],Failed:['Failed'],Reversed:['Reversed']
 }
 if(!allowed[previous.status].includes(status))return hold('conflicting_transition')
 let principalPosted=0,feePosted=0,reserved=0
 if(status==='Pending'||status==='Processing')reserved=initial.reserved
 if(status==='Succeeded'){principalPosted=amount;feePosted=fee}
 if(status==='Reversed'){
  // Require an actual statement-backed result; the provider's wallet reversal
  // documentation is ambiguous about whether the fee is retained.
  if(observation.reversalFeeRetained===undefined)return hold('reversal_fee_unverified')
  const retained=money(observation.reversalFeeRetained,'retained fee')
  if(retained!==0&&retained!==fee)return hold('unexpected_reversal_fee')
  feePosted=retained
  if(previous.status==='Reversed'&&previous.feePosted!==retained)return hold('conflicting_reversal_fee')
 }
 const next:PayoutSnapshot={status,fee,principalPosted,feePosted,reserved}
 // Signed debit deltas: positive = expense, negative = refund. Caller must
 // apply journal deltas and persist the snapshot in ONE database transaction.
 return {kind:'settle' as const,next,principalDelta:principalPosted-previous.principalPosted,
  feeDelta:feePosted-previous.feePosted,reservationDelta:reserved-previous.reserved}
}
