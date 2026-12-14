import type {SupabaseClient} from '@supabase/supabase-js'
import {runRecoveryJob,workerEnabled,type Lease,type Outcome} from './wallet-recovery-job.js'
import {recoveryConfiguration,isUuid} from './wallet-route-policy.js'
import {recoverWalletOwnerBatch} from './wallet-recovery-routes.js'
export async function runWalletRecoveryWorker(db:SupabaseClient){
 if(!workerEnabled(process.env.PAYSPLIT_WALLET_WORKER))return {state:'disabled' as const}
 if(!recoveryConfiguration(process.env))throw Error('Wallet recovery disabled')
 return runRecoveryJob({
  async claim(){
   const r=await db.rpc('claim_wallet_recovery_owner')
   if(r.error)throw Error('Recovery queue unavailable')
   if(r.data===null)return null
   if(!isUuid(r.data?.owner)||!isUuid(r.data?.token))throw Error('Invalid recovery lease')
   return r.data as Lease
  },
  async run(owner):Promise<Outcome>{return recoverWalletOwnerBatch(db,owner)},
  async finish(lease,outcome){
   const r=await db.rpc('finish_wallet_recovery_owner',{owner_id:lease.owner,token:lease.token,outcome})
   if(r.error)throw Error('Recovery completion unavailable')
   return r.data===true
  }
 })
}
