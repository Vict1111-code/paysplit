import test from 'node:test'
import assert from 'node:assert/strict'
import {manualReview} from '../shared/wallet-manual.ts'
const owner='af000000-0000-4000-8000-000000000001',payment='af000000-0000-4000-8000-000000000009'
const s={owner,state:'ready',blocked:false,manual_payment:payment,revision:'a'.repeat(64),manual_plan:{payment,gross:100000,net:100000,remaining:75000,lines:[{kind:'wallet',label:'Savings',priority:1,requested:25000,feeReserved:0,state:'wallet',reason:null,account_number:'private'}]}}
test('manual review projects only safe fields and reconciles exact kobo',()=>{const r=manualReview(owner,s);assert.equal(r.state,'ready');assert.equal(r.canExecute,true);assert.equal(r.lines[0].account_number,undefined);assert.equal(r.remaining,75000)})
test('wrong owner, unsafe remainder, beneficiary or invalid revision hold',()=>{for(const x of [{...s,owner:'other'},{...s,revision:'bad'},{...s,manual_plan:{...s.manual_plan,remaining:1}},{...s,manual_plan:{...s.manual_plan,lines:[{...s.manual_plan.lines[0],kind:'beneficiary'}]}}])assert.equal(manualReview(owner,x).state,'held')})

test('manual review preserves available funds before each rule and skips without consuming funds',()=>{
 const plan={...s.manual_plan,remaining:20000,lines:[{...s.manual_plan.lines[0],requested:50000,available:100000},{...s.manual_plan.lines[0],priority:2,requested:60000,available:50000,state:'skipped',reason:'insufficient'},{...s.manual_plan.lines[0],priority:3,requested:30000,available:50000}]}
 const v=manualReview(owner,{...s,manual_plan:plan});assert.equal(v.state,'ready');assert.deepEqual(v.lines.map(l=>l.available),[100000,50000,50000]);assert.equal(v.remaining,20000)
 const corrupt={...plan,lines:plan.lines.map((l,i)=>i===1?{...l,available:40000}:l)};assert.equal(manualReview(owner,{...s,manual_plan:corrupt}).state,'held')
})
