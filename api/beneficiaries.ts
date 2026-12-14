import { createClient } from '@supabase/supabase-js'

declare const process: { env: Record<string, string | undefined> }
import { serverSecret } from '../server/providers.js'
import { parseBanks, resolvedAccount, beneficiaryFields } from '../shared/beneficiary.js'

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

async function lookup(key: string, path: string) {
  const response = await fetch('https://hepaid-be-dev-14573850302.europe-west1.run.app/v1/banks' + path, {
    headers: { Authorization: 'Bearer ' + key }, redirect: 'error', signal: AbortSignal.timeout(10000)
  })
  if (!response.ok) throw Error()
  const result = await response.json()
  if (result.success !== true) throw Error()
  return result.data
}

export default {
  async fetch(req: Request) {
    if (req.method !== 'POST') return reply({}, 405)
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
    if (!token) return reply({}, 401)
    const { HEPAID_SECRET_KEY: key, SUPABASE_SECRET_KEY: secret, VITE_SUPABASE_URL: url } = process.env
    if (!key?.startsWith('hp_test_sk_') || !secret?.startsWith('sb_secret_') || !url)
      return reply({message:'Bank lookup needs the HePaid sandbox and Supabase server settings.'},503)
    try {
      serverSecret(process.env)
      const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: { user }, error } = await db.auth.getUser(token)
      if (error || !user?.email_confirmed_at) return reply({},401)
      const profile = await db.from('profiles').select('country').eq('user_id',user.id).maybeSingle()
      if (profile.error) return reply({message:'Could not read your profile.'},503)
      if (profile.data?.country !== 'NG') return reply({message:'Complete your profile first.'},403)
      const input = await req.json().catch(() => null)
      if (!['banks','resolve','save'].includes(input?.action)) return reply({},400)
      let fields
      if (input.action === 'save') {
        try { fields = beneficiaryFields(input) } catch { return reply({message:'Check beneficiary name, category and narration.'},400) }
      }
      const banks = parseBanks(await lookup(key,'?currency=NGN'))
      if (input.action === 'banks') return reply({ banks: banks.map(({code,name}) => ({code,name})) })
      const bank = banks.find(b => b.code === input.code)
      const number = input.number
      if (!bank || typeof number !== 'string' || !/^\d{10}$/.test(number))
        return reply({message:'Choose a bank and enter a ten-digit account number.'},400)
      const query = new URLSearchParams({ currency:'NGN', bankCode:bank.code, accountNumber:number })
      const account = await lookup(key,'/resolve?' + query)
      let accountName: string
      try { accountName = resolvedAccount(account,bank,number) }
      catch { return reply({message:'Check the bank and account number.'},422) }
      if (input.action === 'resolve') return reply({accountName})
      if (input.accountName !== accountName)
        return reply({message:'The account name changed. Verify the account again.'},409)
      const saved = await db.from('destinations').insert({
        user_id:user.id, kind:'beneficiary', ...fields,
        bank_code:bank.code, bank:bank.name, account_number:number, account_name:accountName
      }).select('id').single()
      if (saved.error) return reply({message:saved.error.code === '23505'
        ? 'That account is already saved.' : 'Check the name and category.'},422)
      return reply(saved.data)
    } catch {
      return reply({message:'Bank lookup failed. Check the account details and try again.'},502)
    }
  }
}
