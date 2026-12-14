export type Method = 'bvn' | 'nin'
type Identity = { number: string, name: string }
export type Result = { status: 'pending' | 'failed' } | { status: 'verified', identity: Identity }
export type Checks = {
  status?: boolean
  verification_status?: string
  reference_id?: string
  widget_id?: string
  id_type?: string
  data?: {
    selfie?: { status?: boolean, data?: { liveness_score?: unknown, match_score?: unknown } }
    government_data?: { status?: boolean, data?: Partial<Record<Method, Record<string, unknown>>> }
  }
}

export class ProviderError extends Error {
  code: string
  httpStatus?: number
  constructor(code: string, httpStatus?: number) {
    super(code)
    this.name = 'ProviderError'
    this.code = code
    this.httpStatus = httpStatus
  }
}

export function widgetId(env: Config) {
  const id = env.DOJAH_WIDGET_ID?.trim()
  if (!id || !/^[a-fA-F0-9]{24}$/.test(id)) throw new ProviderError('DOJAH_WIDGET_CONFIG')
  return id
}

export function assess(result: Checks, reference: string, method: Method): Result {
  if (!result || result.reference_id !== reference) throw new ProviderError('DOJAH_REFERENCE_MISMATCH')
  if (['Failed','Abandoned'].includes(result.verification_status ?? '')) return { status: 'failed' }
  if (['Ongoing','Pending'].includes(result.verification_status ?? '')) return { status: 'pending' }
  if (result.verification_status !== 'Completed') throw new ProviderError('DOJAH_RESULT_SCHEMA')
  const government = result.data?.government_data
  const entry = government?.data?.[method]
  const record = entry?.entity && typeof entry.entity === 'object' ? entry.entity as Record<string, unknown> : entry
  if (result.status !== true || result.data?.selfie?.status !== true ||
      government?.status !== true || !record) return { status: 'failed' }
  if (result.id_type && result.id_type.toLowerCase() !== method) return { status: 'failed' }
  // Require explicit evidence for both mandatory biometric checks. Null/missing
  // scores need provider clarification; never approve on an overall flag alone.
  const scores = result.data?.selfie?.data
  const validScore = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100
  if (!validScore(scores?.liveness_score) || !validScore(scores?.match_score))
    throw new ProviderError('DOJAH_BIOMETRIC_EVIDENCE_MISSING')
  if (scores.liveness_score < 65 || scores.match_score < 65) return { status: 'failed' }
  const number = record[method]
  const first = record.first_name
  const last = record.last_name
  if (typeof number !== 'string' || !/^\d{11}$/.test(number) ||
      typeof first !== 'string' || !first.trim() || typeof last !== 'string' || !last.trim())
    throw new ProviderError('DOJAH_IDENTITY_SCHEMA')
  return { status: 'verified', identity: { number, name: first.trim() + ' ' + last.trim() } }
}

export type Config = Record<string, string | undefined>

async function request(url: string, headers: Record<string,string>, body?: object) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET', headers: { ...headers, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(12000)
  })
  if (!response.ok) throw new ProviderError('PROVIDER_HTTP_ERROR', response.status)
  try { return await response.json() } catch { throw new ProviderError('PROVIDER_JSON_ERROR') }
}

export function dojah(env: Config) {
  const base = 'https://sandbox.dojah.io/api/v1/kyc/verification'
  const headers = { Authorization: env.DOJAH_SECRET_KEY!, AppId: env.DOJAH_APP_ID! }
  return {
    async start(method: Method) {
      const result = await request(base + '/initiate', headers, {
        widget_id: widgetId(env), type: method + '_with_selfie'
      })
      const { reference_id, ucode } = result.entity ?? {}
      if (typeof reference_id !== 'string' || !reference_id ||
          typeof ucode !== 'string' || !/^[\w-]+$/.test(ucode)) throw new ProviderError('DOJAH_SESSION_SCHEMA')
      return { provider_ref: reference_id, session_code: ucode }
    },
    async check(reference: string, method: Method) {
      const result = await request(base + '?reference_id=' + encodeURIComponent(reference), headers)
      if (result?.widget_id && result.widget_id !== widgetId(env)) throw new ProviderError('DOJAH_WIDGET_MISMATCH')
      return assess(result, reference, method)
    }
  }
}

export async function reserve(key: string, userId: string, email: string, method: Method, identity: Identity) {
  if (!key.startsWith('hp_test_sk_')) throw Error('Sandbox required')
  const reference = 'salary_' + userId
  const result = await request('https://hepaid-be-dev-14573850302.europe-west1.run.app/v1/virtual-accounts',
    { Authorization: 'Bearer ' + key, 'Idempotency-Key': reference },
    { reference, currency: 'NGN', customer: { externalId: userId, email, name: identity.name },
      identity: { type: method === 'bvn' ? 'Bvn' : 'Nin', number: identity.number } })
  const data = result.data
  const bank = data?.accounts?.[0]
  if (result.success !== true || data?.mode !== 'Test' || data.status !== 'Active' ||
      data.currency !== 'NGN' || data.reference !== reference || data.customer?.externalId !== userId ||
      typeof data.id !== 'string' || !data.id || typeof bank?.accountNumber !== 'string' ||
      !/^\d{10}$/.test(bank.accountNumber) || !bank.bankName || !bank.accountName)
    throw Error('Account unavailable')
  return { account_id: data.id, account_number: bank.accountNumber,
    bank_code: bank.bankCode ?? null, bank: bank.bankName, account_name: bank.accountName }
}
