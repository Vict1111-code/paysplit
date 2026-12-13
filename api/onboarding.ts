import { createClient } from '@supabase/supabase-js'
import { dojah, reserve, type Config } from '../server/providers.js'

declare const process: { env: Config }

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export default {
  async fetch(req: Request) {
    if (req.method !== 'POST') return reply({}, 405)
    const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
    if (!token) return reply({}, 401)
    const env = process.env
    const url = env.VITE_SUPABASE_URL
    const secret = env.SUPABASE_SECRET_KEY
    if (!url || !secret || !env.DOJAH_APP_ID || !env.DOJAH_SECRET_KEY || !env.DOJAH_WIDGET_ID)
      return reply({ message: 'Verification is awaiting sandbox configuration.' }, 503)

    try {
      const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: { user }, error } = await db.auth.getUser(token)
      if (error || !user?.email_confirmed_at || !user.email) return reply({}, 401)
      const body = await req.json().catch(() => null)
      if (!['start','check'].includes(body?.action)) return reply({}, 400)
      const profile = await db.from('profiles').select('country').eq('user_id', user.id).maybeSingle()
      if (profile.error) throw profile.error
      if (profile.data?.country !== 'NG') return reply({ message: 'Save your Nigerian profile first.' }, 403)
      const table = () => db.from('onboarding')
      const { data: row, error: readError } = await table().select('*').eq('user_id', user.id).maybeSingle()
      if (readError) throw readError
      if (row?.state === 'active') return reply({ state: 'active' })
      const provider = dojah(env)
      if (body.action === 'start') {
        if (row?.session_code && ['started','pending'].includes(row.state))
          return reply({ code: row.session_code })
        if (row && row.state !== 'failed') return reply({}, 409)
        if (body.method !== 'bvn' && body.method !== 'nin') return reply({}, 400)
        if (row && Date.now() - Date.parse(row.updated_at) < 60000)
          return reply({ message: 'Wait one minute before retrying.' }, 429)
        const session = await provider.start(body.method)
        const values = { ...session, user_id: user.id, method: body.method,
          state: 'started', updated_at: new Date().toISOString() }
        const write = row
          ? table().update(values).eq('user_id', user.id).eq('provider_ref', row.provider_ref).eq('state','failed')
          : table().insert(values)
        const saved = await write.select('user_id').single()
        if (saved.error) return reply({ message: 'Reload to resume your verification.' }, 409)
        return reply({ code: session.session_code })
      }
      if (!row || row.state === 'failed') return reply({}, 409)
      const result = await provider.check(row.provider_ref, row.method)
      async function save(state: string, fields = {}) {
        const updated = await table().update({ ...fields, state, updated_at: new Date().toISOString() })
          .eq('user_id', row.user_id).eq('provider_ref', row.provider_ref).eq('state', row.state)
          .select('user_id').single()
        if (updated.error) throw updated.error
        row.state = state
      }
      if (result.status !== 'verified') {
        if (row.state === 'verified') throw Error('Reconciliation required')
        await save(result.status, result.status === 'failed' ? { session_code: null } : {})
        return reply({ state: result.status })
      }
      if (row.state !== 'verified') await save('verified', { session_code: null })
      if (!env.HEPAID_SECRET_KEY?.startsWith('hp_test_sk_'))
        return reply({ message: 'Verified. Salary account setup awaits sandbox configuration.' }, 503)
      const account = await reserve(env.HEPAID_SECRET_KEY, user.id, user.email, row.method, result.identity)
      await save('active', account)
      return reply({ state: 'active' })
    } catch {
      return reply({ message: 'Unable to confirm the provider response. Please check again shortly.' }, 502)
    }
  }
}
