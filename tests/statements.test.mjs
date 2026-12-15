import test from 'node:test'
import assert from 'node:assert/strict'
import { statement, csv, decimal, validRange } from '../shared/statement.ts'

const post = (reference,posted_at,amount_kobo,incoming=false)=>({
  reference,posted_at,amount_kobo,debit:incoming?'clearing':'salary',credit:incoming?'salary':'clearing'
})

test('Lagos dates include earlier balance, end-of-day entries and separate reversals',()=>{
  const data=statement('2026-12-01','2026-12-31',[
    post('deposit:0','2026-11-30T22:59:59Z',10000,true),
    post('payout:1','2026-11-30T23:00:00Z',3000),
    post('return:1','2026-12-31T22:59:59Z',3000,true),
    post('payout:2','2026-12-31T23:00:00Z',50)
  ],new Map([['1','Rent']]))
  assert.equal(data.rows.length,2)
  assert.equal(data.opening,10000n)
  assert.equal(data.rows[0].balance,7000n)
  assert.equal(data.closing,10000n)
  assert.equal(data.incoming,3000n)
  assert.equal(data.outgoing,3000n)
  assert.equal(data.rows[1].description,'Payout reversal · Rent')
})

test('CSV handles quotes and spreadsheet formulas',()=>{
  const data=statement('2026-12-01','2026-12-31',[
    post('=1+1','2026-12-12',123,true),
    post('payout:2','2026-12-13',23)
  ],new Map([['2','Rent, "A"']]))
  assert.ok(csv(data).includes("'=1+1"))
  assert.ok(csv(data).includes('Rent, ""A""'))
  assert.ok(csv(data).includes('"0.23","1.23","1.00"'))
})

test('invalid dates fail and large amounts preserve kobo',()=>{
  assert.equal(validRange('2026-02-29','2026-03-01'),false)
  assert.equal(validRange('2026-12-13','2026-12-12'),false)
  assert.equal(decimal(900719925474099301n),'9007199254740993.01')
})
