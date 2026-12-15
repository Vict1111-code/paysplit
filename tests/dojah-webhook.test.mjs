import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Exercise emitted JavaScript, not only native TypeScript execution.
// Keep the temp output below the repository so Node can resolve dependencies.
const root = fileURLToPath(new URL('../', import.meta.url))
const out = mkdtempSync(join(root, '.kyc-runtime-'))
test.after(() => rmSync(out, { recursive: true, force: true }))
execFileSync(process.execPath, [
  join(root, 'node_modules/typescript/bin/tsc'),
  '--target', 'ES2022', '--module', 'ESNext',
  '--moduleResolution', 'Bundler', '--strict', '--skipLibCheck', '--rewriteRelativeImportExtensions',
  '--rootDir', root, '--outDir', out,
  'api/onboarding.ts', 'api/webhooks/dojah.ts', 'api/kyc.ts'
], { cwd: root, stdio: 'inherit' })
const emitted = path => import(pathToFileURL(join(out, path)).href)
const { signedDojah, parseDojah } = await emitted('server/dojah-webhook.js')
const { canRestartMissing, reconcile } = await emitted('server/kyc-lifecycle.js')

test('compiled API entrypoints load and reject unsupported or unauthorized requests', async () => {
  const { default: onboarding } = await emitted('api/onboarding.js')
  const { default: webhook } = await emitted('api/webhooks/dojah.js')
  const { default: native } = await emitted('api/kyc.js')
  assert.equal((await native.fetch(new Request('https://example.invalid/api/kyc'))).status,405)
  assert.equal((await native.fetch(new Request('https://example.invalid/api/kyc',{method:'POST'}))).status,401)
  assert.equal((await onboarding.fetch(new Request('https://example.invalid/api/onboarding'))).status, 405)
  assert.equal((await webhook.fetch(new Request('https://example.invalid/api/webhooks/dojah'))).status, 405)
  assert.equal((await onboarding.fetch(new Request('https://example.invalid/api/onboarding', { method: 'POST' }))).status, 401)
})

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
  const old = { state: 'started', session_code:'test-session', updated_at: '2026-12-14T11:40:00Z' }
  assert.equal(canRestartMissing(old, now), true)
  assert.equal(canRestartMissing({ ...old, updated_at: '2026-12-14T11:59:00Z' }, now), false)
  assert.equal(canRestartMissing({...old,state:'pending',session_code:null},now),false)
  for (const state of ['verified','active','failed']) assert.equal(canRestartMissing({ ...old,state }, now), false)
})
test('terminal attempts ignore replayed results without touching the database', async () => {
  for (const state of ['active','failed']) {
    assert.equal(await reconcile({}, {state}, {status:'pending'}, '', {}), state)
  }
  await assert.rejects(reconcile({}, {state:'verified'}, {status:'failed'}, '', {}))
})

test('native onboarding runtime rejects unsafe configuration before any network call',async()=>{
 const {default:native}=await emitted('api/kyc.js')
 const {default:hosted}=await emitted('api/onboarding.js')
 const {default:webhook}=await emitted('api/webhooks/dojah.js')
 const {assertNativeSandboxTarget}=await emitted('server/native-sandbox-target.js')
 const ref='abcdefghijklmnopqrst',shared='bcdefghijklmnopqrstu'
 const env={PAYSPLIT_SANDBOX_STAGE:'onboarding',PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF:ref,PAYSPLIT_SHARED_PROJECT_REF:shared,VITE_SUPABASE_URL:'https://'+ref+'.supabase.co',VERCEL_ENV:'preview',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_ONBOARDING:'true',PAYSPLIT_CUSTOM_KYC:'true',DOJAH_BASE_URL:'https://sandbox.dojah.io',DOJAH_APP_ID:'fixture',DOJAH_SECRET_KEY:'fixture',SUPABASE_SECRET_KEY:'sb_secret_fixture',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:'af000000-0000-4000-8000-000000000001',HEPAID_ORGANIZATION_ID:'af000000-0000-4000-8000-000000000002'}
 assert.doesNotThrow(()=>assertNativeSandboxTarget(env))
 assert.doesNotThrow(()=>assertNativeSandboxTarget({...env,VERCEL_ENV:'production',PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'true'}))
 assert.throws(()=>assertNativeSandboxTarget({...env,VERCEL_ENV:'production',PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'true',VITE_SUPABASE_URL:'https://'+shared+'.supabase.co'}))
 assert.throws(()=>assertNativeSandboxTarget({...env,VERCEL_ENV:'production',PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'true',PAYSPLIT_WALLET_SUBMISSION:'true'}))
 const patches=[{PAYSPLIT_SANDBOX_STAGE:'baseline'},{PAYSPLIT_SANDBOX_STAGE:undefined},{PAYSPLIT_SHARED_PROJECT_REF:ref},{VITE_SUPABASE_URL:'https://'+shared+'.supabase.co'},{VITE_SUPABASE_URL:'https://'+ref+'.supabase.co/extra'},{VERCEL_ENV:'production'},{PAYSPLIT_WALLET_SUBMISSION:'true'},{PAYSPLIT_WALLET_RECOVERY:'true'},{DOJAH_SANDBOX_ACCEPT_SIMULATED_BIOMETRICS:'true'},{PAYSPLIT_ACCOUNTING_FENCE:'false'}]
 const keys=[...new Set([...Object.keys(env),...patches.flatMap(Object.keys)])]
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]))
 const originalFetch=globalThis.fetch
 let calls=0
 globalThis.fetch=async()=>{calls++;throw Error('Unexpected network request')}
 function assign(values){for(const k of keys){if(values[k]===undefined)delete process.env[k];else process.env[k]=values[k]}}
 const req=()=>new Request('https://fixture.invalid/api/kyc',{method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},body:JSON.stringify({action:'status'})})
 try{
  for(const patch of patches){
   const invalid={...env,...patch}
   assert.throws(()=>assertNativeSandboxTarget(invalid))
   assign(invalid)
   assert.equal((await native.fetch(req())).status,503)
  }
  assign(env)
  assert.equal((await hosted.fetch(req())).status,503)
  assert.equal((await webhook.fetch(req())).status,503)
  assert.equal(calls,0)
 }finally{assign(old);globalThis.fetch=originalFetch}
})
