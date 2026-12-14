// Candidate provider-submission gate. No API route or scheduler invokes it.
import type {SupabaseClient} from '@supabase/supabase-js'
import type {WalletTarget,WalletMovement,ProductIdentity,WalletCreditRequest} from './hepaid-wallet.js'
import {normalizeDispatchStatement} from './wallet-dispatch-gate.js'
import {fundingConfiguration,submitReviewedWalletFunding,walletFundingPort} from './wallet-funding.js'
type Claim=NonNullable<Awaited<ReturnType<ReturnType<typeof walletFundingPort>['claim']>>>
type Receipt={payment:string,reference:string,wallet:string,amount_kobo:number,paid:string}
export type FundingSubmissionSnapshot={owner:string,wallet_id:string,wallet_reference:string,blocked:boolean,salary:number,savings:number,reserved:number,request:string,amount:number,revision:string,cycle:string,movements:unknown[]}
type Port={snapshot:()=>Promise<FundingSubmissionSnapshot|null>,claim:(snapshot:FundingSubmissionSnapshot,observed:string,available:number,inTransit:number,movements:unknown[])=>Promise<Claim|null>,confirm:(receipt:Receipt)=>Promise<void>}
type Provider={verify:(key:string,expected:ProductIdentity)=>Promise<ProductIdentity>,balance:(key:string,target:WalletTarget)=>Promise<{available:number,inTransit:number}>,movements:(key:string,target:WalletTarget)=>Promise<WalletMovement[]>,credit:(key:string,target:WalletTarget,request:WalletCreditRequest)=>Promise<Receipt>}
export async function submitReconciledFunding(port:Port,owner:string,requestId:string,env:Record<string,string|undefined>,provider:Provider){
 const cfg=fundingConfiguration(env)
 if(!cfg)return {state:'disabled'} as const
 // An additional gate prevents accidental use of the prior funding flag.
 if(env.PAYSPLIT_WALLET_SUBMISSION!=='true'||env.PAYSPLIT_WALLET_ADMIN!=='true')return {state:'disabled'} as const
 const observed=new Date().toISOString()
 const snap=await port.snapshot()
 if(!snap||snap.owner!==owner||snap.request!==requestId||snap.blocked!==false||
 snap.wallet_reference!=='salary_wallet_'+owner||![snap.salary,snap.savings,snap.reserved,snap.amount].every(x=>Number.isSafeInteger(x)&&x>=0)||snap.amount<1)
 return {state:'not_claimed'} as const
 const target={customerId:owner,id:snap.wallet_id,reference:snap.wallet_reference}
 return submitReviewedWalletFunding({
  async claim(){
   try{
    const before=await provider.balance(cfg.key,target)
    if(!Number.isSafeInteger(before.available)||before.available<0||before.inTransit!==0)return null
    const rows=await provider.movements(cfg.key,target)
    const after=await provider.balance(cfg.key,target)
    if(before.available!==after.available||before.inTransit!==after.inTransit||
     BigInt(after.available)!==BigInt(snap.salary)+BigInt(snap.savings))return null
    const normalized=normalizeDispatchStatement(rows,after.available)
    // RPC errors may mean the claim committed; never collapse them into a safe hold.
    return await port.claim(snap,observed,after.available,after.inTransit,normalized).then(c=>{
     if(c&&(c.customer!==owner||c.wallet_id!==snap.wallet_id||c.amount!==snap.amount))throw Error('Unmatched claim')
     return c
    }).catch(()=>{throw Error('Claim outcome unknown')})
   }catch(e){if(e instanceof Error&&e.message==='Claim outcome unknown')throw e;return null}
  },
  confirm:port.confirm
 },requestId,env,provider)
}
export function reconciledFundingPort(db:SupabaseClient,actor:string,session:string,owner:string,id:string):Port{
 const args={actor_id:actor,session_key:session,owner_id:owner,request_id:id}
 return {
  async snapshot(){const r=await db.rpc('wallet_funding_submission_snapshot',args);if(r.error)throw Error('Funding snapshot unavailable');return r.data as FundingSubmissionSnapshot|null},
  async claim(snapshot,observed,available,inTransit,movements){
   const r=await db.rpc('claim_reconciled_wallet_funding',{...args,reviewed:snapshot,observed_at:observed,provider_available:available,provider_in_transit:inTransit,statement_movements:movements})
   if(r.error)throw Error('Funding claim outcome unknown; reconcile')
   return r.data as Claim|null
  },
  confirm:walletFundingPort(db,actor,session,id).confirm
 }
}
