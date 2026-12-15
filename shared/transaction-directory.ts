import {historyLabels,HISTORY_LIMIT,type HistoryEntry,type HistoryKind,type WalletHistory} from './wallet-history.ts'
import {lagosDay} from './admin.ts'
import {validRange} from './statement.ts'
export type TransactionFilter={group:'all'|'salary'|'wallet'|'beneficiary',kind:string,query:string,start:string,end:string}
const kinds=Object.keys(historyLabels)
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const prefixes:Record<HistoryKind,string>={salary:'deposit',deposit_fee:'deposit-fee',saving:'saving',payout:'payout',payout_fee:'payout-fee',reversal:'payout-return',fee_return:'payout-fee-return'}
const groups:Record<HistoryKind,TransactionFilter['group']>={salary:'salary',deposit_fee:'salary',saving:'wallet',payout:'beneficiary',payout_fee:'beneficiary',reversal:'beneficiary',fee_return:'beneficiary'}
export function parseHistory(value:unknown):WalletHistory{
 if(!value||typeof value!=='object')throw Error('Invalid history')
 const v=value as Record<string,unknown>
 if(!Array.isArray(v.rows)||v.rows.length>HISTORY_LIMIT||typeof v.truncated!=='boolean'||v.truncated&&v.rows.length!==HISTORY_LIMIT)throw Error('Invalid history')
 const seen=new Set<string>()
 const rows=v.rows.map((r):HistoryEntry=>{
  if(!r||typeof r!=='object'||!kinds.includes(r.kind)||typeof r.reference!=='string'||seen.has(r.reference)||typeof r.postedAt!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(r.postedAt)||!Number.isFinite(Date.parse(r.postedAt))||typeof r.amountKobo!=='string'||!/^\d{1,12}$/.test(r.amountKobo)||BigInt(r.amountKobo)<1n||BigInt(r.amountKobo)>999999999999n)throw Error('Invalid posting')
  const kind=r.kind as HistoryKind,[prefix,...ids]=(r.reference as string).split(':')
  const direction=['salary','reversal','fee_return'].includes(kind)?'credit':'debit'
  const sim=v.simulation===true
  const valid=sim?r.simulation===true&&prefix==='sim'&&ids[0]===prefixes[kind]&&['salary','saving','payout'].includes(kind)&&ids.length===(kind==='salary'?2:3)&&ids.slice(1).every(id=>uuid.test(id)):r.simulation!==true&&prefix===prefixes[kind]&&ids.length===(kind==='saving'?2:1)&&ids.every(id=>uuid.test(id))
  if(!valid||r.direction!==direction)throw Error('Invalid posting reference')
  seen.add(r.reference)
  return {reference:r.reference,postedAt:r.postedAt,kind,direction,amountKobo:r.amountKobo,...(sim?{simulation:true,destination:typeof r.destination==='string'?r.destination:undefined}:{})}
 })
 return {rows,truncated:v.truncated,...(v.simulation===true?{simulation:true}:{})}
}
export function transactionGroup(kind:HistoryKind){return groups[kind]}
export function filterHistory(rows:HistoryEntry[],f:TransactionFilter,today:string){
 if((f.start&&!validRange(f.start,f.start))||(f.end&&!validRange(f.end,f.end))||(f.start&&f.end&&f.start>f.end)||f.start>today||f.end>today)throw Error('Choose valid dates in chronological order.')
 const q=f.query.trim().toLowerCase()
 return rows.filter(r=>{
  const day=lagosDay(r.postedAt)
  return (f.group==='all'||groups[r.kind]===f.group)&&(!f.kind||r.kind===f.kind)&&(!f.start||day>=f.start)&&(!f.end||day<=f.end)&&(historyLabels[r.kind]+' '+r.reference+' '+(r.destination??'')).toLowerCase().includes(q)
 })
}
export function historyPage(rows:HistoryEntry[],requested:number){
 const pages=Math.max(1,Math.ceil(rows.length/10)),page=Math.max(1,Math.min(pages,Number.isInteger(requested)?requested:1))
 return {rows:rows.slice((page-1)*10,page*10),page,pages,total:rows.length}
}
export function bankRecoveryInput(reference:string){
 const r=reference.trim()
 if(!/^[A-Za-z0-9_.:-]{1,100}$/.test(r))throw Error('Enter a valid provider transaction reference.')
 return {action:'wallet-recover',kind:'bank',reference:r}
}
