import test from 'node:test'
import assert from 'node:assert/strict'
import {savingsView,CONTRIBUTION_LIMIT} from '../shared/wallet-savings.ts'
const id=n=>'dc100000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=id(1)
const dest=(n,target)=>({id:id(n),user_id:owner,kind:'wallet',name:'Savings '+n,category:'Savings',note:'Fixture',target_kobo:target})
const d=[dest(2,10000),dest(3,5000),dest(4,null)]
const row=(n,w,amount=1000)=>({reference:'saving:'+id(n)+':'+id(w),wallet_id:id(w),user_id:owner,posted_at:'2026-12-14T10:00:00Z',debit:'salary',credit:'wallet',amount_kobo:amount})
test('individual balances, zero savings, targets and progress sum to authoritative total',()=>{
 const p=[row(5,2,4000),row(6,2,2000),row(7,3,6000)]
 const v=savingsView(owner,d,d.length,p,p.length,'12000')
 assert.equal(v.totalKobo,'12000');assert.deepEqual(v.destinations.map(x=>x.balanceKobo),['6000','6000','0'])
 assert.deepEqual(v.destinations.map(x=>x.progressBasisPoints),[6000,10000,null])
 assert.equal(v.destinations[0].contributionCount,2)
 assert.equal('user_id' in v.destinations[0],false)
})
test('rejects incomplete rows, cross-owner data, orphan contribution and total mismatch',()=>{
 const p=[row(5,2)]
 for(const args of [[owner,d,4,p,1,'1000'],[owner,d,3,p,2,'1000'],[owner,d,3,p,1,'999'],[owner,d,3,[row(5,9)],1,'1000'],
 [owner,d,3,[{...p[0],user_id:id(9)}],1,'1000'],[owner,d,3,[{...p[0],wallet_id:id(3)}],1,'1000']]){
  assert.throws(()=>savingsView(...args))
 }
 assert.throws(()=>savingsView(owner,[{...d[0],user_id:id(9)}],1,p,1,'1000'))
})
test('recent history is bounded without truncating the balance',()=>{
 const p=Array.from({length:30},(_,i)=>row(i+10,2))
 const v=savingsView(owner,d,3,p,p.length,'30000')
 assert.equal(v.destinations[0].balanceKobo,'30000')
 assert.equal(v.destinations[0].recent.length,25)
 assert.equal(v.destinations[0].contributionCount,30)
 assert.throws(()=>savingsView(owner,d,3,Array(CONTRIBUTION_LIMIT+1).fill(p[0]),CONTRIBUTION_LIMIT+1,'0'))
})
