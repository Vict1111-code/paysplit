// CI-only staged orchestration. No API route invokes this adapter.
import type {SupabaseClient} from '@supabase/supabase-js'
import {creditWallet,verifyWalletProduct} from './hepaid-wallet.js'
import {submitReviewedWalletFunding,walletFundingPort} from './wallet-funding.js'
export async function submitStagedWalletFunding(db:SupabaseClient,actor:string,session:string,id:string){
 return submitReviewedWalletFunding(walletFundingPort(db,actor,session,id),id,process.env,
 {verify:verifyWalletProduct,credit:creditWallet})
}
