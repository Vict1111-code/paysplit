import test from 'node:test'
import assert from 'node:assert/strict'
import { phoneNG, passwordIssue } from '../shared/account.ts'

test('normalizes national and international Nigerian mobile numbers', () => {
  assert.equal(phoneNG('0800 000 0000'), '+2348000000000')
  assert.equal(phoneNG('+234 (800) 000-0000'), '+2348000000000')
  for (const input of ['080', '+12345678901', '080000000000', '', 'abc08000000000'])
    assert.equal(phoneNG(input), null)
})

test('requires matching passwords within the displayed limits', () => {
  const valid = 'a'.repeat(12)
  assert.equal(passwordIssue(valid, valid), '')
  assert.ok(passwordIssue(valid, valid + '1'))
  for (const password of ['short', ' '.repeat(12), 'a'.repeat(73)])
    assert.ok(passwordIssue(password, password))
})
