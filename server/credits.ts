import {requireSandboxFinancialExecution} from './sandbox-financial-hold.js'
import { accountingMode, requireLegacyAccounting } from './accounting-mode.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { listCredits } from './hepaid.js'
import { dispatch } from './dispatch.js'

export async function syncAccount(db:SupabaseClient,key:string,userId:string) {
  requireSandboxFinancialExecution()
  await requireLegacyAccounting(db,userId)
  const account = await db.from('onboarding').select('account_id')
    .eq('user_id',userId).eq('state','active').maybeSingle()
  if (account.error || !account.data?.account_id) throw Error('Active account required')
  const credits=await listCredits(key,userId,account.data.account_id).catch(async error=>{
    // An unavailable credit feed should not prevent older payout reconciliation.
    await dispatch(db,undefined,userId)
    throw error
  })
  for (let start=0;start<credits.length;start+=50) {
    const batch=credits.slice(start,start+50)
    const {data,error}=await db.from('salary_credits').select('id').eq('user_id',userId)
      .in('id',batch.map(c=>c.payment))
    if (error) throw error
    const recorded=new Set(data.map(row=>row.id))
    for (const args of batch) {
      if (recorded.has(args.payment)) continue
      const result=await db.rpc('receive_salary',args)
      if (result.error) throw result.error
    }
  }
  // Recheck existing reservations too, including after a previous timeout.
  await dispatch(db,undefined,userId)
  return credits.length
}

export async function syncAccounts(db:SupabaseClient,key:string) {
  requireSandboxFinancialExecution()
  let failed=0
  for (let offset=0; ;offset+=10) {
    const {data,error}=await db.from('onboarding').select('user_id').eq('state','active')
      .order('user_id').range(offset,offset+9)
    if (error) throw error
    const results=await Promise.allSettled(data.map(async row=>{
      if(await accountingMode(db,row.user_id)==='legacy') await syncAccount(db,key,row.user_id)
    }))
    failed+=results.filter(r=>r.status==='rejected').length
    if (data.length<10) return failed
  }
}
