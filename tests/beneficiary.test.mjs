import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBanks, resolvedAccount, beneficiaryFields } from '../shared/beneficiary.ts'
test('bank list validates shape, code uniqueness and omits extra provider fields', () => {
 const bank={code:'035',name:'Example'}
 assert.deepEqual(parseBanks([{...bank,secret:'not returned'}]),[bank])
 for(const v of [null,[],{},[{code:'',name:'Example'}],[bank,bank]]) assert.throws(()=>parseBanks(v))
})
test('resolved account must match exact selected bank and account', () => {
 const bank={code:'035',name:'Example'}
 const data={bankCode:'035',accountNumber:'0000000001',accountName:'Synthetic Test'}
 assert.equal(resolvedAccount(data,bank,data.accountNumber),'Synthetic Test')
 for(const bad of [{...data,bankCode:'044'},{...data,accountNumber:'0000000002'},{...data,accountName:''},null]) assert.throws(()=>resolvedAccount(bad,bank,data.accountNumber))
})
test('beneficiary metadata validated before provider lookup', () => {
 assert.deepEqual(beneficiaryFields({name:' Test ',category:'Family'}),{name:'Test',category:'Family',note:''})
 for(const bad of [{name:'',category:'Family'},{name:'Test',category:'unknown'},{name:'Test',category:'Family',note:12}]) assert.throws(()=>beneficiaryFields(bad))
})
