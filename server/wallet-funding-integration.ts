// Authenticated API adapter; disabled unless all sandbox gates are enabled.
import type {SupabaseClient} from '@supabase/supabase-js'
import type {WalletSubmit} from '../shared/wallet-admin.js'
import {creditWallet,verifyWalletProduct,readWallet,listWalletMovements} from './hepaid-wallet.js'
import {submitReconciledFunding,reconciledFundingPort} from './wallet-reconciled-funding.js'
export async function submitStagedWalletFunding(db:SupabaseClient,actor:string,session:string,owner:string,confirmation:WalletSubmit,env:Record<string,string|undefined>){
 const port=reconciledFundingPort(db,actor,session,owner,confirmation.id)
 return submitReconciledFunding({...port,async snapshot(){
  const snap=await port.snapshot()
  if(!snap||snap.wallet_id!==confirmation.wallet||snap.amount!==confirmation.amount||snap.revision!==confirmation.revision||snap.cycle!==confirmation.cycle)return null
  return snap
 }},owner,confirmation.id,env,{verify:verifyWalletProduct,balance:readWallet,movements:listWalletMovements,credit:creditWallet})
}
