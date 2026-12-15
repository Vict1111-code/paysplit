import test from 'node:test'
import assert from 'node:assert/strict'
import { assess, reserve, dojah, widgetId, serverSecret } from '../server/providers.ts'
import { nextPayday } from '../shared/payday.ts'

test('month ends and calendar rollover use Lagos time', () => {
  assert.equal(nextPayday(31, new Date('2028-02-11')).getUTCDate(), 29)
  assert.equal(nextPayday(31, new Date('2027-02-11')).getUTCDate(), 28)
  assert.equal(nextPayday(1, new Date('2026-12-31T23:15Z')).toISOString().slice(0,10), '2027-01-01')
  assert.throws(() => nextPayday(32))
})

const identity = { number: '00000000000', name: 'Sandbox Person' }
const result = {
  status: true, reference_id: 'ref', verification_status: 'Completed',
  data: { selfie: { status: true, data: { liveness_score: 90, match_score: 90 } }, government_data: { status: true,
    data: { bvn: { bvn: identity.number, first_name: 'Sandbox', last_name: 'Person' } } } }
}

test('provider must confirm the same reference, selected identity and liveness', () => {
  assert.deepEqual(assess(result, 'ref', 'bvn'), { status: 'verified', identity })
  assert.throws(() => assess(result, 'wrong', 'bvn'))
  assert.equal(assess(result, 'ref', 'nin').status, 'failed')
  const missing = structuredClone(result)
  delete missing.data.selfie
  assert.equal(assess(missing, 'ref', 'bvn').status, 'failed')
  assert.equal(assess({ ...result, verification_status: 'Pending' }, 'ref', 'bvn').status, 'pending')
  assert.equal(assess({ ...result, verification_status: 'Abandoned' }, 'ref', 'bvn').status, 'failed')
})

test('never send a non-test key and reuse a stable reservation reference', async t => {
  const requests = []
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push(init)
    return Response.json({ success: true, data: {
      mode: 'Test', currency: 'NGN', status: 'Active', id: 'sandbox',
      reference: 'salary_test', customer: { externalId: 'test' },
      accounts: [{ bankName: 'Example', accountNumber: '0000000000', accountName: 'Test' }]
    } })
  })
  const create = key => reserve(key, 'test', 'user@example.invalid', 'bvn', identity)
  await assert.rejects(create('wrong'))
  assert.equal(fetch.mock.callCount(), 0)
  await create('hp_test_sk_example')
  await create('hp_test_sk_example')
  assert.equal(requests[0].headers['Idempotency-Key'], 'salary_test')
  assert.deepEqual(requests[0], requests[1])
})

test('nested government identity records and explicit biometric evidence', () => {
  const nested = structuredClone(result)
  nested.data.government_data.data.bvn = { entity: nested.data.government_data.data.bvn }
  assert.deepEqual(assess(nested, 'ref', 'bvn'), { status: 'verified', identity })
  const missing = structuredClone(result)
  delete missing.data.selfie.data.match_score
  assert.deepEqual(assess(missing, 'ref', 'bvn'), { status: 'pending', reason: 'biometric_evidence' })
  const weak = structuredClone(result)
  weak.data.selfie.data.match_score = 20
  assert.equal(assess(weak, 'ref', 'bvn').status, 'failed')
})

test('widget config and provider HTTP errors preserve safe diagnostics', async t => {
  const env = { DOJAH_WIDGET_ID: '0123456789abcdef01234567' }
  assert.equal(widgetId(env), env.DOJAH_WIDGET_ID)
  assert.throws(() => widgetId({ DOJAH_WIDGET_ID: 'https://identity.dojah.io?widget_id=x' }))
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'not found' }, { status: 404 }))
  await assert.rejects(dojah(env).check('ref','bvn'), error => error.httpStatus === 404)
})

test('missing scores are pending by default; sandbox simulation requires explicit authenticated context', () => {
  const env = { DOJAH_WIDGET_ID: '0123456789abcdef01234567', DOJAH_WEBHOOK_SECRET: 'test', HEPAID_SECRET_KEY: 'hp_test_sk_example', DOJAH_SANDBOX_ACCEPT_SIMULATED_BIOMETRICS: 'true' }
  const sample = { ...structuredClone(result), widget_id: env.DOJAH_WIDGET_ID, id_type: 'BVN', verification_mode: 'LIVENESS' }
  sample.data.selfie.data = { liveness_score: null, match_score: null }
  assert.equal(assess(sample, 'ref', 'bvn').status, 'pending')
  assert.equal(assess(sample, 'ref', 'bvn', { env }).status, 'pending')
  const signed = { signedSandbox: true, env }
  assert.deepEqual(assess(sample, 'ref', 'bvn', signed), { status: 'verified', identity, simulatedBiometrics: true })
  for (const e of [{...env, HEPAID_SECRET_KEY:'hp_live_sk_example'}, {...env, DOJAH_SANDBOX_ACCEPT_SIMULATED_BIOMETRICS:'false'}, {...env, DOJAH_WEBHOOK_SECRET:''}])
    assert.equal(assess(sample, 'ref', 'bvn', { signedSandbox:true, env:e }).status, 'pending')
  assert.equal(assess({...sample, widget_id:'1123456789abcdef01234567'}, 'ref','bvn',signed).status,'pending')
  assert.equal(assess({...sample, verification_mode:'UPLOAD'}, 'ref','bvn',signed).status,'pending')
  assert.equal(assess({...sample, status:false}, 'ref','bvn',signed).status,'failed')
  for (const score of [40, '90', -1, 101]) {
    sample.data.selfie.data.match_score = score
    assert.equal(assess(sample, 'ref','bvn',signed).status,'pending')
  }
  sample.data.selfie.data.match_score = 20
  assert.equal(assess(sample, 'ref','bvn',signed).status,'failed')
})
test('backend rejects public and malformed Supabase keys', () => {
  assert.equal(serverSecret({ SUPABASE_SECRET_KEY:'sb_secret_example' }), 'sb_secret_example')
  for (const value of ['sb_publishable_example','', 'sb_secret_']) assert.throws(() => serverSecret({ SUPABASE_SECRET_KEY:value }))
})
