type Method = 'bvn' | 'nin'
type Identity = { number: string, name: string }
type Result = { status: 'pending' | 'failed' } | { status: 'verified', identity: Identity }
type Checks = {
  status?: boolean
  verification_status?: string
  reference_id?: string
  data?: {
    selfie?: { status?: boolean }
    government_data?: { status?: boolean, data?: Partial<Record<Method, Record<string, unknown>>> }
  }
}

export function assess(result: Checks, reference: string, method: Method): Result {
  if (result.reference_id !== reference) throw Error('Mismatched verification')
  if (['Failed','Abandoned'].includes(result.verification_status ?? '')) return { status: 'failed' }
  if (result.verification_status !== 'Completed') return { status: 'pending' }
  const government = result.data?.government_data
  const record = government?.data?.[method]
  if (result.status !== true || result.data?.selfie?.status !== true ||
      government?.status !== true || !record) return { status: 'failed' }
  const number = record[method]
  const first = record.first_name
  const last = record.last_name
  if (typeof number !== 'string' || !/^\d{11}$/.test(number) ||
      typeof first !== 'string' || !first.trim() || typeof last !== 'string' || !last.trim())
    throw Error('Missing verified details')
  return { status: 'verified', identity: { number, name: first.trim() + ' ' + last.trim() } }
}

export type Config = Record<string, string | undefined>

async function request(url: string, headers: Record<string,string>, body?: object) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET', headers: { ...headers, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(12000)
  })
  if (!response.ok) throw Error('Provider unavailable')
  return response.json()
}

export function dojah(env: Config) {
  const base = 'https://sandbox.dojah.io/api/v1/kyc/verification'
  const headers = { Authorization: env.DOJAH_SECRET_KEY!, AppId: env.DOJAH_APP_ID! }
  return {
    async start(method: Method) {
      const result = await request(base + '/initiate', headers, {
        widget_id: env.DOJAH_WIDGET_ID, type: method + '_with_selfie'
      })
      const { reference_id, ucode } = result.entity ?? {}
      if (typeof reference_id !== 'string' || !reference_id ||
          typeof ucode !== 'string' || !/^[\w-]+$/.test(ucode)) throw Error('Invalid session')
      return { provider_ref: reference_id, session_code: ucode }
    },
    async check(reference: string, method: Method) {
      const result = await request(base + '?reference_id=' + encodeURIComponent(reference), headers)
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
