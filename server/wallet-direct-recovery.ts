// Staged server-only recovery. No route imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WalletTarget,WalletCreditRequest,WalletMovement,ProductIdentity } from './hepaid-wallet.js'
type Receipt={payment:string,reference:string,wallet:string,amount_kobo:number,paid:string}
type Evidence={payment:string,movement:string,reference:string,net_kobo:number,fee_kobo:number}
type Funding={id:string,customer:string,wallet_id:string,wallet_reference:string,reference:string,amount:number,narration:string,state:string,provider_payment:string|null}
type Port={load:()=>Promise<Funding|null>,commit:(receipt:Receipt,evidence:Evidence)=>Promise<string>}
type Reads={
 verify:(key:string,expected:ProductIdentity)=>Promise<ProductIdentity>,
 recover:(key:string,target:WalletTarget,request:WalletCreditRequest)=>Promise<Receipt>,
 movements:(key:string,target:WalletTarget)=>Promise<WalletMovement[]>,
 match:(rows:WalletMovement[],receipt:Receipt)=>Evidence
}
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
export async function recoverClaimedFunding(port:Port,key:string,expected:ProductIdentity,reads:Reads){
 if(!key.startsWith('hp_test_sk_')||key.length<=11)throw Error('Sandbox only')
 const row=await port.load()
 if(!row||!['submitting','confirmed'].includes(row.state))return {state:'not_claimed'} as const
 if(!uuid(row.id)||!uuid(row.customer)||!uuid(row.wallet_id)||
 row.reference!=='salary_credit_'+row.id||row.wallet_reference!=='salary_wallet_'+row.customer||
 !Number.isSafeInteger(row.amount)||row.amount<1||row.amount>999999999999||
 row.narration!=='PaySplit sandbox salary funding')throw Error('Invalid persisted request')
 const target={id:row.wallet_id,customerId:row.customer,reference:row.wallet_reference}
 const request={reference:row.reference,amount:row.amount,narration:row.narration}
 try{
  const identity=await reads.verify(key,expected)
  if(identity.productId!==expected.productId||identity.organizationId!==expected.organizationId)throw Error('Wrong product')
  const receipt=await reads.recover(key,target,request)
  if(!uuid(receipt.payment)||receipt.reference!==request.reference||receipt.wallet!==target.reference||
    receipt.amount_kobo!==request.amount||!Number.isFinite(Date.parse(receipt.paid))||
    (row.state==='confirmed'&&row.provider_payment!==receipt.payment))throw Error('Unmatched credit')
  const evidence=reads.match(await reads.movements(key,target),receipt)
  if(evidence.payment!==receipt.payment||evidence.reference!==receipt.reference||!uuid(evidence.movement)||
   evidence.net_kobo!==receipt.amount_kobo||evidence.fee_kobo!==0)throw Error('Unmatched statement')
  const result=await port.commit(receipt,evidence)
  if(result!==receipt.payment)throw Error('Unmatched persisted payment')
  return {state:'posted',payment:result} as const
 }catch{
  // No POST, reset, inferred failure or alternate reference on any error.
  return {state:'reconciliation_required'} as const
 }
}
export function directRecoveryPort(db:SupabaseClient,id:string):Port{
 return {
  async load(){
   const r=await db.from('wallet_salary_funding').select('id,customer,wallet_id,wallet_reference,reference,amount,narration,state,provider_payment').eq('id',id).maybeSingle()
   if(r.error)throw Error('Funding recovery unavailable')
   return r.data as Funding|null
  },
  async commit(receipt,evidence){
   const r=await db.rpc('recover_and_post_wallet_credit',{request_id:id,provider_id:receipt.payment,
    provider_reference:receipt.reference,provider_wallet:receipt.wallet,amount_kobo:receipt.amount_kobo,paid:receipt.paid,
    statement_movement:evidence.movement,statement_reference:evidence.reference,statement_amount:evidence.net_kobo,statement_fee:evidence.fee_kobo})
   if(r.error||typeof r.data!=='string')throw Error('Recovery transaction unavailable')
   return r.data
  }
 }
}
