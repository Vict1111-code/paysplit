import {enrolledWalletOnboarding,walletOnboardingConfiguration} from '../server/wallet-onboarding.js'
import { accountingMode } from '../server/accounting-mode.js'
import { createClient } from '@supabase/supabase-js'
import { dojah, widgetId, serverSecret, ProviderError, type Config } from '../server/providers.js'
import { canRestartMissing, diagnose, reconcile, transition, type Row } from '../server/kyc-lifecycle.js'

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

    const requestId = crypto.randomUUID()
    let stage = 'configuration'
    try {
      widgetId(env)
      serverSecret(env)
      stage = 'authentication'
      const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: { user }, error } = await db.auth.getUser(token)
      if (error || !user?.email_confirmed_at || !user.email) return reply({}, 401)
      const body = await req.json().catch(() => null)
      if (!['start','check','restart'].includes(body?.action)) return reply({}, 400)
      stage = 'accounting_mode'
      const mode=await accountingMode(db,user.id)
      if(mode==='wallet')return reply({state:'verified'})
      const walletConfig=walletOnboardingConfiguration(env)
      if(mode==='frozen'&&(!walletConfig||!await enrolledWalletOnboarding(db,user.id)))return reply({message:'Account setup is held for wallet integration.'},409)
      stage = 'profile_read'
      const profile = await db.from('profiles').select('country').eq('user_id', user.id).maybeSingle()
      if (profile.error) throw profile.error
      if (profile.data?.country !== 'NG') return reply({ message: 'Save your Nigerian profile first.' }, 403)
      stage = 'onboarding_read'
      const table = () => db.from('onboarding')
      const { data: row, error: readError } = await table().select('*').eq('user_id', user.id).maybeSingle()
      if (readError) throw readError
      if(typeof row?.provider_ref==='string'&&row.provider_ref.startsWith('custom_'))return reply({message:'Continue native verification in PaySplit.'},409)
      if (row?.state === 'active') return reply({ state: 'active' })
      if(mode==='legacy'&&walletConfig){
        if(body.action!=='start'||row||!['bvn','nin'].includes(body.method))return reply({message:'Existing verification requires operator review before wallet enrollment.'},409)
        const enrollment=await db.rpc('begin_wallet_onboarding',{owner_id:user.id})
        if(enrollment.error||enrollment.data!==true)return reply({message:'Wallet enrollment is unavailable.'},409)
      }
      const provider = dojah(env)
      if (body.action === 'start') {
        stage = 'dojah_initiate'
        if (row?.session_code && ['started','pending'].includes(row.state))
          return reply({ code: row.session_code })
        if (row && row.state !== 'failed') return reply({ message: 'Verification has been submitted. Await the provider result or check its status.' }, 409)
        if (body.method !== 'bvn' && body.method !== 'nin') return reply({}, 400)
        if (row && Date.now() - Date.parse(row.updated_at) < 60000)
          return reply({ message: 'Wait one minute before retrying.' }, 429)
        const session = await provider.start(body.method)
        stage = 'onboarding_write'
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
      stage = 'dojah_status'
      let result
      try {
        result = await provider.check(row.provider_ref, row.method)
      } catch (error) {
        if (error instanceof ProviderError && error.code === 'PROVIDER_HTTP_ERROR' && error.httpStatus === 404) {
          if (row.state === 'pending' && !row.session_code)
            return reply({ state: 'pending', message: 'Verification submitted. Waiting for complete biometric evidence from Dojah.' })
          const retry = canRestartMissing(row as Row)
          diagnose(error, stage, requestId)
          if (body.action === 'restart' && retry) {
            // Keep the old reference in the failed row until a new attempt is
            // requested. No identity approval or money movement on this path.
            await transition(db, row as Row, 'failed', { session_code: null })
            return reply({ state: 'failed', message: 'Previous session unavailable. Start a new verification.', requestId })
          }
          return reply({ code: 'KYC_REFERENCE_UNAVAILABLE', canRestart: retry,
            message: retry ? 'Dojah cannot find this session. You can restart verification.' :
              'Dojah cannot find this session yet. Check again later.', requestId }, 409)
        }
        throw error
      }
      if (body.action === 'restart' && result.status !== 'failed')
        return reply({ message: 'Session is still available. Check its status instead.', requestId }, 409)
      stage = 'kyc_reconcile'
      const state = await reconcile(db, row as Row, result, user.email, env)
      return reply({ state, ...(result.status === 'pending' && result.reason ? { message: 'Verification submitted. Waiting for complete biometric evidence or review.' } : {}) })
    } catch (error) {
      const { code } = diagnose(error, stage, requestId)
      const message = code === 'DOJAH_WIDGET_CONFIG' || code === 'SUPABASE_SECRET_CONFIG' ? 'Verification server configuration is invalid.' :
        code === 'DOJAH_BIOMETRIC_EVIDENCE_MISSING' ? 'Dojah has not provided both biometric check results. Verification remains restricted.' :
        code.startsWith('WALLET_ONBOARDING') ? 'Salary account setup is held. Check again to recover the original wallet reference.' :
        code === 'KYC_CONCURRENT_UPDATE' ? 'Verification changed. Refresh your account and check again.' :
        'Unable to confirm verification at ' + stage.replaceAll('_', ' ') + '. Please check again shortly.'
      return reply({ message, code, requestId }, code === 'KYC_CONCURRENT_UPDATE' ? 409 : 502)
    }
  }
}
