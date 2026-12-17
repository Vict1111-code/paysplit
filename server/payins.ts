import {requireSandboxFinancialExecution} from './sandbox-financial-hold.js'
import { requireLegacyAccounting } from './accounting-mode.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { transfer, resolvePayinRecipient, paymentDiagnostic } from './hepaid.js'

// Submission is allowed only for the caller that inserted the unique request.
// A transfer outcome is independent of a virtual account credit.
export async function checkPayin(db: SupabaseClient, id: string, key: string, submit = false) {
  requireSandboxFinancialExecution()
  const {data:run,error} = await db.from('admin_payins').select('*').eq('id',id).single()
  if (error || !run || !key.startsWith('hp_test_sk_')) throw Error('Pay-in unavailable')
  await requireLegacyAccounting(db,run.customer)
  const reference='admin_'+id
  let outcome:string|null
  if (submit) {
    if (run.state !== 'pending') throw Error('Already handled')
    const name=await resolvePayinRecipient(key,reference,run)
    if (!name) {
      // No transfer POST was attempted. Persist that preflight failure.
      const saved=await db.from('admin_payins').update({state:'failed'}).eq('id',id).eq('state','pending')
      if (saved.error) throw saved.error
      paymentDiagnostic(reference,'payin','preflight_failed_no_submission')
      return 'failed'
    }
    await requireLegacyAccounting(db,run.customer)
    outcome=await transfer(key,reference,run.amount,{...run,account_name:name},true)
  } else if (run.state==='failed') {
    // Historical failures lacked diagnostics. Repeat only read-only lookups
    // concurrently, never submit a transfer to investigate an old request.
    const [lookup]=await Promise.allSettled([
      transfer(key,reference,run.amount,run,false),
      resolvePayinRecipient(key,reference,run)
    ])
    if (lookup.status==='rejected') throw lookup.reason
    outcome=lookup.value
    if (outcome && outcome!=='failed') {
      paymentDiagnostic(reference,'payin','stored_state_conflict')
      throw Error('Existing state requires manual reconciliation')
    }
  } else {
    outcome=await transfer(key,reference,run.amount,run,false)
  }
  if (outcome) {
    const saved = await db.from('admin_payins').update({state:outcome}).eq('id',id)
      .in('state', outcome==='reversed' ? ['pending','succeeded'] : ['pending'])
    if (saved.error) throw saved.error
  }
  return outcome ?? 'pending'
}
