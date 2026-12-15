import {requireSandboxFinancialExecution} from './sandbox-financial-hold.js'
import { requireLegacyAccounting } from './accounting-mode.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createTransport } from 'nodemailer'
import { transfer } from './hepaid.js'

export async function payout(db:SupabaseClient,id:string,key:string) {
  requireSandboxFinancialExecution()
  const {data:line,error} = await db.from('allocations').select('*').eq('id',id).single()
  if (error || line.kind!=='beneficiary') throw Error('No payout')
  if (!['queued','pending','succeeded'].includes(line.state)) return
  await requireLegacyAccounting(db,line.user_id)
  const submit = line.state==='queued'
  if (submit) {
    const verified = await db.from('onboarding').select('state').eq('user_id',line.user_id).single()
    if (verified.data?.state!=='active') throw Error('Blocked')
  }
  const recipient = await db.from('destinations').select('bank_code,account_number,account_name')
    .eq('id',line.destination_id).eq('user_id',line.user_id).eq('kind','beneficiary').single()
  if (!recipient.data) throw Error('Missing recipient')
  // Only one worker may submit. Subsequent workers can only look up the same reference.
  const claim = await db.from('allocations').update({ state:submit?'pending':line.state, checked_at:new Date().toISOString() })
    .eq('id',id).eq('state',line.state).select('id').maybeSingle()
  if (claim.error) throw claim.error
  if (!claim.data) return
  await requireLegacyAccounting(db,line.user_id)
  const outcome = await transfer(key,'ps_'+id,line.requested,recipient.data,submit)
  if (outcome) {
    const result = await db.rpc('settle_payout',{ operation:id,outcome })
    if (result.error) throw result.error
  }
}

export async function dispatch(db:SupabaseClient,creditId?:string,userId?:string) {
  requireSandboxFinancialExecution()
  const key = process.env.HEPAID_SECRET_KEY
  if (!key?.startsWith('hp_test_sk_')) return
  let query = db.from('allocations').select('id').in('state',['queued','pending'])
    .order('checked_at',{nullsFirst:true}).limit(8)
  if (userId) query = query.eq('user_id',userId)
  if (creditId) query = query.eq('credit_id',creditId)
  const {data,error} = await query
  if (error) throw error
  const results = await Promise.allSettled(data.map(row => payout(db,row.id,key)))
  if (results.some(r => r.status==='rejected')) console.warn('Transfer reconciliation required')
}

export async function notify(db:SupabaseClient,userId?:string) {
  const { SMTP_HOST:host, SMTP_PORT, SMTP_USER:user, SMTP_PASSWORD:pass, SMTP_FROM_EMAIL:from } = process.env
  const port = Number(SMTP_PORT)
  if (!host || !user || !pass || !from || ![465,587].includes(port)) return
  const smtp = createTransport({host,port,secure:port===465,requireTLS:true,auth:{user,pass},
    connectionTimeout:5000,socketTimeout:10000,greetingTimeout:5000})
  let queue = db.from('notifications').select('id,user_id,message')
    .eq('email_state','queued').order('created_at').limit(5)
  if (userId) queue=queue.eq('user_id',userId)
  const {data,error}=await queue
  if (error) throw error
  await Promise.all(data.map(async row => {
    const claim = await db.from('notifications').update({email_state:'sending'})
      .eq('id',row.id).eq('email_state','queued').select('id,email_state').maybeSingle()
    if (claim.data?.email_state!=='sending') return
    let status = 'failed'
    try {
      const {data:{user:customer}} = await db.auth.admin.getUserById(row.user_id)
      if (customer?.email_confirmed_at && customer.email) {
        await smtp.sendMail({from,to:customer.email,subject:'PaySplit sandbox activity',text:row.message})
        status='sent'
      }
    } catch { console.warn('Notification requires review') }
    await db.from('notifications').update({email_state:status}).eq('id',row.id)
  }))
}
