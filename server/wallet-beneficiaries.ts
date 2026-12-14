import type {SupabaseClient} from '@supabase/supabase-js'
import {customerAccountingSummary} from './accounting-mode.js'
import {beneficiaryReport,BENEFICIARY_LIMIT,OPERATION_LIMIT,PAYOUT_POSTING_LIMIT} from '../shared/wallet-beneficiaries.js'
export async function ownWalletBeneficiaries(db:SupabaseClient,owner:string){
 const before=await customerAccountingSummary(db,owner)
 if(before.mode!=='wallet')throw Error('Beneficiary activity unavailable')
 const [d,o,p]=await Promise.all([
  db.from('destinations').select('id,user_id,kind,name,category,bank,account_number',{count:'exact'}).eq('user_id',owner).eq('kind','beneficiary').order('created_at').order('id').limit(BENEFICIARY_LIMIT+1),
  db.from('wallet_payout_reservations').select('id,user_id,destination_id,reference,amount,fee_budget,state,actual_fee,retained_fee,claimed_at',{count:'exact'}).eq('user_id',owner).order('claimed_at',{ascending:false,nullsFirst:false}).order('id',{ascending:false}).limit(OPERATION_LIMIT+1),
  db.from('wallet_candidate_journal').select('user_id,reference,posted_at,debit,credit,amount_kobo',{count:'exact'}).eq('user_id',owner).like('reference','payout%').limit(PAYOUT_POSTING_LIMIT+1)
 ])
 if(d.error||o.error||p.error)throw Error('Beneficiary activity unavailable')
 const after=await customerAccountingSummary(db,owner)
 if(after.mode!=='wallet'||JSON.stringify(before)!==JSON.stringify(after))throw Error('Financial activity changed during read')
 return beneficiaryReport(owner,d.data,d.count,o.data,o.count,p.data,p.count,after.reserved_kobo)
}
