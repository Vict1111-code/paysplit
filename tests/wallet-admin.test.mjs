import test from 'node:test'
import assert from 'node:assert/strict'
import {walletAdminInput,walletAdminEnabled,walletAdminMessage} from '../shared/wallet-admin.ts'
const id=n=>'e2000000-0000-4000-8000-'+String(n).padStart(12,'0')
const payload={id:id(1),wallet:id(2),revision:'a'.repeat(64),amount:10000}
test('wallet admin staging is explicitly gated',()=>{
 assert.equal(walletAdminEnabled({}),false)
 assert.equal(walletAdminEnabled({PAYSPLIT_WALLET_ADMIN:'false'}),false)
 assert.throws(()=>walletAdminEnabled({PAYSPLIT_WALLET_ADMIN:'true'}))
 assert.equal(walletAdminEnabled({PAYSPLIT_WALLET_ADMIN:'true',PAYSPLIT_ACCOUNTING_FENCE:'true'}),true)
})
test('only valid review and immutable preparation payloads are accepted',()=>{
 assert.deepEqual(walletAdminInput('wallet_review',id(3),{}),{operation:'wallet_review',owner:id(3)})
 assert.deepEqual(walletAdminInput('wallet_prepare',id(3),payload).request,payload)
 for(const p of [{...payload,amount:0},{...payload,amount:1.1},{...payload,amount:'10000'},{...payload,revision:'stale'},{...payload,wallet:'wrong'}])
  assert.throws(()=>walletAdminInput('wallet_prepare',id(3),p))
 assert.throws(()=>walletAdminInput('wallet_submit',id(3),payload))
 assert.throws(()=>walletAdminInput('wallet_review','not-a-uuid',{}))
})
test('receipt and submission status cannot be confused with ledger posting',()=>{
 const f={id:id(1),amount:10000,state:'ready',posted:false}
 assert.match(walletAdminMessage(f),/No funds have moved/)
 assert.match(walletAdminMessage({...f,state:'submitting'}),/do not retry/)
 assert.match(walletAdminMessage({...f,state:'confirmed'}),/requires reconciliation/)
 assert.match(walletAdminMessage({...f,state:'confirmed',posted:true}),/salary posted/)
})
