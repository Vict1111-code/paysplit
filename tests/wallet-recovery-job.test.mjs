import test from 'node:test'
import assert from 'node:assert/strict'
import {runRecoveryJob,workerEnabled} from '../server/wallet-recovery-job.ts'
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
