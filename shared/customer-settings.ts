import {phoneNG} from './account.js'
import {hundredths} from './plan.js'
export type Notice={id:string,message:string,created_at:string,email_state:'queued'|'sending'|'sent'|'failed'|'suppressed'}
export function settingsInput(phone:string,salary:string,day:string,summaries:boolean,existing:boolean){
 const normalized=phoneNG(phone)
 if(!normalized)throw Error('Enter a valid Nigerian mobile number.')
 const basic={phone:normalized,split_emails:summaries}
 if(!existing)return basic
 const expected_kobo=salary.trim()?hundredths(salary.trim()):null
 if(expected_kobo!==null&&expected_kobo>999999999999)throw Error('Expected salary is too large.')
 if(day!==''&&!/^([1-9]|[12][0-9]|3[01])$/.test(day))throw Error('Choose a payday from 1 to 31.')
 return {...basic,expected_kobo,payday:day===''?null:Number(day)}
}
export const emailLabels={queued:'Queued',sending:'Delivery unconfirmed',sent:'Accepted by email service',failed:'Delivery failed',suppressed:'Email preference disabled'}
export function noticeCategory(id:string){
 const prefix=id.split(':')[0]
 return prefix==='deposit'?'Salary':prefix==='plan'||prefix==='done'?'Split':['payout','fail','failed','succeeded','reversed'].includes(prefix)?'Transfer':'Account'
}
export function parseNotices(value:unknown):Notice[]{
 if(!Array.isArray(value)||value.length>50)throw Error('Invalid inbox')
 const seen=new Set()
 return value.map(r=>{
  if(!r||typeof r.id!=='string'||seen.has(r.id)||typeof r.message!=='string'||typeof r.created_at!=='string'||!Number.isFinite(Date.parse(r.created_at))||!Object.hasOwn(emailLabels,r.email_state))throw Error('Invalid notice')
  seen.add(r.id)
  return {id:r.id,message:r.message,created_at:r.created_at,email_state:r.email_state}
 })
}
