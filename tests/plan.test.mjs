import test from 'node:test'
import assert from 'node:assert/strict'
import { hundredths, money, plan } from '../shared/plan.ts'

test('parse naira and percentages without floating point rounding', () => {
  assert.equal(hundredths('19.99'),1999)
  assert.equal(hundredths('0.1'),10)
  assert.equal(money(100003n),'₦1,000.03')
  for (const invalid of ['0','0.00','0.001','-1','NaN','1e3','1,000','10000000000'])
    assert.throws(() => hundredths(invalid))
})

test('planned split separates draft and paused rules and honors timestamp order', () => {
  const base = { amount:3000, kind:'percentage', priority:1,status:'active',created_at:'2026-12-13T09:00:00.000002Z' }
  const result = plan(10000,[
    {...base,destination_id:'a'},
    {...base,destination_id:'z',kind:'fixed',amount:5000,created_at:'2026-12-13T09:00:00.000001Z'},
    {...base,destination_id:'b',status:'draft'},
    {...base,destination_id:'c',status:'paused'}
  ])
  assert.deepEqual(result.allocations.map(a => a.id),['z','a'])
  assert.equal(result.remaining,2000n)
})
