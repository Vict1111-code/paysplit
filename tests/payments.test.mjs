import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { signed,credit,confirmed,transfer } from '../server/hepaid.ts'

test('webhook signature binds exact bytes and expires after five minutes', () => {
  const key='whsec_fixture'
  const raw=Buffer.from('{"amount":100}')
  const header='t=1000,v1='+createHmac('sha256',key).update('1000.').update(raw).digest('hex')
  assert.ok(signed(raw,header,key,1000000))
  assert.ok(!signed(Buffer.from('{}'),header,key,1000000))
  assert.ok(!signed(raw,header,key,1301000))
  assert.ok(!signed(raw,header,key,690000))
  assert.ok(!signed(raw,'t=1000,v1=xx',key,1000000))
})

test('credit must match its virtual account and a fully paid test transaction', () => {
  const transaction={id:'p',virtualAccountId:'a',currency:'NGN',mode:'Test',status:'Succeeded',
    source:'VirtualAccount',amount:300,amountPaid:300,amountRefunded:0,paidAt:'2026-12-13T10:00Z'}
  const virtualAccount={id:'a',status:'Active',mode:'Test',currency:'NGN'}
  const parse=changes=>credit('e',{transaction:{...transaction,...changes},virtualAccount})
  assert.equal(parse({}).amount_kobo,300)
  for (const bad of [{status:'Pending'},{virtualAccountId:'b'},{mode:'Live'},{amountPaid:200},{amountRefunded:1}])
    assert.throws(()=>parse(bad))
})

test('unmatched outcomes cannot settle a transfer', () => {
  const to={account_number:'0000000000',bank_code:'000'}
  const data={mode:'Test',reference:'ps_test',amount:200,status:'Pending',currency:'NGN',
    recipient:{accountNumber:'0000000000',bankCode:'000'}}
  assert.equal(confirmed(data,'ps_test',200,to),null)
  assert.equal(confirmed({...data,status:'Succeeded'},'ps_test',200,to),'succeeded')
  assert.throws(()=>confirmed(data,'ps_test',201,to))
  assert.throws(()=>confirmed(data,'ps_other',200,to))
})

test('uncertain payouts reconcile with GET only', async t => {
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push([init.method,init.headers['Idempotency-Key']])
    return new Response(null,{status:503})
  })
  await assert.rejects(transfer('live','ps_test',100,{},true))
  await assert.rejects(transfer('hp_test_sk_fixture','ps_test',100,{},true))
  await assert.rejects(transfer('hp_test_sk_fixture','ps_test',100,{},false))
  assert.deepEqual(calls,[['POST','ps_test'],['GET','ps_test']])
})
