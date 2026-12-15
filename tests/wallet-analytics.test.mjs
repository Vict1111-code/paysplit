import test from 'node:test'
import assert from 'node:assert/strict'
import {parseAnalytics,ratio,cohortRemainder,analyticsCsv} from '../shared/wallet-analytics.ts'
const fixture=()=>({cycle:'2026-12-01',balances:{mode:'wallet',state:'available',salary_kobo:'75000',savings_kobo:'25000',reserved_kobo:'0',spendable_kobo:'75000'},income:{expected:'100000',payday:31},targets:{configured:2,met:1},months:Array.from({length:6},(_,i)=>({cycle:'2026-'+String(i+7).padStart(2,'0')+'-01',payments:i===5?1:0,gross:i===5?'100000':'0',net:i===5?'100000':'0',saved:i===5?'25000':'0',sent:'0',fees:'0',rules:i===5?1:0,settled:i===5?1:0,skipped:0}))})
test('exact cohort remainder and explicit empty denominator',()=>{const a=parseAnalytics(fixture());assert.equal(cohortRemainder(a.months[5]),75000n);assert.equal(ratio(25000n,100000n),25);assert.equal(ratio(0n,0n),null);assert.equal('mode' in a.balances,false)})
test('reject inconsistent financial state, missing months and invalid outcomes',()=>{for(const mutate of [v=>v.months.pop(),v=>v.months[5].saved='100001',v=>v.months[5].settled=2,v=>v.months[0].cycle='2026-06-01',v=>v.balances.spendable_kobo='1',v=>v.targets.met=3]){const v=fixture();mutate(v);assert.throws(()=>parseAnalytics(v))}})

test('analytics CSV includes all six cohorts and distinguishes no rules from zero percent',()=>{
 const a=parseAnalytics(fixture()),lines=analyticsCsv(a).trimEnd().split('\r\n')
 // Do not trim the actual row before checking the trailing empty value.
 const rows=analyticsCsv(a).split('\r\n')
 assert.equal(lines.length,7)
 assert.equal(rows[1],'2026-07,0,0.00,0.00,0.00,0.00,0.00,0.00,0,0,0,0,')
 assert.equal(rows[6],'2026-12,1,1000.00,1000.00,250.00,0.00,0.00,750.00,1,1,0,0,100.00')
 const b=fixture();b.months[5].settled=0;b.months[5].skipped=1
 assert.match(analyticsCsv(parseAnalytics(b)),/1,0,1,0,0\.00\r\n$/)
})
test('analytics CSV preserves exact large balances and separately reports fees',()=>{
 const v=fixture(),m=v.months[5]
 m.gross='900719925474099399';m.net=m.gross;m.saved='1';m.sent='2';m.fees='3'
 const row=analyticsCsv(parseAnalytics(v)).split('\r\n')[6].split(',')
 assert.deepEqual(row.slice(2,8),['9007199254740993.99','9007199254740993.99','0.01','0.02','0.03','9007199254740993.93'])
 assert.equal(row.length,13)
})
