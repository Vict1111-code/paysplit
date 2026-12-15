import test from 'node:test'
import assert from 'node:assert/strict'
import { lagosDate, simulationDueDate, simulationDeposit, planSimulationSplit } from '../shared/simulation.ts'
const credit = {id:'credit-1',ownerId:'customer-1',amountKobo:25000000n,cycle:'2026-12',creditedAt:new Date('2026-12-15T08:00:00Z')}
const rules = [
 {id:'savings',destinationId:'s1',destinationKind:'wallet',kind:'percentage',basisPoints:2000,priority:1,createdAtMs:1,active:true},
 {id:'family',destinationId:'b1',destinationKind:'beneficiary',kind:'fixed',kobo:5000000n,priority:2,createdAtMs:2,active:true},
]
const input = {credit,payday:25,now:new Date('2026-12-24T23:00:00Z'),rules,alreadyExecuted:false}
test('Lagos calendar and shorter months',()=>{
 assert.equal(lagosDate(input.now),'2026-12-25')
 assert.equal(simulationDueDate('2028-02',31),'2028-02-29')
 assert.equal(simulationDueDate('2027-02',31),'2027-02-28')
 assert.throws(()=>simulationDueDate('2026-13',31))
})
test('deposit is explicitly simulated, not provider money',()=>{
 assert.deepEqual(simulationDeposit(credit),{reference:'sim:credit:credit-1',debit:'sim:clearing',credit:'sim:salary:customer-1',amountKobo:25000000n,mode:'simulation'})
 assert.throws(()=>simulationDeposit({...credit,amountKobo:-1n}))
 assert.throws(()=>simulationDeposit({...credit,cycle:'2026-11'}))
})
test('waits for payday and allocates exactly on Lagos date',()=>{
 assert.equal(planSimulationSplit({...input,now:new Date('2026-12-24T22:59:59Z')}).state,'not-due')
 const p=planSimulationSplit(input)
 assert.equal(p.state,'planned')
 assert.equal(p.remaining,15000000n)
 assert.equal(p.postings.length,2)
 assert.equal(p.postings[0].credit,'sim:wallet:customer-1:s1')
 assert.equal(p.postings[1].credit,'sim:beneficiary:customer-1:b1')
 assert.ok(p.postings.every(x=>x.mode==='simulation'&&x.debit==='sim:salary:customer-1'))
 assert.equal(p.postings.reduce((n,x)=>n+x.amountKobo,p.remaining),credit.amountKobo)
})
test('manual early run and replay status',()=>{
 const early={...input,now:credit.creditedAt,force:true}
 assert.equal(planSimulationSplit(early).state,'planned')
 assert.equal(planSimulationSplit({...early,alreadyExecuted:true}).state,'already-executed')
 assert.deepEqual(planSimulationSplit(early),planSimulationSplit(early))
})
test('no rules, insufficient funds and invalid destination',()=>{
 assert.equal(planSimulationSplit({...input,rules:[]}).state,'no-rules')
 const p=planSimulationSplit({...input,rules:[{...rules[1],kobo:credit.amountKobo+1n}]})
 assert.equal(p.remaining,credit.amountKobo)
 assert.equal(p.postings.length,0)
 assert.throws(()=>planSimulationSplit({...input,rules:[{...rules[0],destinationId:'real:wallet'}]}))
})
