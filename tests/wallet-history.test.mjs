import test from 'node:test'
import assert from 'node:assert/strict'
import {projectWalletHistory,HISTORY_LIMIT} from '../shared/wallet-history.ts'
const id=n=>'b1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=id(1),posted_at='2026-12-14T10:00:00Z'
const row=(reference,debit,credit,amount_kobo=100)=>({user_id:owner,reference,posted_at,debit,credit,amount_kobo})
test('posted wallet entries distinguish gross salary, fees, savings, payout and reversal',()=>{
 const rows=[row('deposit:'+id(2),'clearing','salary',10000),row('deposit-fee:'+id(2),'salary','fee',200),
  row('saving:'+id(2)+':'+id(3),'salary','wallet',4000),row('payout:'+id(4),'salary','clearing',3000),
  row('payout-fee:'+id(4),'salary','fee',100),row('payout-return:'+id(4),'clearing','salary',3000),
  row('payout-fee-return:'+id(4),'fee','salary',100)]
 const result=projectWalletHistory(rows,owner)
 assert.deepEqual(result.rows.map(r=>r.kind),['salary','deposit_fee','saving','payout','payout_fee','reversal','fee_return'])
 assert.deepEqual(result.rows.map(r=>r.direction),['credit','debit','debit','debit','debit','credit','credit'])
 assert.equal(result.rows[0].amountKobo,'10000')
 assert.equal('user_id' in result.rows[0],false)
 assert.equal(result.truncated,false)
})
test('history rejects wrong owner, invalid amounts, duplicates and unsupported posting',()=>{
 const valid=row('deposit:'+id(2),'clearing','salary')
 for(const patch of [{user_id:id(9)},{amount_kobo:0},{amount_kobo:1.1},{amount_kobo:1e15},{debit:'fee'},{posted_at:'bad'},{reference:'unknown:'+id(2)},{reference:'__proto__:'+id(2)}])
  assert.throws(()=>projectWalletHistory([{...valid,...patch}],owner))
 assert.throws(()=>projectWalletHistory([valid,valid],owner))
})
test('recent history reports truncation instead of presenting a complete statement',()=>{
 const data=Array.from({length:HISTORY_LIMIT+1},(_,i)=>row('deposit:'+id(i+2),'clearing','salary'))
 const r=projectWalletHistory(data,owner)
 assert.equal(r.rows.length,HISTORY_LIMIT)
 assert.equal(r.truncated,true)
 assert.deepEqual(projectWalletHistory([],owner),{rows:[],truncated:false})
})
