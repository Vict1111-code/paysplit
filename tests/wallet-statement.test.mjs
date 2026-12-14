import test from 'node:test'
import assert from 'node:assert/strict'
import {buildWalletStatement,walletStatementCsv,walletStatementRange,STATEMENT_LIMIT} from '../shared/wallet-statement.ts'
const id=n=>'cc100000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=id(1)
const row=(ref,posted_at,debit,credit,amount_kobo)=>({user_id:owner,reference:ref,posted_at,debit,credit,amount_kobo})
const rows=[
 row('deposit:'+id(2),'2026-11-30T22:59:59Z','clearing','salary',10000),
 row('deposit-fee:'+id(2),'2026-11-30T23:00:00Z','salary','fee',200),
 row('saving:'+id(2)+':'+id(3),'2026-12-01T10:00:00Z','salary','wallet',4000),
 row('payout:'+id(4),'2026-12-01T11:00:00Z','salary','clearing',3000),
 row('payout-fee:'+id(4),'2026-12-01T11:00:01Z','salary','fee',100),
 row('payout-return:'+id(4),'2026-12-02T10:00:00Z','clearing','salary',3000)]
test('Lagos period and opening balance include all previous posted entries',()=>{
 const s=buildWalletStatement(owner,'2026-12-01','2026-12-02',rows,rows.length)
 assert.equal(s.openingKobo,'10000');assert.equal(s.incomingKobo,'3000')
 assert.equal(s.outgoingKobo,'7300');assert.equal(s.closingKobo,'5700')
 assert.equal(s.rows[0].day,'2026-12-01');assert.equal(s.rows.length,5)
 assert.match(walletStatementCsv(s),/Transfer fee/)
 assert.match(walletStatementCsv(s),/"73.00","30.00","57.00"/)
})
test('refuses partial, oversized, cross-owner and unordered history',()=>{
 assert.throws(()=>buildWalletStatement(owner,'2026-12-01','2026-12-02',rows,rows.length+1))
 assert.throws(()=>buildWalletStatement(owner,'2026-12-01','2026-12-02',Array(STATEMENT_LIMIT+1).fill(rows[0]),STATEMENT_LIMIT+1))
 assert.throws(()=>buildWalletStatement(id(8),'2026-12-01','2026-12-02',rows,rows.length))
 assert.throws(()=>buildWalletStatement(owner,'2026-12-01','2026-12-02',[...rows].reverse(),rows.length))
 assert.throws(()=>buildWalletStatement(owner,'2026-12-01','2026-12-01',rows,rows.length))
})
test('empty report and bounded date validation',()=>{
 const r=buildWalletStatement(owner,'2026-12-01','2026-12-02',[],0)
 assert.equal(r.closingKobo,'0');assert.deepEqual(r.rows,[])
 assert.equal(walletStatementRange('2026-12-01','2026-12-02','2026-12-03').cutoff,'2026-12-02T23:00:00.000Z')
 for(const [a,b] of [['2026-02-29','2026-03-01'],['2024-01-01','2026-12-01'],['2026-12-01','2027-01-01']])
 assert.throws(()=>walletStatementRange(a,b,'2026-12-03'))
})
