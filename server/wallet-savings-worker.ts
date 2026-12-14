// Existing cron worker only. Provider reads and internal ledger allocation, no payment POST.
import type {SupabaseClient} from '@supabase/supabase-js'
import {isUuid} from './wallet-route-policy.js'
import {verifyWalletProduct,readWallet,listWalletMovements} from './hepaid-wallet.js'
import {allocateVerifiedSavings,savingsAllocationPort,savingsAllocationConfiguration} from './wallet-savings-allocation.js'
export async function runWalletSavingsForOwner(db:SupabaseClient,owner:string,env:Record<string,string|undefined>){
 if(!savingsAllocationConfiguration(env))return {state:'disabled'}
 const r=await db.rpc('wallet_savings_worker_candidate',{owner_id:owner})
 if(r.error||!r.data)throw Error('Savings eligibility unavailable')
 const c=r.data
 if(['idle','held','beneficiary_held'].includes(c.state))return {state:c.state}
 if(c.state!=='eligible'||c.owner!==owner||!isUuid(owner)||!isUuid(c.wallet_id)||c.wallet_reference!=='salary_wallet_'+owner)
 throw Error('Invalid savings candidate')
 return allocateVerifiedSavings(savingsAllocationPort(db,owner),{customerId:owner,id:c.wallet_id,reference:c.wallet_reference},env,
 {verify:verifyWalletProduct,balance:readWallet,movements:listWalletMovements})
}
