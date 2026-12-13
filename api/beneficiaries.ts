import { createClient } from '@supabase/supabase-js'

declare const process: { env: Record<string, string | undefined> }
type Bank = { code: string, name: string }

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
    if (!key?.startsWith('hp_test_sk_') || !secret || !url)
      return reply({message:'Bank lookup needs the HePaid sandbox and Supabase server settings.'},503)
    try {
      const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: { user }, error } = await db.auth.getUser(token)
      if (error || !user?.email_confirmed_at) return reply({},401)
      const profile = await db.from('profiles').select('country').eq('user_id',user.id).maybeSingle()
      if (profile.data?.country !== 'NG') return reply({message:'Complete your profile first.'},403)
      const input = await req.json().catch(() => null)
      if (!['banks','resolve','save'].includes(input?.action)) return reply({},400)
      const banks: Bank[] = await lookup(key,'?currency=NGN')
      if (input.action === 'banks') return reply({ banks: banks.map(({code,name}) => ({code,name})) })
      const bank = banks.find(b => b.code === input.code)
      const number = input.number
      if (!bank || typeof number !== 'string' || !/^\d{10}$/.test(number))
        return reply({message:'Choose a bank and enter a ten-digit account number.'},400)
      const query = new URLSearchParams({ currency:'NGN', bankCode:bank.code, accountNumber:number })
      const account = await lookup(key,'/resolve?' + query)
      if (account.bankCode !== bank.code || account.accountNumber !== number ||
          typeof account.accountName !== 'string' || !account.accountName.trim())
        return reply({message:'Check the bank and account number.'},422)
      if (input.action === 'resolve') return reply({accountName:account.accountName})
      if (input.accountName !== account.accountName)
        return reply({message:'The account name changed. Verify the account again.'},409)
      const saved = await db.from('destinations').insert({
        user_id:user.id, kind:'beneficiary', name:input.name, category:input.category, note:input.note,
        bank_code:bank.code, bank:bank.name, account_number:number, account_name:account.accountName
      }).select('id').single()
      if (saved.error) return reply({message:saved.error.code === '23505'
        ? 'That account is already saved.' : 'Check the name and category.'},422)
      return reply(saved.data)
    } catch {
      return reply({message:'Bank lookup failed. Check the account details and try again.'},502)
    }
  }
}
