import type {SupabaseClient} from '@supabase/supabase-js'
import {manualReview} from '../shared/wallet-manual.js'
import {recoveryConfiguration,isUuid} from './wallet-route-policy.js'
import {claimWithReconciliation} from './wallet-dispatch-gate.js'
import {verifyWalletProduct,readWallet,listWalletMovements} from './hepaid-wallet.js'
export function manualConfig(env:Record<string,string|undefined>){
 if(env.PAYSPLIT_WALLET_MANUAL===undefined||env.PAYSPLIT_WALLET_MANUAL==='false')return null
 if(env.PAYSPLIT_WALLET_MANUAL!=='true')throw Error('Manual configuration invalid')
 const cfg=recoveryConfiguration(env)
 if(!cfg)throw Error('Recovery required')
 return cfg
}
async function snapshot(db:SupabaseClient,owner:string){
 const r=await db.rpc('wallet_manual_split_snapshot',{owner_id:owner})
 if(r.error)throw Error('Manual review unavailable')
 return r.data
}
export async function reviewManual(db:SupabaseClient,owner:string,env=process.env){
 if(!manualConfig(env))return {state:'disabled'} as const
 return manualReview(owner,await snapshot(db,owner))
}
export async function runManual(db:SupabaseClient,owner:string,body:unknown,env=process.env,reads={verify:verifyWalletProduct,balance:readWallet,movements:listWalletMovements}){
 const cfg=manualConfig(env)
 if(!cfg)return {state:'disabled'}
 if(!body||typeof body!=='object')return {state:'held'}
 const b=body as Record<string,unknown>
 if(b.confirm!==true||!isUuid(b.payment)||typeof b.revision!=='string'||!/^[a-f0-9]{64}$/.test(b.revision))return {state:'held'}
 const s=await snapshot(db,owner),v=manualReview(owner,s)
 if(v.state!=='ready'||!v.canExecute||v.revision!==b.revision||v.payment!==b.payment||!isUuid(s.wallet_id)||s.wallet_reference!=='salary_wallet_'+owner)return {state:'held'}
 const outcome=await claimWithReconciliation({async snapshot(){return s},async claim(reviewed,observedAt,available,inTransit,movements){
  const r=await db.rpc('execute_reconciled_wallet_manual',{owner_id:owner,reviewed,observed_at:observedAt,provider_available:available,provider_in_transit:inTransit,statement_movements:movements})
  if(r.error||r.data?.state!=='executed'||r.data.payment!==v.payment)return null
  return r.data
 }},cfg.key,{customerId:owner,id:s.wallet_id,reference:s.wallet_reference},cfg.product,reads)
 return {state:outcome.state==='claimed'?'executed':'held'}
}
export async function ownSplitHistory(db:SupabaseClient,owner:string){
 const r=await db.rpc('wallet_split_history',{owner_id:owner})
 if(r.error||!Array.isArray(r.data))throw Error('Split history unavailable')
 return {rows:r.data}
}
