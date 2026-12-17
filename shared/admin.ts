import {money} from './plan.js'
export type Customer = {
  id:string, name:string, email:string, state:string, created_at:string,
  eligible:boolean, suffix:string|null, bank:string|null, method:string|null,
  phone_suffix:string|null, payday:number|null, expected_kobo?:number|null
}
export type Line = {
  id:string, label:string, priority:number, kind:string, state:string, requested:number, available:number
}
export type Credit = {
  id:string, paid_at:string, amount:number, user_id:string, execution:string, lines:Line[]
}
export function eligibleReason(c:Customer) {
  if (c.eligible) return ''
  if (c.state==='verified') return 'Salary account pending'
  if (c.state==='active') return 'Account unavailable'
  return 'Verification required'
}
export function summarize(credit:Credit) {
  let allocated=0, reserved=0, success=0
  for (const line of credit.lines) {
    if (line.state==='succeeded') { success++; allocated+=line.requested }
    if (line.state==='queued' || line.state==='pending') reserved+=line.requested
  }
  const status=!credit.lines.length ? credit.execution : reserved ? 'pending' :
    success===credit.lines.length ? 'successful' : success ? 'partial' : 'failed'
  return { allocated,reserved,remaining:credit.amount-allocated-reserved,status }
}
export function lagosDay(date:string) {
  return new Date(Date.parse(date)+3600000).toISOString().slice(0,10)
}

// Salary is a customer-entered expectation, never a ledger balance.
export function expectedSalary(c:Pick<Customer,'expected_kobo'>){const n=c.expected_kobo;return typeof n==='number'&&Number.isSafeInteger(n)&&n>0?money(n):'Not set'}
