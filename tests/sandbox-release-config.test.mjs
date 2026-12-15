import test from 'node:test'
import assert from 'node:assert/strict'
import {checkSandboxRelease} from '../scripts/sandbox-release-config.mjs'
const ref='abcdefghijklmnopqrst',shared='bcdefghijklmnopqrstu'
const id=n=>'af000000-0000-4000-8000-'+String(n).padStart(12,'0')
const env={PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF:ref,PAYSPLIT_SHARED_PROJECT_REF:shared,VITE_SUPABASE_URL:'https://'+ref+'.supabase.co',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',SUPABASE_SECRET_KEY:'sb_secret_fixture',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:id(1),HEPAID_ORGANIZATION_ID:id(2),CRON_SECRET:'x'.repeat(32)}
test('offline baseline accepts distinct configured target, reports optional integration gaps',()=>{
 const r=checkSandboxRelease(env,24);assert.equal(r.state,'offline_configuration_pass');assert.ok(r.warnings.includes('signed_hepaid_callback_unconfigured'))
 assert.ok(!JSON.stringify(r).includes(env.SUPABASE_SECRET_KEY));assert.ok(!JSON.stringify(r).includes(ref))
})
test('shared or mismatched target, wrong runtime and credential classes fail closed',()=>{
 for(const [changes,node] of [[{PAYSPLIT_SHARED_PROJECT_REF:ref},24],[{VITE_SUPABASE_URL:'https://'+shared+'.supabase.co'},24],[{},26],[{VITE_SUPABASE_PUBLISHABLE_KEY:'sb_secret_fixture'},24],[{HEPAID_SECRET_KEY:'hp_live_sk_fixture'},24],[{HEPAID_PRODUCT_ID:''},24],[{CRON_SECRET:'short'},24],[{PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF:undefined},24]]){
  assert.equal(checkSandboxRelease({...env,...changes},node).state,'held')
 }
})
test('enabled or malformed flags block baseline, invalid batch held',()=>{
 for(const value of ['true','maybe',''])assert.equal(checkSandboxRelease({...env,PAYSPLIT_WALLET_SUBMISSION:value},24).state,'held')
 assert.equal(checkSandboxRelease({...env,PAYSPLIT_WALLET_WORKER_BATCH:'6'},24).state,'held')
})

const onboarding={...env,PAYSPLIT_SANDBOX_STAGE:'onboarding',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_ONBOARDING:'true',PAYSPLIT_CUSTOM_KYC:'true',DOJAH_BASE_URL:'https://sandbox.dojah.io',DOJAH_APP_ID:'fixture',DOJAH_SECRET_KEY:'fixture-secret'}
test('onboarding-only stage requires explicit gates, leaves financial operations disabled',()=>{
 const result=checkSandboxRelease(onboarding,24)
 assert.equal(result.state,'offline_configuration_pass')
 assert.equal(result.stage,'onboarding')
 for(const flag of ['PAYSPLIT_WALLET_ADMIN','PAYSPLIT_WALLET_RECOVERY','PAYSPLIT_WALLET_FUNDING','PAYSPLIT_WALLET_SUBMISSION','PAYSPLIT_WALLET_WORKER','PAYSPLIT_WALLET_AUTO_SAVINGS','PAYSPLIT_WALLET_MANUAL']){
  assert.equal(checkSandboxRelease({...onboarding,[flag]:'true'},24).state,'held')
 }
 for(const patch of [{PAYSPLIT_CUSTOM_KYC:'false'},{PAYSPLIT_WALLET_ONBOARDING:'false'},{PAYSPLIT_ACCOUNTING_FENCE:'false'},{DOJAH_BASE_URL:'https://api.dojah.io'},{DOJAH_SECRET_KEY:''},{DOJAH_SANDBOX_ACCEPT_SIMULATED_BIOMETRICS:'true'},{PAYSPLIT_SANDBOX_STAGE:'wrong'},{SUPABASE_SECRET_KEY:'sb_secret_'}]){
  assert.equal(checkSandboxRelease({...onboarding,...patch},24).state,'held')
 }
})

test('public assessment uses only the fresh isolated key, never legacy fallback',()=>{
 const production={...onboarding,VERCEL_ENV:'production',PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'true',PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:'sb_secret_new_fixture'}
 assert.equal(checkSandboxRelease(production,24).state,'offline_configuration_pass')
 for(const patch of [{PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:undefined},{PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:'sb_secret_'},{VERCEL_ENV:'preview'},{VITE_SUPABASE_URL:'https://'+shared+'.supabase.co'}])assert.equal(checkSandboxRelease({...production,...patch},24).state,'held')
})

test('preparation-only flag requires the isolated production assessment',()=>{
 const prod={...onboarding,VERCEL_ENV:'production',PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'true',PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:'sb_secret_new_fixture',PAYSPLIT_ASSESSMENT_FUNDING_PREPARATION:'true'}
 assert.equal(checkSandboxRelease(prod,24).state,'offline_configuration_pass')
 for(const patch of [{VERCEL_ENV:'preview'},{PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'false'},{PAYSPLIT_WALLET_SUBMISSION:'true'},{PAYSPLIT_WALLET_FUNDING:'true'},{PAYSPLIT_ASSESSMENT_FUNDING_PREPARATION:'invalid'}])assert.equal(checkSandboxRelease({...prod,...patch},24).state,'held')
})
