// Staged GET-only payout recovery; no production route imports this module.
import type {SupabaseClient} from '@supabase/supabase-js'
import type {WalletTarget,WalletPayoutRequest,WalletMovement,ProductIdentity,parseWalletPayout} from './hepaid-wallet.js'
type Receipt=ReturnType<typeof parseWalletPayout>
type Row={id:string,user_id:string,wallet_id:string,wallet_reference:string,reference:string,bank_code:string,
 account_number:string,account_name:string,amount:number,fee_budget:number,state:string,provider_payment:string|null,narration:string}
type Evidence={debit:string|null,refund:string|null,retainedFee:number|null}
type Port={load:()=>Promise<Row|null>,commit:(r:Receipt,e:Evidence)=>Promise<string>}
type Reads={verify:(key:string,expected:ProductIdentity)=>Promise<ProductIdentity>,
 transfer:(key:string,target:WalletTarget,request:WalletPayoutRequest)=>Promise<Receipt>,
 movements:(key:string,target:WalletTarget)=>Promise<WalletMovement[]>}
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
export const PAYOUT_NARRATION='PaySplit sandbox beneficiary payout'
export function matchPayoutMovements(rows:readonly WalletMovement[],r:Receipt):Evidence{
 if(!money(r.amount)||r.amount===0||!money(r.fee))throw Error('Invalid payout amount')
 const matches=rows.filter(x=>x.reference===r.reference)
 const debits=matches.filter(x=>x.type==='Withdrawal')
 const refunds=matches.filter(x=>x.type==='WithdrawalReturned'||x.type==='WithdrawalReversed')
 if(debits.length!==1||!id(debits[0].id)||BigInt(debits[0].amount)!==-(BigInt(r.amount)+BigInt(r.fee))||
  debits[0].fee!==r.fee)throw Error('Unmatched withdrawal')
 if(r.status==='Pending'||r.status==='Processing'||r.status==='Succeeded'){
  if(matches.length!==1)throw Error('Conflicting withdrawal history')
  return {debit:debits[0].id,refund:null,retainedFee:null}
 }
 if(r.status!=='Failed'&&r.status!=='Reversed')throw Error('Invalid transfer status')
 if(matches.length!==2||refunds.length!==1||!id(refunds[0].id)||refunds[0].id===debits[0].id||
 Date.parse(refunds[0].createdAt)<Date.parse(debits[0].createdAt))throw Error('Unmatched refund')
 const refund=refunds[0]
 if(r.status==='Failed'){
  if(refund.type!=='WithdrawalReturned'||BigInt(refund.amount)!==BigInt(r.amount)+BigInt(r.fee)||refund.fee!==r.fee)
   throw Error('Unmatched failure refund')
  return {debit:debits[0].id,refund:refund.id,retainedFee:null}
 }
 if(refund.type!=='WithdrawalReversed'||refund.amount!==r.amount||refund.fee!==0)throw Error('Unmatched reversal')
 return {debit:debits[0].id,refund:refund.id,retainedFee:r.fee}
}
export async function recoverClaimedPayout(port:Port,key:string,expected:ProductIdentity,reads:Reads){
 if(!key.startsWith('hp_test_sk_')||key.length<=11)throw Error('Sandbox only')
 const row=await port.load()
 if(!row||row.state==='reserved')return {state:'not_claimed'} as const
 if(!['submitting','pending','processing','succeeded','failed','reversed'].includes(row.state)||
 !id(row.id)||!id(row.user_id)||!id(row.wallet_id)||row.reference!=='wallet_payout_'+row.id||
 row.wallet_reference!=='salary_wallet_'+row.user_id||row.narration!==PAYOUT_NARRATION||
 !money(row.amount)||row.amount<100||row.amount>10000000000||!money(row.fee_budget)||
 !Number.isSafeInteger(row.amount+row.fee_budget))throw Error('Invalid persisted payout')
 const target={id:row.wallet_id,customerId:row.user_id,reference:row.wallet_reference}
 const request={reference:row.reference,amount:row.amount,reservedFee:row.fee_budget,narration:row.narration,
 recipient:{bankCode:row.bank_code,accountNumber:row.account_number,accountName:row.account_name}}
 try{
  const p=await reads.verify(key,expected)
  if(p.productId!==expected.productId||p.organizationId!==expected.organizationId)throw Error('Wrong product')
  const r=await reads.transfer(key,target,request)
  if(!id(r.payment)||r.reference!==row.reference||r.sourceWallet!==row.wallet_reference||r.amount!==row.amount||
  !money(r.fee)||r.fee>row.fee_budget||r.feeExceedsReservation||
  (row.provider_payment!==null&&row.provider_payment!==r.payment))throw Error('Unmatched transfer')
  const evidence=matchPayoutMovements(await reads.movements(key,target),r)
  const result=await port.commit(r,evidence)
  if(result!=='settled')return {state:'reconciliation_required'} as const
  return {state:'settled',status:r.status,payment:r.payment} as const
 }catch{return {state:'reconciliation_required'} as const}
}
export function payoutRecoveryPort(db:SupabaseClient,operation:string):Port{
 return {
  async load(){
   const r=await db.from('wallet_payout_reservations').select('id,user_id,wallet_reference,reference,bank_code,account_number,account_name,amount,fee_budget,state,provider_payment,narration').eq('id',operation).maybeSingle()
   if(r.error)throw Error('Payout recovery unavailable')
   if(!r.data)return null
   const w=await db.from('salary_wallet_registry').select('wallet_id').eq('user_id',r.data.user_id).single()
   if(w.error||!w.data)throw Error('Wallet unavailable')
   return {...r.data,wallet_id:w.data.wallet_id} as Row
  },
  async commit(r,e){
   const x=await db.rpc('recover_wallet_payout',{operation,provider_id:r.payment,provider_reference:r.reference,
   source_wallet:r.sourceWallet,principal:r.amount,fee:r.fee,outcome:r.status.toLowerCase(),
   debit_movement:e.debit,refund_movement:e.refund,retained_fee:e.retainedFee})
   if(x.error||typeof x.data!=='string')throw Error('Settlement unavailable')
   return x.data
  }
 }
}
