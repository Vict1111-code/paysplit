import test from 'node:test'
import assert from 'node:assert/strict'
import {runRecoveryJob,runRecoveryAndSavings,workerEnabled} from '../server/wallet-recovery-job.ts'
const lease={owner:'owner',token:'token'}
test('disabled by default and invalid flag fails closed',()=>{
 assert.equal(workerEnabled(undefined),false);assert.equal(workerEnabled('false'),false)
 assert.equal(workerEnabled('true'),true);assert.throws(()=>workerEnabled('maybe'))
})
test('one lease per invocation, idle when no work',async()=>{
 let runs=0
 const port={async claim(){return lease},async run(owner){assert.equal(owner,lease.owner);runs++;return 'complete'},async finish(l,o){assert.equal(l,lease);assert.equal(o,'complete');return true}}
 assert.equal((await runRecoveryJob(port)).state,'complete')
 assert.equal(runs,1)
 assert.equal((await runRecoveryJob({...port,async claim(){return null}})).state,'idle')
 assert.equal(runs,1)
})
test('exception reports error, stale lease cannot report completion',async()=>{
 const port={async claim(){return lease},async run(){throw Error('provider unavailable')},async finish(l,o){assert.equal(o,'error');return true}}
 assert.equal((await runRecoveryJob(port)).state,'error')
 assert.equal((await runRecoveryJob({...port,async finish(){return false}})).state,'lease_lost')
})

test('savings worker never allocates when disabled or recovery held',async()=>{
 let calls=0
 const port={async recover(){return 'complete'},async allocate(){calls++;return {state:'executed'}}}
 assert.equal(await runRecoveryAndSavings('owner',false,port),'complete')
 assert.equal(await runRecoveryAndSavings('owner',true,{...port,async recover(){return 'held'}}),'held')
 assert.equal(calls,0)
 await assert.rejects(runRecoveryAndSavings('owner',true,{...port,async recover(){throw Error('unavailable')}}))
 assert.equal(calls,0)
})
test('bounded worker maps allocation outcomes without exposing financial details',async()=>{
 for(const [state,outcome] of [['executed','complete'],['already_allocated','complete'],['idle','complete'],['no_credit','complete'],['no_rules','complete'],['beneficiary_held','held'],['held','held'],['unexpected','error']]){
  const order=[]
  const result=await runRecoveryAndSavings('owner',true,{async recover(o){assert.equal(o,'owner');order.push('recovery');return 'complete'},async allocate(o){assert.equal(o,'owner');order.push('allocation');return {state}}})
  assert.equal(result,outcome);assert.deepEqual(order,['recovery','allocation'])
 }
})
