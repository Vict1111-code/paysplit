import type {SupabaseClient} from '@supabase/supabase-js'
import {customerAccountingSummary} from './accounting-mode.js'
import {savingsView,DESTINATION_LIMIT,CONTRIBUTION_LIMIT} from '../shared/wallet-savings.js'
export async function ownWalletSavings(db:SupabaseClient,owner:string){
 const before=await customerAccountingSummary(db,owner)
 if(before.mode!=='wallet')throw Error('Savings unavailable')
 const [destinations,postings]=await Promise.all([
  db.from('destinations').select('id,user_id,kind,name,category,note,target_kobo',{count:'exact'})
   .eq('user_id',owner).eq('kind','wallet').order('created_at').order('id').limit(DESTINATION_LIMIT+1),
  db.from('wallet_candidate_journal').select('user_id,reference,posted_at,debit,credit,amount_kobo,wallet_id',{count:'exact'})
   .eq('user_id',owner).not('wallet_id','is',null).order('posted_at',{ascending:false}).order('reference',{ascending:false}).limit(CONTRIBUTION_LIMIT+1)
 ])
 if(destinations.error||postings.error)throw Error('Savings unavailable')
 const after=await customerAccountingSummary(db,owner)
 if(after.mode!=='wallet'||JSON.stringify(before)!==JSON.stringify(after))throw Error('Savings changed during read')
 return savingsView(owner,destinations.data,destinations.count,postings.data,postings.count,after.savings_kobo)
}
