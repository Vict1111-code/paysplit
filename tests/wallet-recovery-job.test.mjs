import test from 'node:test'
import assert from 'node:assert/strict'
import {runRecoveryJob,runRecoveryAndSavings,workerEnabled,runRecoveryBatch,workerBatchLimit} from '../server/wallet-recovery-job.ts'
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

test('batch limit defaults to one and cannot exceed five',()=>{
 assert.equal(workerBatchLimit(undefined),1);assert.equal(workerBatchLimit('5'),5)
 for(const v of ['0','6','1.5','01','true',''])assert.throws(()=>workerBatchLimit(v))
})
test('batch is sequential and reports aggregate outcomes without identifiers',async()=>{
 const order=[];let n=0
 const port={async claim(){return ++n<=3?{owner:'owner'+n,token:'secret'+n}:null},async run(o){order.push('run:'+o);return o==='owner2'?'held':'complete'},async finish(l){order.push('finish:'+l.owner);return true}}
 const r=await runRecoveryBatch(port,5,()=>0)
 assert.deepEqual(r,{state:'held',counts:{complete:2,held:1,error:0,lease_lost:0},stop:'idle',elapsed_ms:0})
 assert.deepEqual(order,['run:owner1','finish:owner1','run:owner2','finish:owner2','run:owner3','finish:owner3'])
 assert.ok(!JSON.stringify(r).includes('owner'));assert.ok(!JSON.stringify(r).includes('secret'))
})
test('admission budget completes existing lease before stopping',async()=>{
 let time=0,claims=0,finishes=0
 const r=await runRecoveryBatch({async claim(){claims++;return lease},async run(){time=25000;return 'complete'},async finish(){finishes++;return true}},5,()=>time,20000)
 assert.equal(r.stop,'budget');assert.equal(claims,1);assert.equal(finishes,1)
})
test('lease loss, RPC failure and repeated owner stop batch',async()=>{
 const p={async claim(){return lease},async run(){return 'complete'},async finish(){return true}}
 assert.equal((await runRecoveryBatch({...p,async finish(){return false}},5,()=>0)).state,'lease_lost')
 assert.equal((await runRecoveryBatch({...p,async claim(){throw Error('secret')}},5,()=>0)).state,'error')
 assert.equal((await runRecoveryBatch(p,5,()=>0)).state,'error')
})
