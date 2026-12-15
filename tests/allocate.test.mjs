import test from 'node:test'
import assert from 'node:assert/strict'
import { allocate } from '../shared/allocate.ts'

const fixed = (priority, kobo) => ({ id: String(priority), createdAtMs: priority, priority, active: true, kind: 'fixed', kobo })
const percent = (priority, basisPoints) => ({ id: String(priority), createdAtMs: priority, priority, active: true, kind: 'percentage', basisPoints })

test('assessment salary leaves ₦190,000', () => {
  const result = allocate(60000000n, [percent(1, 1000), fixed(2, 10000000n), fixed(3, 5000000n), fixed(4, 20000000n)])
  assert.equal(result.remaining, 19000000n)
})

test('priority, original salary percentage, skipped shortfall and inactive rules', () => {
  const result = allocate(100n, [percent(3, 3000), fixed(2, 60n), fixed(1, 50n), {...fixed(4, 20n), active:false}])
  assert.deepEqual(result.allocations.map(a => a.amount), [50n, 0n, 30n])
  assert.equal(result.allocations[1].available, 50n)
  assert.equal(result.allocations[1].status, 'insufficient')
  assert.equal(result.remaining, 20n)
})

test('reject ambiguous or invalid instructions', () => {
  for (const rules of [[fixed(1, 0n)], [percent(1, 10001)], [percent(1, 1.5)], [fixed(11, 5n)], [fixed(0, 1n)], [fixed(1, 1n), fixed(1, 2n)]])
    assert.throws(() => allocate(100n, rules))
  assert.throws(() => allocate(0n, []))
})

test('conserve every kobo across tiny, irregular and large deposits', () => {
  for (const salary of [1n, 3n, 101n, 900719925474099312n]) {
    for (let rate = 1; rate < 10000; rate += 37) {
      const { allocations, remaining } = allocate(salary, [percent(1, rate), percent(2, 10000-rate)])
      assert.ok(remaining === 0n || remaining === 1n)
      assert.equal(allocations.reduce((sum, item) => sum + item.amount, remaining), salary)
    }
  }
})

test('earlier creation wins ties regardless of input order', () => {
  const older = { ...fixed(10, 70n), id: 'z', createdAtMs: 1 }
  const newer = { ...fixed(10, 50n), id: 'a', createdAtMs: 2 }
  const result = allocate(100n, [newer, older])
  assert.deepEqual(result.allocations.map(a => a.id), ['z', 'a'])
  assert.equal(result.remaining, 30n)
})
