import type {SupabaseClient} from '@supabase/supabase-js'
import {verifyWalletProduct,provisionWallet,recoverProvisionedWallet,readWallet,listWalletMovements,type WalletOwner,type WalletIdentity} from './hepaid-wallet.js'
import {isUuid} from './wallet-route-policy.js'
import {ProviderError,type Config} from './providers.js'
export function walletOnboardingConfiguration(env:Config){
 const flag=env.PAYSPLIT_WALLET_ONBOARDING
 if(flag===undefined||flag==='false')return null
 if(flag!=='true'||env.PAYSPLIT_ACCOUNTING_FENCE!=='true')throw new ProviderError('WALLET_ONBOARDING_CONFIG')
 // Provisioning has its own gate; enabling it must not enable financial recovery routes.
 const key=env.HEPAID_SECRET_KEY
 if(!key?.startsWith('hp_test_sk_')||key.length<=11||!isUuid(env.HEPAID_PRODUCT_ID)||!isUuid(env.HEPAID_ORGANIZATION_ID))throw new ProviderError('WALLET_ONBOARDING_CONFIG')
 return {key,product:{productId:env.HEPAID_PRODUCT_ID,organizationId:env.HEPAID_ORGANIZATION_ID}}
}
export async function enrolledWalletOnboarding(db:SupabaseClient,owner:string){
 const r=await db.from('wallet_onboarding_intents').select('user_id,completed_at').eq('user_id',owner).maybeSingle()
 if(r.error)throw new ProviderError('WALLET_ONBOARDING_READ')
 return r.data?.user_id===owner&&r.data.completed_at===null
}
type Provisioned=Awaited<ReturnType<typeof provisionWallet>>
export type OnboardingPort={
 claim:()=>Promise<unknown>,complete:(wallet:Provisioned)=>Promise<boolean>
}
export async function provisionFreshWallet(port:OnboardingPort,owner:WalletOwner,identity:WalletIdentity,env:Config,reads={
 verify:verifyWalletProduct,create:provisionWallet,recover:recoverProvisionedWallet,balance:readWallet,movements:listWalletMovements
}){
 const cfg=walletOnboardingConfiguration(env)
 if(!cfg)throw new ProviderError('WALLET_ONBOARDING_CONFIG')
 await reads.verify(cfg.key,cfg.product)
 const claim=await port.claim()
 if(claim!=='claimed'&&claim!=='recover')throw new ProviderError('WALLET_ONBOARDING_HELD')
 const wallet=claim==='claimed'?await reads.create(cfg.key,owner,identity):await reads.recover(cfg.key,owner,identity.method)
 if(wallet.customer_id!==owner.customerId||wallet.wallet_reference!=='salary_wallet_'+owner.customerId)throw new ProviderError('WALLET_ONBOARDING_IDENTITY')
 const target={customerId:owner.customerId,id:wallet.wallet_id,reference:wallet.wallet_reference}
 const before=await reads.balance(cfg.key,target)
 if(before.available!==0||before.inTransit!==0)throw new ProviderError('WALLET_ONBOARDING_HELD')
 const rows=await reads.movements(cfg.key,target)
 const after=await reads.balance(cfg.key,target)
 if(rows.length!==0||after.available!==0||after.inTransit!==0)throw new ProviderError('WALLET_ONBOARDING_HELD')
 if(!await port.complete(wallet))throw new ProviderError('WALLET_ONBOARDING_HELD')
 return 'verified' as const
}
export async function completeFreshWallet(db:SupabaseClient,owner:WalletOwner,verifiedReference:string,identity:WalletIdentity,env:Config,allowCreate=true){
 return provisionFreshWallet({
  async claim(){
   if(!allowCreate){
    const i=await db.from('wallet_onboarding_intents').select('claimed_at,kyc_reference,method').eq('user_id',owner.customerId).maybeSingle()
    if(i.error||!i.data?.claimed_at||i.data.kyc_reference!==verifiedReference||i.data.method!==identity.method)return 'held'
   }
   const r=await db.rpc('claim_wallet_onboarding',{owner_id:owner.customerId,verified_reference:verifiedReference,identity_method:identity.method})
   if(r.error)throw new ProviderError('WALLET_ONBOARDING_CLAIM')
   return !allowCreate&&r.data!=='recover'?'held':r.data
  },
  async complete(w){
   const r=await db.rpc('complete_wallet_onboarding',{owner_id:owner.customerId,verified_reference:verifiedReference,identity_method:identity.method,provider_wallet:w.wallet_id,banks:w.accounts})
   if(r.error)throw new ProviderError('WALLET_ONBOARDING_COMPLETE')
   return r.data===true
  }
 },owner,identity,env)
}
