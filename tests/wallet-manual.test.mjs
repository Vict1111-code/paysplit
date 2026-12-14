import test from 'node:test'
import assert from 'node:assert/strict'
import {manualReview} from '../shared/wallet-manual.ts'
const owner='af000000-0000-4000-8000-000000000001',payment='af000000-0000-4000-8000-000000000009'
const s={owner,state:'ready',blocked:false,manual_payment:payment,revision:'a'.repeat(64),manual_plan:{payment,gross:100000,net:100000,remaining:75000,lines:[{kind:'wallet',label:'Savings',priority:1,requested:25000,feeReserved:0,state:'wallet',reason:null,account_number:'private'}]}}
test('manual review projects only safe fields and reconciles exact kobo',()=>{const r=manualReview(owner,s);assert.equal(r.state,'ready');assert.equal(r.canExecute,true);assert.equal(r.lines[0].account_number,undefined);assert.equal(r.remaining,75000)})
test('wrong owner, unsafe remainder, beneficiary or invalid revision hold',()=>{for(const x of [{...s,owner:'other'},{...s,revision:'bad'},{...s,manual_plan:{...s.manual_plan,remaining:1}},{...s,manual_plan:{...s.manual_plan,lines:[{...s.manual_plan.lines[0],kind:'beneficiary'}]}}])assert.equal(manualReview(owner,x).state,'held')})
