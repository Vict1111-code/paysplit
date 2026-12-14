import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { signedDojah, parseDojah } from '../server/dojah-webhook.ts'
import { canRestartMissing, reconcile } from '../server/kyc-lifecycle.ts'

const env = { DOJAH_WIDGET_ID: '0123456789abcdef01234567' }
const secret = 'synthetic-test-secret'
const raw = new TextEncoder().encode(JSON.stringify({ widget_id: env.DOJAH_WIDGET_ID, reference_id: 'DJ-1234567890', verification_status: 'Completed' }))
test('Dojah signature binds exact bytes and rejects tampering', () => {
  const sig = createHmac('sha256', secret).update(raw).digest('hex')
  assert.equal(signedDojah(raw, sig, secret), true)
  assert.equal(signedDojah(new TextEncoder().encode('{}'), sig, secret), false)
  assert.equal(signedDojah(raw, sig, 'wrong'), false)
  assert.equal(signedDojah(raw, 'malformed', secret), false)
  assert.equal(signedDojah(raw, sig, ''), false)
})
test('Dojah events require the configured widget and a reference', () => {
  assert.equal(parseDojah(raw, env).reference_id, 'DJ-1234567890')
  assert.throws(() => parseDojah(raw, { DOJAH_WIDGET_ID: '1123456789abcdef01234567' }))
  assert.throws(() => parseDojah(new TextEncoder().encode('{}'), env))
})
test('missing-session recovery is age-gated and cannot reset verified or active records', () => {
  const now = Date.parse('2026-12-14T12:00:00Z')
  const old = { state: 'started', updated_at: '2026-12-14T11:40:00Z' }
  assert.equal(canRestartMissing(old, now), true)
  assert.equal(canRestartMissing({ ...old, updated_at: '2026-12-14T11:59:00Z' }, now), false)
  for (const state of ['verified','active','failed']) assert.equal(canRestartMissing({ ...old,state }, now), false)
})
test('terminal attempts ignore replayed results without touching the database', async () => {
  for (const state of ['active','failed']) {
    assert.equal(await reconcile({}, {state}, {status:'pending'}, '', {}), state)
  }
  await assert.rejects(reconcile({}, {state:'verified'}, {status:'failed'}, '', {}))
})
