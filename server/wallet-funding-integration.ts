// Staged server-only adapter; no HTTP route invokes it yet.
import type {SupabaseClient} from '@supabase/supabase-js'
import {creditWallet,verifyWalletProduct,readWallet,listWalletMovements} from './hepaid-wallet.js'
import {submitReconciledFunding,reconciledFundingPort} from './wallet-reconciled-funding.js'
export async function submitStagedWalletFunding(db:SupabaseClient,actor:string,session:string,owner:string,id:string){
 return submitReconciledFunding(reconciledFundingPort(db,actor,session,owner,id),owner,id,process.env,
 {verify:verifyWalletProduct,balance:readWallet,movements:listWalletMovements,credit:creditWallet})
}
