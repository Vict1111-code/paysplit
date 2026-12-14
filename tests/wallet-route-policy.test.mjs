import test from 'node:test'
import assert from 'node:assert/strict'
import {recoveryConfiguration,recoveryRequest,assertRecoveryOwner,matchSignedCredit,persistMatchedCredit} from '../server/wallet-route-policy.ts'
const uuid=n=>'f1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=uuid(1),payment=uuid(2),wallet=uuid(3),ref='salary_wallet_'+owner,paid='2026-12-14T10:00:00Z'
const env={PAYSPLIT_WALLET_RECOVERY:'true',PAYSPLIT_ACCOUNTING_FENCE:'true',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:uuid(4),HEPAID_ORGANIZATION_ID:uuid(5)}
const args={event:uuid(6),payment,owner_id:owner,provider_wallet:wallet,reference:ref,gross:10000,fee:200,payer:'Recipient',paid}
const evidence={payment,movement:uuid(7),transaction_reference:'fixture',owner_id:owner,provider_wallet:wallet,wallet_reference:ref,gross:10000,fee:200,payer:'Recipient',net:9800,paid,movement_at:paid}
test('recovery is off by default and requires fence and pinned sandbox identity',()=>{
 assert.equal(recoveryConfiguration({}),null)
 assert.equal(recoveryConfiguration({...env,PAYSPLIT_WALLET_RECOVERY:'false'}),null)
 assert.deepEqual(recoveryConfiguration(env).product,{productId:uuid(4),organizationId:uuid(5)})
 for(const patch of [{PAYSPLIT_ACCOUNTING_FENCE:'false'},{HEPAID_SECRET_KEY:'hp_live_sk_fixture'},{HEPAID_PRODUCT_ID:'wrong'},{PAYSPLIT_WALLET_RECOVERY:'maybe'}])
  assert.throws(()=>recoveryConfiguration({...env,...patch}))
})
test('only targeted requests and authenticated wallet owner are accepted',()=>{
 assert.deepEqual(recoveryRequest({kind:'payout',id:payment,owner:uuid(9)}),{kind:'payout',id:payment})
 assert.deepEqual(recoveryRequest({kind:'bank',reference:'fixture'}),{kind:'bank',reference:'fixture'})
 for(const bad of [{kind:'payout',id:'invalid'},{kind:'bank',reference:'../other'},{kind:'submit',id:payment},null])assert.throws(()=>recoveryRequest(bad))
 assertRecoveryOwner(owner,owner,'wallet')
 for(const [actual,mode] of [[uuid(9),'wallet'],[owner,'frozen'],[owner,'legacy']])assert.throws(()=>assertRecoveryOwner(owner,actual,mode))
})
test('signed event must match independent provider evidence before any writes',async()=>{
 for(const patch of [{payment:uuid(9)},{owner_id:uuid(9)},{provider_wallet:uuid(9)},{fee:201},{payer:'Organization'},{paid:'2026-12-13T10:00:00Z'}]){
  assert.throws(()=>matchSignedCredit(args,{...evidence,...patch}))
  await assert.rejects(persistMatchedCredit(args,{...evidence,...patch},{async capture(){assert.fail('capture')},async post(){assert.fail('post')}}))
 }
})
test('capture precedes posting; event conflict never posts and failed posting remains retryable',async()=>{
 const calls=[]
 const port={async capture(){calls.push('capture');return payment},async post(){calls.push('post');return payment}}
 assert.equal(await persistMatchedCredit(args,evidence,port),payment)
 assert.deepEqual(calls,['capture','post'])
 await assert.rejects(persistMatchedCredit(args,evidence,{async capture(){throw Error('conflict')},async post(){assert.fail('post')}}))
 await assert.rejects(persistMatchedCredit(args,evidence,{...port,async post(){throw Error('database failure')}}))
 assert.equal(await persistMatchedCredit(args,evidence,port),payment)
})
