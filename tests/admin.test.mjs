import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eligibleReason, lagosDay, summarize } from '../shared/admin.ts'

test('a verified customer needs a provisioned salary account',()=>{
  assert.ok(eligibleReason({eligible:false,state:'verified'}))
  assert.ok(eligibleReason({eligible:false,state:'active'}))
  assert.equal(eligibleReason({eligible:true,state:'active'}),'')
})

test('a pending payout stays reserved and a reversed payout restores availability',()=>{
  const credit={amount:10000,lines:[
    {state:'succeeded',requested:3000},{state:'pending',requested:4000},{state:'skipped',requested:9000}
  ]}
  assert.deepEqual(summarize(credit),{allocated:3000,reserved:4000,remaining:3000,status:'pending'})
  credit.lines[1].state='reversed'
  assert.deepEqual(summarize(credit),{allocated:3000,reserved:0,remaining:7000,status:'partial'})
  credit.lines[0].state='failed'
  assert.equal(summarize(credit).status,'failed')
})

test('an additional credit without a split is not labeled successful',()=>{
  assert.equal(summarize({amount:100,lines:[],execution:'additional'}).status,'additional')
  assert.equal(lagosDay('2026-12-31T23:10:00Z'),'2027-01-01')
})
