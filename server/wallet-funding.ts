// Candidate server orchestration: no production route imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WalletTarget,WalletCreditRequest,ProductIdentity } from './hepaid-wallet.js'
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
   const r=await db.rpc('claim_reviewed_wallet_funding',{actor_id:actor,session_key:session,request_id:id})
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

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
type FundingConfiguration={key:string,product:ProductIdentity}
export function fundingConfiguration(env:Record<string,string|undefined>):FundingConfiguration|null {
 if(env.PAYSPLIT_WALLET_FUNDING===undefined||env.PAYSPLIT_WALLET_FUNDING==='false')return null
 if(env.PAYSPLIT_WALLET_FUNDING!=='true'||env.PAYSPLIT_ACCOUNTING_FENCE!=='true'||
 env.PAYSPLIT_WALLET_RECOVERY!=='true'||!env.HEPAID_SECRET_KEY?.startsWith('hp_test_sk_')||
 env.HEPAID_SECRET_KEY.length<=11||!uuid(env.HEPAID_PRODUCT_ID)||!uuid(env.HEPAID_ORGANIZATION_ID))
 throw Error('Invalid wallet funding configuration')
 return {key:env.HEPAID_SECRET_KEY,product:{productId:env.HEPAID_PRODUCT_ID,organizationId:env.HEPAID_ORGANIZATION_ID}}
}
type FundingProvider={
 verify:(key:string,expected:ProductIdentity)=>Promise<ProductIdentity>,
 credit:(key:string,target:WalletTarget,request:WalletCreditRequest)=>Promise<Receipt>
}
// No HTTP route invokes this candidate. Verify pinned Test product before
// claiming; after a claim, never retry a provider write or reset its state.
export async function submitReviewedWalletFunding(port:Port,requestId:string,env:Record<string,string|undefined>,provider:FundingProvider){
 const cfg=fundingConfiguration(env)
 if(!cfg)return {state:'disabled'} as const
 if(!uuid(requestId))throw Error('Invalid request')
 const verified=await provider.verify(cfg.key,cfg.product)
 if(verified.productId!==cfg.product.productId||verified.organizationId!==cfg.product.organizationId)
 throw Error('Unmatched sandbox product')
 return submitClaimedWalletFunding({
  async claim(){
   const c=await port.claim()
   if(c&&(c.id!==requestId||!uuid(c.customer)||!uuid(c.wallet_id)))throw Error('Unmatched claim; reconciliation required')
   return c
  },
  async confirm(receipt){
   if(!uuid(receipt.payment)||typeof receipt.paid!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(receipt.paid)
   ||!Number.isFinite(Date.parse(receipt.paid)))throw Error('Invalid provider receipt')
   await port.confirm(receipt)
  }
 },cfg.key,provider.credit)
}
