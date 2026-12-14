// Candidate server orchestration: no production route imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WalletTarget,WalletCreditRequest } from './hepaid-wallet.js'
type Receipt = {payment:string,reference:string,wallet:string,amount_kobo:number,paid:string}
type Claim = {id:string,customer:string,wallet_id:string,wallet_reference:string,reference:string,amount:number,narration:string}
type Port = {claim:()=>Promise<Claim|null>,confirm:(receipt:Receipt)=>Promise<void>}
export async function submitClaimedWalletFunding(port:Port,key:string,credit:(key:string,target:WalletTarget,request:WalletCreditRequest)=>Promise<Receipt>) {
 if(!key.startsWith('hp_test_sk_') || key.length<=11) throw Error('Sandbox only')
 const claim=await port.claim()
 if(!claim) return {state:'not_claimed'} as const
 if(claim.reference!=='salary_credit_'+claim.id || claim.wallet_reference!=='salary_wallet_'+claim.customer ||
    !Number.isSafeInteger(claim.amount) || claim.amount<1 || claim.amount>999999999999 ||
    claim.narration!=='PaySplit sandbox salary funding') throw Error('Invalid persisted request; reconciliation required')
 try {
   const receipt=await credit(key,{id:claim.wallet_id,reference:claim.wallet_reference,customerId:claim.customer},
    {reference:claim.reference,amount:claim.amount,narration:claim.narration})
   if(receipt.reference!==claim.reference || receipt.wallet!==claim.wallet_reference || receipt.amount_kobo!==claim.amount)
      throw Error('Unmatched receipt')
   await port.confirm(receipt)
   return {state:'confirmed',payment:receipt.payment} as const
 } catch {
   // A timeout or failed database confirmation must never release the claim.
   return {state:'unconfirmed'} as const
 }
}
export function walletFundingPort(db:SupabaseClient,actor:string,session:string,id:string):Port {
 return {
  async claim(){
   const r=await db.rpc('claim_wallet_funding',{actor_id:actor,session_key:session,request_id:id})
   if(r.error) throw Error('Funding claim unavailable')
   return r.data as Claim|null
  },
  async confirm(receipt){
   const r=await db.rpc('confirm_wallet_funding',{request_id:id,payment_id:receipt.payment,
    payment_reference:receipt.reference,payment_wallet:receipt.wallet,amount_kobo:receipt.amount_kobo,paid_at:receipt.paid})
   if(r.error) throw Error('Provider receipt not persisted')
  }
 }
}
