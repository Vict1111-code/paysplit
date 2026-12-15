import {lagosDay} from './admin.js'
import {decimal,validRange} from './statement.js'
import {validateWalletPostings,historyLabels,type HistoryEntry} from './wallet-history.js'
export const STATEMENT_LIMIT=500
export type StatementRow=HistoryEntry&{day:string,balanceKobo:string}
export type WalletStatement={start:string,end:string,openingKobo:string,incomingKobo:string,outgoingKobo:string,closingKobo:string,rows:StatementRow[],simulation?:boolean}
export function walletStatementRange(start:unknown,end:unknown,today=lagosDay(new Date().toISOString())){
 if(typeof start!=='string'||typeof end!=='string'||!validRange(start,end)||end>today||
 Date.parse(end)-Date.parse(start)>365*86400000)throw Error('Invalid statement range')
 const cutoff=new Date(end+'T00:00:00+01:00')
 cutoff.setUTCDate(cutoff.getUTCDate()+1)
 return {start,end,cutoff:cutoff.toISOString()}
}
export function buildWalletStatement(owner:string,start:string,end:string,input:unknown,count:unknown):WalletStatement{
 if(!Array.isArray(input)||!Number.isSafeInteger(count)||count!==input.length||input.length>STATEMENT_LIMIT)
 throw Error('Complete statement exceeds supported limit or is unavailable')
 const {cutoff}=walletStatementRange(start,end)
 const entries=validateWalletPostings(input,owner,STATEMENT_LIMIT)
 let opening=0n,incoming=0n,outgoing=0n,balance=0n,last=-Infinity
 const rows:StatementRow[]=[]
 for(const entry of entries){
  const ts=Date.parse(entry.postedAt),day=lagosDay(entry.postedAt),amount=BigInt(entry.amountKobo)
  if(ts<last||ts>=Date.parse(cutoff))throw Error('Unordered or out-of-period posting')
  last=ts
  balance+=entry.direction==='credit'?amount:-amount
  if(day<start){opening=balance;continue}
  if(entry.direction==='credit')incoming+=amount;else outgoing+=amount
  rows.push({...entry,day,balanceKobo:balance.toString()})
 }
 return {start,end,openingKobo:opening.toString(),incomingKobo:incoming.toString(),outgoingKobo:outgoing.toString(),closingKobo:balance.toString(),rows}
}
const quote=(v:string)=>'"'+v.replaceAll('"','""')+'"'
export function walletStatementCsv(s:WalletStatement){
 return '\ufeff'+[
 ['Date (WAT)','Journal reference',s.simulation?'SIMULATED movement':'Sandbox movement','Debit (NGN)','Credit (NGN)','Salary ledger balance (NGN)'],
 [s.start,'','Opening balance','','',decimal(BigInt(s.openingKobo))],
 ...s.rows.map(r=>[r.day,r.reference,(s.simulation?'Simulated ':'')+historyLabels[r.kind],
 r.direction==='debit'?decimal(BigInt(r.amountKobo)):'',r.direction==='credit'?decimal(BigInt(r.amountKobo)):'',decimal(BigInt(r.balanceKobo))]),
 [s.end,'','Closing balance',decimal(BigInt(s.outgoingKobo)),decimal(BigInt(s.incomingKobo)),decimal(BigInt(s.closingKobo))]
 ].map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n'
}
