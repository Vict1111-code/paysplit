import {completeFreshWallet,enrolledWalletOnboarding,walletOnboardingConfiguration} from './wallet-onboarding.js'
import { accountingMode,requireLegacyAccounting } from './accounting-mode.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ProviderError, reserve, type Config, type Method, type Result } from './providers.js'

export type Row = {
  user_id: string; provider_ref: string; method: Method
  state: 'started' | 'pending' | 'failed' | 'verified' | 'active'
  updated_at: string; session_code: string | null
}

// Compare-and-set against the exact attempt and state. A racing webhook/poll
// cannot apply a result to a replacement attempt.
export async function transition(db: SupabaseClient, row: Row, state: Row['state'], fields = {}) {
  const { data, error } = await db.from('onboarding').update({
    ...fields, state, updated_at: new Date().toISOString()
  }).eq('user_id', row.user_id).eq('provider_ref', row.provider_ref)
    .eq('state', row.state).eq('updated_at', row.updated_at).select('*').maybeSingle()
  if (error) throw new ProviderError('KYC_DATABASE_WRITE')
  if (!data) throw new ProviderError('KYC_CONCURRENT_UPDATE')
  return data as Row
}

export async function reconcile(db: SupabaseClient, row: Row, result: Result, email: string, env: Config) {
  const mode=await accountingMode(db,row.user_id)
  if(mode==='wallet')return row.state
  const cfg=walletOnboardingConfiguration(env)
  const fresh=mode==='frozen'&&!!cfg&&await enrolledWalletOnboarding(db,row.user_id)
  if(!fresh&&(mode!=='legacy'||(cfg&&row.state!=='active')))throw new ProviderError('WALLET_ONBOARDING_HELD')
  if (row.state === 'active' || row.state === 'failed') return row.state
  if (result.status !== 'verified') {
    // A delayed/duplicate event may not downgrade a verified account.
    if (row.state === 'verified') throw new ProviderError('KYC_RECONCILIATION_REQUIRED')
    // A completed attempt with missing/reviewable evidence must not be reopened
    // or discarded on an unrelated polling 404. Keep its reference for resend.
    const terminalReview = result.status === 'pending' && !!result.reason
    const close = result.status === 'failed' || terminalReview
    if (row.state === result.status && (!close || !row.session_code)) return row.state
    return (await transition(db, row, result.status, close ? { session_code: null } : {})).state
  }
  if (row.state !== 'verified') row = await transition(db, row, 'verified', { session_code: null })
  if(fresh)return completeFreshWallet(db,{customerId:row.user_id,email},row.provider_ref,{method:row.method,...result.identity},env)
  if (!env.HEPAID_SECRET_KEY?.startsWith('hp_test_sk_')) throw new ProviderError('HEPAID_SANDBOX_CONFIG')
  // reserve uses a deterministic per-user reference and provider idempotency key.
  await requireLegacyAccounting(db,row.user_id)
  const account = await reserve(env.HEPAID_SECRET_KEY, row.user_id, email, row.method, result.identity)
  return (await transition(db, row, 'active', account)).state
}

export function diagnose(error: unknown, stage: string, requestId: string) {
  const code = error instanceof ProviderError ? error.code : 'KYC_INTERNAL_ERROR'
  const httpStatus = error instanceof ProviderError ? error.httpStatus : undefined
  // Deliberately exclude provider response bodies, raw exceptions, IDs and PII.
  console.warn(JSON.stringify({ event: 'kyc_error', stage, code, httpStatus, requestId }))
  return { code, httpStatus }
}

export function canRestartMissing(row: Row, now = Date.now()) {
  return !!row.session_code && ['started','pending'].includes(row.state) && now - Date.parse(row.updated_at) >= 15 * 60_000
}
