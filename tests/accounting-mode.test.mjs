import test from 'node:test'
import assert from 'node:assert/strict'
import {modeFenceEnabled,accountingMode,requireLegacyAccounting,customerAccountingSummary} from '../server/accounting-mode.ts'
const owner='fixture-owner'
test('explicit staged switch preserves legacy before migration',async()=>{
 const db={async rpc(){assert.fail('unexpected RPC')}}
 assert.equal(modeFenceEnabled('false'),false)
 assert.equal(modeFenceEnabled('true'),true)
 assert.throws(()=>modeFenceEnabled('invalid'))
 assert.equal(await accountingMode(db,owner,false),'legacy')
 assert.deepEqual(await customerAccountingSummary(db,owner,false),{mode:'legacy'})
})
test('enabled mode gate fails closed on missing RPC and nonlegacy modes',async()=>{
 for(const data of ['wallet','frozen','unexpected',null]){
  const db={async rpc(name,args){assert.equal(name,'wallet_accounting_mode');assert.equal(args.owner_id,owner);return {data,error:null}}}
  await assert.rejects(requireLegacyAccounting(db,owner,true))
 }
 await assert.rejects(accountingMode({async rpc(){return {error:{code:'PGRST202'},data:null}}},owner,true))
 await requireLegacyAccounting({async rpc(){return {data:'legacy',error:null}}},owner,true)
})
test('customer summary exposes only mode-selected wallet amounts and no raw fields',async()=>{
 const data={mode:'wallet',state:'available',salary_kobo:'9800',savings_kobo:'2000',reserved_kobo:'1000',spendable_kobo:'8800',private:'hidden'}
 const db={async rpc(name,args){assert.equal(args.owner_id,owner);return {data:name==='wallet_accounting_mode'?'wallet':data,error:null}}}
 const r=await customerAccountingSummary(db,owner,true)
 assert.equal(r.spendable_kobo,'8800');assert.equal('private' in r,false)
 data.spendable_kobo='9999';await assert.rejects(customerAccountingSummary(db,owner,true))
 const frozen=row=>({async rpc(){return {data:'frozen',error:null}},from(table){assert.equal(table,'wallet_onboarding_intents');return {select(){return this},eq(key,value){assert.equal(key,'user_id');assert.equal(value,owner);return this},async maybeSingle(){return {data:row,error:null}}}}})
 assert.deepEqual(await customerAccountingSummary(frozen(null),owner,true),{mode:'frozen',state:'unavailable',onboarding:false})
 assert.deepEqual(await customerAccountingSummary(frozen({user_id:owner,completed_at:null,private:'hidden'}),owner,true),{mode:'frozen',state:'unavailable',onboarding:true})
 assert.deepEqual(await customerAccountingSummary(frozen({user_id:'other',completed_at:null}),owner,true),{mode:'frozen',state:'unavailable',onboarding:false})
})
