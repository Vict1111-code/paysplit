import {sandboxFinancialHold} from '../../server/sandbox-financial-hold.js'
import { createClient } from '@supabase/supabase-js'
import { assess, ProviderError, widgetId, serverSecret } from '../../server/providers.js'
import { diagnose, reconcile, type Row } from '../../server/kyc-lifecycle.js'
import { signedDojah, parseDojah } from '../../server/dojah-webhook.js'

const reply = (status: number) => Response.json({}, { status, headers: { 'Cache-Control': 'private, no-store' } })
export default {
  async fetch(req: Request) {
    if (req.method !== 'POST') return reply(405)
    const env = process.env
    if(sandboxFinancialHold(env))return reply(503)
    if (!env.DOJAH_WEBHOOK_SECRET || !env.SUPABASE_SECRET_KEY || !env.VITE_SUPABASE_URL ||
        !env.HEPAID_SECRET_KEY?.startsWith('hp_test_sk_')) return reply(503)
    const requestId = crypto.randomUUID()
    let stage = 'webhook_config'
    try {
      widgetId(env)
      serverSecret(env)
      stage = 'webhook_signature'
      if (Number(req.headers.get('content-length')) > 2_000_000) return reply(413)
      const raw = new Uint8Array(await req.arrayBuffer())
      if (raw.length > 2_000_000) return reply(413)
      if (!signedDojah(raw, req.headers.get('x-dojah-signature') ?? '', env.DOJAH_WEBHOOK_SECRET)) return reply(401)
      stage = 'webhook_parse'
      const event = parseDojah(raw, env)
      stage = 'webhook_reference'
      const db = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
        auth: { persistSession: false, autoRefreshToken: false }
      })
      const { data: row, error } = await db.from('onboarding').select('*').eq('provider_ref', event.reference_id).maybeSingle()
      if (error) throw new ProviderError('KYC_DATABASE_READ')
      // Unknown, replaced or terminal attempts cannot cause side effects.
      if (!row || ['active','failed'].includes(row.state)) return reply(200)
      stage = 'webhook_assess'
      const score = (value: unknown) => value === null ? 'null' : value === undefined ? 'missing' :
        typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : 'invalid'
      const result = assess(event, row.provider_ref, row.method, { signedSandbox: true, env })
      console.info(JSON.stringify({ event: 'kyc_assessment', requestId,
        completed: event.verification_status === 'Completed', overall: event.status === true,
        government: event.data?.government_data?.status === true, selfie: event.data?.selfie?.status === true,
        livenessMode: event.verification_mode === 'LIVENESS',
        livenessScore: score(event.data?.selfie?.data?.liveness_score),
        matchScore: score(event.data?.selfie?.data?.match_score),
        decision: result.status, reason: result.status === 'pending' ? result.reason : undefined,
        simulatedBiometrics: result.status === 'verified' && result.simulatedBiometrics === true }))
      if (result.status === 'pending' && row.state === 'verified') return reply(200)
      stage = 'webhook_owner'
      const { data: { user }, error: ownerError } = await db.auth.admin.getUserById(row.user_id)
      if (ownerError || !user?.email_confirmed_at || !user.email) throw new ProviderError('KYC_OWNER_UNAVAILABLE')
      const profile = await db.from('profiles').select('country').eq('user_id', row.user_id).maybeSingle()
      if (profile.error || profile.data?.country !== 'NG') throw new ProviderError('KYC_OWNER_PROFILE')
      stage = 'webhook_reconcile'
      await reconcile(db, row as Row, result, user.email, env)
      return reply(200)
    } catch (error) {
      diagnose(error, stage, requestId)
      if (stage === 'webhook_parse') return reply(400)
      return reply(503)
    }
  }
}
