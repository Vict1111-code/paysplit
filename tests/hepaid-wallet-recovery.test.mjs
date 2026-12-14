import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyWalletProduct,listWalletMovements,recoverWalletCredit,listWalletCredits,listWalletTransferReferences,parseWalletMovement,checkMovementChain,matchDirectWalletCredit,matchWalletReversal} from '../server/hepaid-wallet.ts'
const uid='80000000-0000-4000-8000-000000000001',wid='80000000-0000-4000-8000-000000000002'
const target={id:wid,customerId:uid,reference:'salary_wallet_'+uid},key='hp_test_sk_fixture'
const request={reference:'salary_credit_fixture',amount:10000,narration:'PaySplit sandbox salary funding'}
const at='2026-12-14T10:00:00Z',later='2026-12-14T11:00:00Z'
const uuid=n=>'80000000-0000-4000-8000-'+String(n).padStart(12,'0')
const wallet={id:wid,reference:target.reference,customer:{externalId:uid},mode:'Test',status:'Active',currency:'NGN',link:null,balance:{available:10000,inTransit:0}}
const receipt={id:uuid(3),reference:request.reference,wallet:target.reference,sourceWallet:null,batchReference:null,amount:10000,currency:'NGN',narration:request.narration,createdAt:at}
const movement={id:uuid(4),type:'Credit',amount:10000,fee:0,balanceAfter:10000,reference:request.reference,createdAt:at,sender:{accountNumber:'0000000001'}}
const ok=data=>Response.json({success:true,data,error:null})
const page=(items,n=items.length)=>({items,page:1,pageSize:100,totalCount:n})
test('product lookup requires expected sandbox secret identity',async t=>{
 const product={productId:uuid(5),organizationId:uuid(6),mode:'Test',keyKind:'Secret'}
 const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{assert.equal(init.method,'GET');assert.equal(new URL(url).pathname,'/v1/product');return ok(product)})
 await verifyWalletProduct(key,product)
 await assert.rejects(verifyWalletProduct(key,{...product,productId:uuid(7)}))
 await assert.rejects(verifyWalletProduct('hp_live_sk_fixture',product))
 assert.equal(mock.mock.callCount(),2)
})
test('recover immutable direct credit with GET and match separate movement ID',async t=>{
 t.mock.method(globalThis,'fetch',async(url,init)=>{assert.equal(init.method,'GET');assert.equal(init.body,undefined);return ok(new URL(url).pathname.includes('/wallet-credits/')?receipt:wallet)})
 const recovered=await recoverWalletCredit(key,target,request)
 const result=matchDirectWalletCredit([parseWalletMovement(movement)],recovered)
 assert.equal(result.payment,receipt.id);assert.equal(result.movement,movement.id);assert.equal(result.net_kobo,10000)
 await assert.rejects(recoverWalletCredit(key,target,{...request,amount:9999}))
 assert.throws(()=>matchDirectWalletCredit([],recovered))
})
test('statement reads exact documented path twice and drops sender data',async t=>{
 let reads=0
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(init.method,'GET')
  const u=new URL(url)
  if(u.pathname.endsWith('/transactions')){reads++;assert.equal(u.pathname,'/v1/wallets/'+target.reference+'/transactions');assert.equal(u.searchParams.get('pageSize'),'100');return ok(page([movement]))}
  return ok(wallet)
 })
 const rows=await listWalletMovements(key,target)
 assert.equal(reads,2);assert.equal(rows.length,1);assert.equal('sender' in rows[0],false)
})
test('incomplete or changing statements and inconsistent signed balance chain fail closed',async t=>{
 let n=0
 t.mock.method(globalThis,'fetch',async(url)=>new URL(url).pathname.endsWith('/transactions')?ok(page([movement],++n===1?1:2)):ok(wallet))
 await assert.rejects(listWalletMovements(key,target))
 assert.throws(()=>parseWalletMovement({...movement,type:'Unknown'}))
 assert.throws(()=>parseWalletMovement({...movement,fee:1}))
 assert.throws(()=>checkMovementChain([parseWalletMovement({...movement,id:uuid(8),createdAt:later,balanceAfter:19000}),parseWalletMovement(movement)]))
})
test('wallet history scopes credits and transfers; other wallet data is omitted',async t=>{
 let foreign=false
 t.mock.method(globalThis,'fetch',async(url)=>{
  const u=new URL(url)
  if(u.pathname==='/v1/wallet-credits'){assert.equal(u.searchParams.get('wallet'),target.reference);return ok(page([{...receipt,wallet:foreign?'other':target.reference}]))}
  if(u.pathname==='/v1/transfers')return ok(page([{id:uuid(8),reference:'payout',sourceWallet:target.reference,mode:'Test',currency:'NGN',status:'Succeeded',amount:5000,fee:100,createdAt:at,recipient:{accountName:'Hidden'}},{id:uuid(9),reference:'other_payout',sourceWallet:'other',mode:'Test',currency:'NGN',status:'Failed',amount:100,fee:0,createdAt:at}]))
  return ok(wallet)
 })
 assert.equal((await listWalletCredits(key,target)).length,1)
 foreign=true;await assert.rejects(listWalletCredits(key,target))
 const r=await listWalletTransferReferences(key,target)
 assert.equal(r.length,1);assert.equal('recipient' in r[0],false)
})
test('statement reversal retains fee; returned withdrawal cannot masquerade as reversal',()=>{
 const req={reference:'payout_fixture',amount:5000,reservedFee:100,narration:'Fixture',recipient:{bankCode:'035',accountNumber:'0000000001',accountName:'Fixture'}}
 const withdrawal=parseWalletMovement({id:uuid(10),type:'Withdrawal',reference:req.reference,amount:-5100,fee:100,balanceAfter:4900,createdAt:at})
 const reversal=parseWalletMovement({id:uuid(11),type:'WithdrawalReversed',reference:req.reference,amount:5000,fee:0,balanceAfter:9900,createdAt:later})
 assert.equal(matchWalletReversal([reversal,withdrawal],req,100).retainedFee,100)
 assert.throws(()=>matchWalletReversal([{...reversal,type:'WithdrawalReturned',amount:5100},withdrawal],req,100))
})

test('multi-page statement must preserve order, coverage and stable wallet balance',async t=>{
 const entries=Array.from({length:101},(_,i)=>({id:uuid(100+i),type:'Credit',reference:'fixture_'+i,amount:100,fee:0,balanceAfter:(101-i)*100,createdAt:new Date(Date.parse(at)-i*60000).toISOString()}))
 let walletReads=0, changed=false;const calls=[]
 t.mock.method(globalThis,'fetch',async(url)=>{
  const u=new URL(url)
  if(u.pathname.endsWith('/transactions')){
   const p=Number(u.searchParams.get('page'));calls.push(p)
   return ok({items:entries.slice((p-1)*100,p*100),page:p,pageSize:100,totalCount:101})
  }
  walletReads++
  return ok({...wallet,balance:{available:10100+(changed&&walletReads%2===0?100:0),inTransit:0}})
 })
 assert.equal((await listWalletMovements(key,target)).length,101)
 assert.deepEqual(calls,[1,2,1,2]);changed=true
 await assert.rejects(listWalletMovements(key,target))
})
