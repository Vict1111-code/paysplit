import test from 'node:test'
import assert from 'node:assert/strict'
import {AccountLoadError,readAccountWithRetry,retryableAccountStatus} from '../shared/account-bootstrap.ts'
test('transient startup errors retry without surfacing a premature failure',async()=>{
 let calls=0;const delays=[]
 const result=await readAccountWithRetry(async()=>{if(++calls<3)throw new AccountLoadError(true);return {mode:'wallet'}},async ms=>{delays.push(ms)})
 assert.deepEqual(result,{mode:'wallet'});assert.deepEqual(delays,[400,1000])
})
test('persistent failures stop and authentication or authorization errors never infer a mode',async()=>{
 for(const retryable of [false,true]){
  let calls=0
  await assert.rejects(readAccountWithRetry(async()=>{calls++;throw new AccountLoadError(retryable)},async()=>{}))
  assert.equal(calls,retryable?3:1)
 }
 for(const s of [400,401,403,409,200])assert.equal(retryableAccountStatus(s),false)
 for(const s of [408,429,500,503])assert.equal(retryableAccountStatus(s),true)
})
