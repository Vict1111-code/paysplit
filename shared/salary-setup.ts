import {hundredths,reviewPlan,type Destination,type PlanRule} from './plan.ts'
export type SetupSnapshot={salary:number|null,payday:number|null,destinations:Destination[],rules:PlanRule[]}
export function setupIncome(amount:string,day:string){
 const salary=hundredths(amount)
 if(!/^([1-9]|[12][0-9]|3[01])$/.test(day))throw Error('Choose a payday from 1 to 31.')
 return {expected_kobo:salary,payday:Number(day)}
}
export function setupReview(s:SetupSnapshot){
 if(s.salary===null||!Number.isSafeInteger(s.salary)||s.salary<1||s.salary>999999999999||!Number.isInteger(s.payday)||s.payday!<1||s.payday!>31)throw Error('Save expected salary and payday first.')
 const byId=new Map(s.destinations.map(d=>[d.id,d]))
 if(byId.size!==s.destinations.length||new Set(s.rules.map(r=>r.destination_id)).size!==s.rules.length||s.rules.some(r=>!byId.has(r.destination_id)))throw Error('Plan changed. Reload setup.')
 const active=s.rules.filter(r=>r.status==='active')
 const result=reviewPlan(s.salary,s.rules)
 const lines=result.allocations.map(a=>({...a,destination:byId.get(a.id)!.name,kind:byId.get(a.id)!.kind,priority:active.find(r=>r.destination_id===a.id)!.priority}))
 return {valid:result.valid,lines,remaining:result.remaining,activeCount:active.length,hasBeneficiaries:lines.some(r=>r.kind==='beneficiary'),draftCount:s.rules.filter(r=>r.status==='draft').length}
}
export function setupRevision(s:SetupSnapshot){
 // Recheck persisted planning inputs, not a financial authorization token.
 return JSON.stringify([s.salary,s.payday,[...s.destinations].sort((a,b)=>a.id.localeCompare(b.id)).map(d=>[d.id,d.kind,d.name,d.category,d.target_kobo,d.bank,d.account_number,d.account_name,d.note]),[...s.rules].sort((a,b)=>a.destination_id.localeCompare(b.destination_id)).map(r=>[r.destination_id,r.name,r.priority,r.kind,r.amount,r.status,r.created_at])])
}
