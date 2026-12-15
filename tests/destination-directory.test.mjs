import test from 'node:test'
import assert from 'node:assert/strict'
import {filterDestinations,savingsProgress,pageWindow} from '../shared/destination-directory.ts'
const d=(id,kind,category,name,bank=null,account_number=null)=>({id,kind,category,name,bank,account_number,account_name:null,note:'',target_kobo:null})
const rows=[d('a','wallet','Emergency','Rainy day'),d('b','beneficiary','Family','Mum','Fixture bank','0000000091'),d('c','beneficiary','Bills','Power','Fixture bank','0000000092')]
const rules=[{destination_id:'b',status:'paused'}]
test('directory searches category, bank and masked suffix, not full account number',()=>{
 const f={kind:'beneficiary',query:'0091',category:'all',ruleStatus:'all'}
 assert.deepEqual(filterDestinations(rows,rules,f).map(d=>d.id),['b'])
 assert.equal(filterDestinations(rows,rules,{...f,query:'0000000091'}).length,0)
 assert.deepEqual(filterDestinations(rows,rules,{...f,query:'fixture',ruleStatus:'unconfigured'}).map(d=>d.id),['c'])
 assert.deepEqual(filterDestinations(rows,rules,{...f,query:'',category:'Family',ruleStatus:'paused'}).map(d=>d.id),['b'])
})
test('progress preserves exact kobo and caps the bar, not the balance',()=>{
 assert.deepEqual(savingsProgress(199n,200),{basisPoints:9950,remaining:1n,met:false})
 assert.deepEqual(savingsProgress(500n,200),{basisPoints:10000,remaining:0n,met:true})
 assert.equal(savingsProgress(0n,null),null)
 assert.throws(()=>savingsProgress(-1n,100))
})
test('page windows clamp after removal or filtering',()=>{assert.deepEqual(pageWindow([1,2,3],5,2),{rows:[3],page:2,pages:2,total:3});assert.deepEqual(pageWindow([],2,2),{rows:[],page:1,pages:1,total:0})})
