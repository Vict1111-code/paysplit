import test from 'node:test'
import assert from 'node:assert/strict'
import {parseHistory,filterHistory,historyPage,bankRecoveryInput} from '../shared/transaction-directory.ts'
const id='af000000-0000-4000-8000-000000000009'
const a={reference:'deposit:'+id,kind:'salary',direction:'credit',amountKobo:'100000',postedAt:'2026-12-14T23:30:00Z'}
const b={reference:'saving:'+id+':'+id,kind:'saving',direction:'debit',amountKobo:'25000',postedAt:'2026-12-15T01:00:00Z'}
test('strict posted history excludes duplicate, wrong direction and unsafe amounts',()=>{assert.equal(parseHistory({rows:[a,b],truncated:false}).rows.length,2);for(const rows of [[a,a],[{...a,direction:'debit'}],[{...a,amountKobo:'0'}],[{...a,reference:'fake:'+id}]])assert.throws(()=>parseHistory({rows,truncated:false}))})
test('WAT date boundaries and categories apply to loaded entries',()=>{const f={group:'all',kind:'',query:'',start:'2026-12-15',end:'2026-12-15'};assert.equal(filterHistory([a,b],f,'2026-12-15').length,2);assert.equal(filterHistory([a,b],{...f,group:'wallet'},'2026-12-15').length,1);assert.throws(()=>filterHistory([a,b],{...f,start:'2026-12-16'},'2026-12-15'));assert.equal(historyPage(Array(11).fill(a),99).rows.length,1)})
test('bank recovery is limited to a syntactically valid original reference',()=>{assert.deepEqual(bankRecoveryInput(' fixture-1 '),{action:'wallet-recover',kind:'bank',reference:'fixture-1'});assert.throws(()=>bankRecoveryInput('https://example.invalid/'));assert.throws(()=>bankRecoveryInput(''))})
