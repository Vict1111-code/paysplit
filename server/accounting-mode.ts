import type {SupabaseClient} from '@supabase/supabase-js'
export type AccountingMode='legacy'|'frozen'|'wallet'
// Compatibility mode is permitted only BEFORE schema cutover. Never turn off
// this switch after a mode row is created. Missing RPC with switch on holds.
export function modeFenceEnabled(value=process.env.PAYSPLIT_ACCOUNTING_FENCE){
 if(value===undefined||value==='false')return false
 if(value==='true')return true
 throw Error('Invalid accounting fence configuration')
}
export async function accountingMode(db:SupabaseClient,owner:string,enabled=modeFenceEnabled()):Promise<AccountingMode>{
 if(!enabled)return 'legacy'
 const r=await db.rpc('wallet_accounting_mode',{owner_id:owner})
 if(r.error||!['legacy','frozen','wallet'].includes(r.data))throw Error('Accounting mode unavailable')
 return r.data as AccountingMode
}
export async function requireLegacyAccounting(db:SupabaseClient,owner:string,enabled=modeFenceEnabled()){
 if(await accountingMode(db,owner,enabled)!=='legacy')throw Error('Legacy accounting blocked')
}
export async function customerAccountingSummary(db:SupabaseClient,owner:string,enabled=modeFenceEnabled()){
 const mode=await accountingMode(db,owner,enabled)
 if(!enabled||mode==='legacy')return {mode:'legacy'} as const
 if(mode==='frozen'){
  const r=await db.from('wallet_onboarding_intents').select('user_id,completed_at').eq('user_id',owner).maybeSingle()
  if(r.error)throw Error('Wallet onboarding status unavailable')
  return {mode:'frozen',state:'unavailable',onboarding:r.data?.user_id===owner&&r.data.completed_at===null} as const
 }
 const r=await db.rpc('accounting_balance_summary',{owner_id:owner})
 const s=r.data
 if(r.error||!s||s.mode!=='wallet'||s.state!=='available')throw Error('Accounting summary unavailable')
 for(const k of ['salary_kobo','savings_kobo','reserved_kobo','spendable_kobo']){
  if(typeof s[k]!=='string'||!/^\d+$/.test(s[k]))throw Error('Invalid balance')
 }
 if(BigInt(s.salary_kobo)-BigInt(s.reserved_kobo)!==BigInt(s.spendable_kobo))throw Error('Inconsistent balance')
 return {mode:'wallet',state:'available',salary_kobo:s.salary_kobo,savings_kobo:s.savings_kobo,
  reserved_kobo:s.reserved_kobo,spendable_kobo:s.spendable_kobo} as const
}
