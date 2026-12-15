import type {SupabaseClient} from '@supabase/supabase-js'
import {accountingMode} from './accounting-mode.js'
import {salaryAccountView} from '../shared/wallet-customer.js'
export async function ownWalletSalaryAccount(db:SupabaseClient,owner:string){
 if(await accountingMode(db,owner)!=='wallet')throw Error('Salary account unavailable')
 const [w,k,b]=await Promise.all([
  db.from('salary_wallet_registry').select('user_id,wallet_id,wallet_reference,kyc_reference').eq('user_id',owner).maybeSingle(),
  db.from('onboarding').select('user_id,state,account_id,provider_ref').eq('user_id',owner).maybeSingle(),
  db.from('salary_wallet_bank_accounts').select('user_id,bank_code,bank,account_name,account_number',{count:'exact'}).eq('user_id',owner).order('bank_code').order('account_number').limit(11)
 ])
 if(w.error||k.error||b.error||await accountingMode(db,owner)!=='wallet')throw Error('Salary account unavailable')
 return salaryAccountView(owner,w.data,k.data,b.data,b.count)
}
