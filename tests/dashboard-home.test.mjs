import test from 'node:test'
import assert from 'node:assert/strict'
import {legacyMonths,cycles,kobo} from '../shared/dashboard-home.ts'
test('Lagos month and exact settled allocations only',()=>{
 const periods=cycles(new Date('2026-11-30T23:30:00Z'))
 assert.equal(periods.at(-1),'2026-12-01')
 const m=legacyMonths(periods,[{id:'a',cycle:periods[5],amount:100000}],[{credit_id:'a',kind:'wallet',state:'succeeded',requested:25000},{credit_id:'a',kind:'beneficiary',state:'pending',requested:10000},{credit_id:'a',kind:'beneficiary',state:'reversed',requested:5000}]).at(-1)
 assert.equal(m.saved,25000n);assert.equal(m.sent,0n);assert.equal(m.net-m.saved-m.sent,75000n)
})
test('invalid or incomplete records fail closed',()=>{
 assert.throws(()=>kobo(-1));assert.throws(()=>kobo(0.1));assert.throws(()=>legacyMonths(['2026-12-01'],[],[{credit_id:'missing',kind:'wallet',state:'succeeded',requested:1}]))
})
