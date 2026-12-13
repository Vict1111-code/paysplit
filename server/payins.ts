import type { SupabaseClient } from '@supabase/supabase-js'
import { transfer } from './hepaid.js'

// Submission is allowed only for the caller that inserted the unique request.
// A transfer outcome is independent of a virtual account credit.
export async function checkPayin(db: SupabaseClient, id: string, key: string, submit = false) {
  const {data:run,error} = await db.from('admin_payins').select('*').eq('id',id).single()
  if (error || !run || !key.startsWith('hp_test_sk_')) throw Error('Pay-in unavailable')
  if (submit) {
    if (run.state !== 'pending') throw Error('Already handled')
    const query = new URLSearchParams({currency:'NGN',bankCode:run.bank_code,accountNumber:run.account_number})
    const response = await fetch('https://hepaid-be-dev-14573850302.europe-west1.run.app/v1/banks/resolve?'+query,{
      headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(8000)
    })
    const result = response.ok ? await response.json() : null
    const account = result?.data
    if (result?.success!==true || account?.bankCode!==run.bank_code ||
        account.accountNumber!==run.account_number || !account.accountName) {
      await db.from('admin_payins').update({state:'failed'}).eq('id',id).eq('state','pending')
      return 'failed'
    }
    run.account_name=account.accountName
  }
  const outcome = await transfer(key,'admin_'+id,run.amount,run,submit)
  if (outcome) {
    const saved = await db.from('admin_payins').update({state:outcome}).eq('id',id)
      .in('state', outcome==='reversed' ? ['pending','succeeded'] : ['pending'])
    if (saved.error) throw saved.error
  }
  return outcome ?? 'pending'
}
