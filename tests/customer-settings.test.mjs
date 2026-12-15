import test from 'node:test'
import assert from 'node:assert/strict'
import {settingsInput,parseNotices,noticeCategory,emailLabels} from '../shared/customer-settings.ts'
test('settings normalize phone, preserve integer amounts and allow unset planning values',()=>{
 assert.deepEqual(settingsInput('08000000000','850000.25','31',false,true),{phone:'+2348000000000',split_emails:false,expected_kobo:85000025,payday:31})
 assert.deepEqual(settingsInput('08000000000','','',true,true),{phone:'+2348000000000',split_emails:true,expected_kobo:null,payday:null})
 assert.deepEqual(settingsInput('08000000000','1','1',true,false),{phone:'+2348000000000',split_emails:true})
 for(const [phone,salary,day] of [['bad','1','1'],['08000000000','0','1'],['08000000000','1','32']])assert.throws(()=>settingsInput(phone,salary,day,true,true))
})
test('notice projection omits owner and rejects duplicate or invalid states',()=>{
 const r={id:'deposit:fixture',message:'Salary received',created_at:'2026-12-14T23:00:00Z',email_state:'sending',user_id:'private'}
 assert.equal(parseNotices([r])[0].user_id,undefined)
 assert.throws(()=>parseNotices([r,r]))
 assert.throws(()=>parseNotices([{...r,email_state:'delivered'}]))
 assert.equal(noticeCategory(r.id),'Salary')
 assert.equal(emailLabels.sending,'Delivery unconfirmed')
})

test('wallet and legacy terminal outcomes share the transfer category',()=>{for(const state of ['succeeded','failed','reversed'])assert.equal(noticeCategory(state+':wallet:fixture'),'Transfer');assert.equal(noticeCategory('done:wallet:fixture'),'Split')})
