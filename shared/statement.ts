import { lagosDay } from './admin.js'

export type Posting = {
  reference:string
  posted_at:string
  debit:'salary'|'clearing'|'wallet'
  credit:'salary'|'clearing'|'wallet'
  amount_kobo:number
}
export type Entry = Posting & { day:string, description:string, balance:bigint }
export type Statement = {
  start:string, end:string, opening:bigint, incoming:bigint, outgoing:bigint, closing:bigint, rows:Entry[]
}

export function decimal(amount: bigint) {
  const absolute = amount < 0n ? -amount : amount
  return (amount<0n ? '-' : '') + absolute/100n + '.' + String(absolute%100n).padStart(2,'0')
}

export function validRange(start:string, end:string) {
  for (const date of [start,end]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10)!==date) return false
  }
  return start<=end
}

export function statement(start:string,end:string,postings:Posting[],labels:Map<string,string>) {
  if (!validRange(start,end)) throw Error('Choose a valid date range.')
  const result:Statement={start,end,opening:0n,incoming:0n,outgoing:0n,closing:0n,rows:[]}
  for (const item of postings) {
    const day=lagosDay(item.posted_at)
    if (day>end) continue
    const amount=BigInt(item.amount_kobo)
    const incoming=item.credit==='salary'
    result.closing+=incoming?amount:-amount
    if (day<start) { result.opening=result.closing; continue }
    if (incoming) result.incoming+=amount
    else result.outgoing+=amount
    const [type,id]=item.reference.split(':')
    const title=type==='deposit'?'Salary credit':type==='return'?'Payout reversal':
      type==='wallet'?'Wallet allocation':type==='payout'?'Bank payout':'Movement'
    const description=labels.has(id)?title+' · '+labels.get(id):title
    result.rows.push({...item,day,description,balance:result.closing})
  }
  return result
}

function quote(input:string) {
  const value=/^[\s\u0000-\u001f]*[=+@-]/.test(input) ? "'"+input : input
  return '"'+value.replaceAll('"','""')+'"'
}
export function csv(s:Statement) {
  return '\ufeff'+[
    ['Date (WAT)','Journal reference','Sandbox movement','Debit (NGN)','Credit (NGN)','Balance (NGN)'],
    [s.start,'','Opening balance','','',decimal(s.opening)],
    ...s.rows.map(r=>[r.day,r.reference,r.description,
      r.debit==='salary'?decimal(BigInt(r.amount_kobo)):'',
      r.credit==='salary'?decimal(BigInt(r.amount_kobo)):'',decimal(r.balance)]),
    [s.end,'','Closing balance',decimal(s.outgoing),decimal(s.incoming),decimal(s.closing)]
  ].map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n'
}
