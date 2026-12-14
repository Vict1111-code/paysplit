import type {SupabaseClient} from '@supabase/supabase-js'
import {accountingMode} from './accounting-mode.js'
import {HISTORY_LIMIT,projectWalletHistory} from '../shared/wallet-history.js'
export async function ownWalletHistory(db:SupabaseClient,owner:string){
 if(await accountingMode(db,owner)!=='wallet')throw Error('Wallet history unavailable')
 const r=await db.from('wallet_candidate_journal').select('user_id,reference,posted_at,debit,credit,amount_kobo')
  .eq('user_id',owner).order('posted_at',{ascending:false}).order('reference',{ascending:false}).limit(HISTORY_LIMIT+1)
 if(r.error)throw Error('Wallet history unavailable')
 return projectWalletHistory(r.data,owner)
}
