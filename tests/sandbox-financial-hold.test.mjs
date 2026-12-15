import test from 'node:test'
import assert from 'node:assert/strict'
import {sandboxFinancialHold,sandboxPaymentAllowed,sandboxAdminAllowed,requireSandboxFinancialExecution} from '../server/sandbox-financial-hold.ts'
import {transfer} from '../server/hepaid.ts'
import {dispatch,payout} from '../server/dispatch.ts'
import {syncAccount,syncAccounts} from '../server/credits.ts'
import {checkPayin} from '../server/payins.ts'
test('explicit sandbox stages fail closed for legacy and wallet financial actions',()=>{
 for(const stage of ['baseline','onboarding','unexpected','']){
  const env={PAYSPLIT_SANDBOX_STAGE:stage,PAYSPLIT_WALLET_SUBMISSION:'true'}
  assert.equal(sandboxFinancialHold(env),true)
  for(const action of ['sync','manual','preview','wallet-split-run','wallet-split-review','wallet-recover',null,'unknown'])assert.equal(sandboxPaymentAllowed(action,env),false)
  for(const action of ['submit','reconcile','wallet_submit','wallet_prepare','wallet_cancel','wallet_review'])assert.equal(sandboxAdminAllowed(action,env),false)
  for(const action of ['accounting','wallet-analytics','wallet-history','wallet-statement','wallet-salary-account'])assert.equal(sandboxPaymentAllowed(action,env),true)
  assert.equal(sandboxAdminAllowed('overview',env),true)
  assert.throws(()=>requireSandboxFinancialExecution(env))
 }
 assert.equal(sandboxFinancialHold({}),false)
 assert.equal(sandboxPaymentAllowed('manual',{}),true)
 assert.equal(sandboxAdminAllowed('submit',{}),true)
})
test('legacy lower-level paths deny before database access or transfer submission',async()=>{
 const old=process.env.PAYSPLIT_SANDBOX_STAGE
 process.env.PAYSPLIT_SANDBOX_STAGE='onboarding'
 const db=new Proxy({},{get(){assert.fail('Unexpected database access')}})
 const key='hp_test_sk_fixture'
 const originalFetch=globalThis.fetch
 globalThis.fetch=async()=>assert.fail('Unexpected provider access')
 try{
  for(const run of [()=>transfer(key,'fixture',100,{bank_code:'001',account_name:'Fixture',account_number:'0000000000'},true),()=>dispatch(db),()=>payout(db,'fixture',key),()=>syncAccount(db,key,'fixture'),()=>syncAccounts(db,key),()=>checkPayin(db,'fixture',key,true)])
   await assert.rejects(run,/Sandbox financial execution held/)
 }finally{
  globalThis.fetch=originalFetch
  if(old===undefined)delete process.env.PAYSPLIT_SANDBOX_STAGE
  else process.env.PAYSPLIT_SANDBOX_STAGE=old
 }
})

test('all Vercel-hosted assessment builds hold financial execution even without stage flags',()=>{
 for(const env of [{VERCEL_ENV:'production'},{VERCEL_ENV:'preview'},{VERCEL:'1'}]){
  assert.equal(sandboxFinancialHold(env),true)
  assert.equal(sandboxPaymentAllowed('accounting',env),true)
  assert.equal(sandboxPaymentAllowed('manual',env),false)
  assert.equal(sandboxAdminAllowed('submit',env),false)
 }
})
