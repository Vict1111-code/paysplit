import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { signed,credit,confirmed,transfer,listCredits,resolvePayinRecipient } from '../server/hepaid.ts'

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

const sample = {
  id:'credit',mode:'Test',currency:'NGN',status:'Succeeded',source:'VirtualAccount',
  virtualAccountId:'account',amount:1500,amountPaid:1500,amountRefunded:0,paidAt:'2026-12-02T00:00:00Z'
}

test('credit polling checks all pages, drops repeats and orders confirmed deposits by payment time',async t=>{
  const pages=[[sample,{...sample,id:'waiting',status:'Pending'}],
    [{...sample,id:'returned',amountRefunded:1500},sample],
    [{...sample,id:'early',paidAt:'2026-12-01T00:00:00Z'}]]
  const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
    const request=new URL(url)
    assert.equal(request.pathname,'/v1/virtual-accounts/salary_owner/transactions')
    assert.equal(options.headers.Authorization,'Bearer hp_test_sk_example')
    const page=Number(request.searchParams.get('page'))
    return Response.json({success:true,data:{page,pageSize:2,totalCount:5,items:pages[page-1]}})
  })
  const rows=await listCredits('hp_test_sk_example','owner','account')
  assert.equal(mock.mock.callCount(),3)
  assert.deepEqual(rows.map(x=>x.payment),['early','credit'])
  assert.equal(rows[1].event,rows[1].payment)
  assert.equal(rows[1].amount_kobo,1500)
})

test('polling rejects other accounts, live data, partial payments and invalid credentials',async t=>{
  let item=sample
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({
    success:true,data:{items:[item],page:1,pageSize:100,totalCount:1}
  }))
  await assert.rejects(listCredits('invalid','owner','account'))
  assert.equal(mock.mock.callCount(),0)
  for (const change of [{mode:'Live'},{virtualAccountId:'other'},{amountPaid:500},{currency:'USD'}]){
    item={...sample,...change}
    await assert.rejects(listCredits('hp_test_sk_example','owner','account'))
  }
})

test('a failed page cannot be reported as a successful empty poll',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:403}))
  await assert.rejects(listCredits('hp_test_sk_example','owner','account'))
})

test('pay-in preflight rejects mismatches and logs only safe diagnostics', async t=>{
  const key='hp_test_sk_fixture', ref='admin_fixture'
  const recipient={bank_code:'035',account_number:'0000000001',account_name:'Private fixture name'}
  const info=t.mock.method(console,'info',()=>{})
  let response=()=>new Response(null,{status:404})
  const fetchMock=t.mock.method(globalThis,'fetch',async()=>response())
  assert.equal(await resolvePayinRecipient(key,ref,recipient),null)
  response=()=>Response.json({success:true,data:{bankCode:'035',accountNumber:'0000000002',accountName:recipient.account_name}})
  assert.equal(await resolvePayinRecipient(key,ref,recipient),null)
  response=()=>Response.json({success:true,data:{bankCode:'035',accountNumber:recipient.account_number,accountName:recipient.account_name}})
  assert.equal(await resolvePayinRecipient(key,ref,recipient),recipient.account_name)
  await assert.rejects(resolvePayinRecipient('live',ref,recipient))
  assert.equal(fetchMock.mock.callCount(),3)
  const logs=info.mock.calls.map(c=>JSON.parse(c.arguments[0]))
  assert.deepEqual(logs.map(l=>l.outcome),['http_error','unmatched_recipient','matched'])
  assert.ok(!JSON.stringify(logs).includes(recipient.account_number))
  assert.ok(!JSON.stringify(logs).includes(recipient.account_name))
  assert.ok(!JSON.stringify(logs).includes(key))
})
test('transfer reference 404 is unconfirmed and never triggers POST',async t=>{
  const info=t.mock.method(console,'info',()=>{})
  const fetchMock=t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(init.method,'GET')
    return new Response(null,{status:404})
  })
  await assert.rejects(transfer('hp_test_sk_fixture','admin_fixture',100,{},false))
  assert.equal(fetchMock.mock.callCount(),1)
  const log=JSON.parse(info.mock.calls[0].arguments[0])
  assert.equal(log.outcome,'reference_not_found')
  assert.equal(log.httpStatus,404)
})
