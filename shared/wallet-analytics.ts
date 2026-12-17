export type MonthAnalytics={cycle:string,payments:number,gross:string,net:string,saved:string,sent:string,fees:string,rules:number,settled:number,skipped:number}
export type Analytics={cycle:string,balances:{salary_kobo:string,savings_kobo:string,reserved_kobo:string,spendable_kobo:string},income:{expected:string|null,payday:number|null},targets:{configured:number,met:number},months:MonthAnalytics[]}
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const amount=(v:unknown):v is string=>typeof v==='string'&&/^\d{1,30}$/.test(v)
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const cycle=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])-01$/.test(v)
const monthIndex=(v:string)=>Number(v.slice(0,4))*12+Number(v.slice(5,7))
export function parseAnalytics(v:unknown):Analytics{
 if(!obj(v)||!cycle(v.cycle)||!obj(v.balances)||!obj(v.income)||!obj(v.targets)||!Array.isArray(v.months)||v.months.length!==6)throw Error('Invalid analytics')
 const b=v.balances,i=v.income,t=v.targets
 if(b.mode!=='wallet'||b.state!=='available'||!amount(b.salary_kobo)||!amount(b.savings_kobo)||!amount(b.reserved_kobo)||!amount(b.spendable_kobo)||BigInt(b.salary_kobo)-BigInt(b.reserved_kobo)!==BigInt(b.spendable_kobo))throw Error('Invalid balances')
 if((i.expected!==null&&(!amount(i.expected)||BigInt(i.expected)<1n||BigInt(i.expected)>999999999999n))||(i.payday!==null&&(!count(i.payday)||i.payday<1||i.payday>31))||!count(t.configured)||!count(t.met)||t.met>t.configured)throw Error('Invalid planning summary')
 const months=v.months.map((m,j):MonthAnalytics=>{
  if(!obj(m)||!cycle(m.cycle)||monthIndex(m.cycle)!==monthIndex(v.cycle as string)-5+j||!count(m.payments)||!amount(m.gross)||!amount(m.net)||!amount(m.saved)||!amount(m.sent)||!amount(m.fees)||!count(m.rules)||!count(m.settled)||!count(m.skipped)||m.settled+m.skipped>m.rules||BigInt(m.net)>BigInt(m.gross)||BigInt(m.saved)+BigInt(m.sent)+BigInt(m.fees)>BigInt(m.net)||(!m.payments&&(BigInt(m.gross)!==0n||m.rules!==0)))throw Error('Invalid cohort')
  return {cycle:m.cycle,payments:m.payments,gross:m.gross,net:m.net,saved:m.saved,sent:m.sent,fees:m.fees,rules:m.rules,settled:m.settled,skipped:m.skipped}
 })
 return {cycle:v.cycle,balances:{salary_kobo:b.salary_kobo,savings_kobo:b.savings_kobo,reserved_kobo:b.reserved_kobo,spendable_kobo:b.spendable_kobo},income:{expected:i.expected as string|null,payday:i.payday as number|null},targets:{configured:t.configured,met:t.met},months}
}
export function ratio(n:bigint,d:bigint){return d===0n?null:Number(n*10000n/d)/100}
export function cohortRemainder(m:MonthAnalytics){return BigInt(m.net)-BigInt(m.saved)-BigInt(m.sent)-BigInt(m.fees)}

 // Export fixed-schema salary cohorts only; no customer identifiers or account details.
 // BigInt division preserves every kobo without floating point conversion.
function exactNaira(kobo:bigint){return (kobo/100n).toString()+'.'+(kobo%100n).toString().padStart(2,'0')}
export function analyticsCsv(report:Analytics){
 const header=['salary_month_wat','posted_payments','gross_ngn','net_ngn','savings_ngn','settled_transfers_ngn','fees_ngn','unallocated_before_reservations_ngn','rules','settled','skipped','other','settled_rule_percent']
 const rows=report.months.map(m=>[
  m.cycle.slice(0,7),m.payments,exactNaira(BigInt(m.gross)),exactNaira(BigInt(m.net)),exactNaira(BigInt(m.saved)),exactNaira(BigInt(m.sent)),exactNaira(BigInt(m.fees)),exactNaira(cohortRemainder(m)),m.rules,m.settled,m.skipped,m.rules-m.settled-m.skipped,ratio(BigInt(m.settled),BigInt(m.rules))?.toFixed(2)??''
 ])
 return [header,...rows].map(row=>row.join(',')).join('\r\n')+'\r\n'
}
