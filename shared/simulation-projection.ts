// Pure adapter: simulation records are never provider postings.
import {cycles,kobo} from './dashboard-home.js'
import type {Analytics,MonthAnalytics} from './wallet-analytics.js'
import type {HistoryEntry,WalletHistory} from './wallet-history.js'
import type {SavingsView} from './wallet-savings.js'
import type {BeneficiaryReport} from './wallet-beneficiaries.js'
import type {SplitHistoryRow,ManualReview} from './wallet-manual.js'
import {walletStatementRange,type WalletStatement} from './wallet-statement.js'
import {lagosDay} from './admin.js'
export type SimLine={destination_id:string,destination_name:string,destination_kind:'wallet'|'beneficiary',requested_kobo:number,amount_kobo:number,status:string,priority?:number,available_kobo?:number}
export type SimCredit={id:string,amount_kobo:number,credited_at:string,cycle:string,run:null|{trigger_kind:string,executed_at:string,remaining_kobo:number},allocations:SimLine[]}
export type SimReport={state:'ready',mode:'simulation',received_kobo:string,available_kobo:string,savings_kobo:string,beneficiary_kobo:string,truncated:boolean,credits:SimCredit[]}
export type SimDestination={id:string,kind:string,name:string,category:string,note:string,target_kobo:number|null,bank:string|null,account_number:string|null}
export type SimProfile={expected_kobo:number|null,payday:number|null}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const stamp=(v:string)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&/(Z|[+-]\d{2}:\d{2})$/.test(v)
const dateOrder=(a:HistoryEntry,b:HistoryEntry)=>Date.parse(a.postedAt)-Date.parse(b.postedAt)|| (a.direction===b.direction?a.reference.localeCompare(b.reference):a.direction==='credit'?-1:1)
export function projectSimulation(report:SimReport,destinations:SimDestination[],profile:SimProfile,now=new Date()){
 if(report.state!=='ready'||report.mode!=='simulation'||report.truncated||!Array.isArray(report.credits)||report.credits.length>200)throw Error('Complete simulation history unavailable')
 const entries:HistoryEntry[]=[],splits:SplitHistoryRow[]=[],seen=new Set<string>()
 const months:MonthAnalytics[]=cycles(now).map(cycle=>({cycle,payments:0,gross:'0',net:'0',saved:'0',sent:'0',fees:'0',rules:0,settled:0,skipped:0}))
 const saves:SavingsView={totalKobo:'0',destinations:[]}
 const beneficiaries:BeneficiaryReport={beneficiaries:[],settledKobo:'0',reservedKobo:'0',postedFeeKobo:'0'}
 for(const d of destinations){
  if(!uuid.test(d.id)||seen.has(d.id))throw Error('Invalid destination')
  seen.add(d.id)
  if(d.kind==='wallet')saves.destinations.push({id:d.id,name:d.name,category:d.category,note:d.note,targetKobo:d.target_kobo===null?null:kobo(d.target_kobo).toString(),balanceKobo:'0',progressBasisPoints:d.target_kobo===null?null:0,contributionCount:0,recent:[]})
  else if(d.kind==='beneficiary')beneficiaries.beneficiaries.push({id:d.id,name:d.name,category:d.category,bank:d.bank??'',accountSuffix:d.account_number?.slice(-4)??'',settledKobo:'0',reservedKobo:'0',postedFeeKobo:'0',operationCount:0,recent:[]})
 }
 let received=0n,saved=0n,sent=0n
 const add=(v:string,n:bigint)=>(BigInt(v)+n).toString()
 const ids=new Set<string>()
 for(const c of report.credits){
  const gross=kobo(c.amount_kobo)
  if(!uuid.test(c.id)||ids.has(c.id)||gross<1n||gross>999999999999n||!stamp(c.credited_at)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(c.cycle)||!Array.isArray(c.allocations))throw Error('Invalid credit')
  ids.add(c.id);received+=gross
  const m=months.find(m=>m.cycle===c.cycle+'-01')
  if(m){m.payments++;m.gross=add(m.gross,gross);m.net=add(m.net,gross)}
  entries.push({reference:'sim:deposit:'+c.id,postedAt:c.credited_at,kind:'salary',direction:'credit',amountKobo:gross.toString(),simulation:true})
  if(!c.run){if(c.allocations.length)throw Error('Orphan allocation');continue}
  if(!stamp(c.run.executed_at)||Date.parse(c.run.executed_at)<Date.parse(c.credited_at)||!['manual','scheduled'].includes(c.run.trigger_kind))throw Error('Invalid run')
  let allocated=0n;const lineIds=new Set<string>()
  for(const l of c.allocations){
   if(!uuid.test(l.destination_id)||lineIds.has(l.destination_id)||!['wallet','beneficiary'].includes(l.destination_kind))throw Error('Invalid allocation')
   lineIds.add(l.destination_id)
   const amount=kobo(l.amount_kobo),requested=kobo(l.requested_kobo)
   if(amount>requested||(l.status==='planned'?(amount!==requested||amount===0n):amount!==0n||!['insufficient','below-minimum'].includes(l.status)))throw Error('Invalid amount')
   if(m){m.rules++;if(amount>0n)m.settled++;else m.skipped++}
   if(!amount)continue
   allocated+=amount
   const kind=l.destination_kind==='wallet'?'saving':'payout'
   const entry:HistoryEntry={reference:'sim:'+kind+':'+c.id+':'+l.destination_id,postedAt:c.run.executed_at,kind,direction:'debit',amountKobo:amount.toString(),simulation:true,destination:l.destination_name}
   entries.push(entry)
   if(kind==='saving'){
    saved+=amount;if(m)m.saved=add(m.saved,amount)
    let d=saves.destinations.find(d=>d.id===l.destination_id)
    if(!d){d={id:l.destination_id,name:l.destination_name,category:'Other',note:'Archived destination',targetKobo:null,balanceKobo:'0',progressBasisPoints:null,contributionCount:0,recent:[],archived:true};saves.destinations.push(d)}
    d.balanceKobo=add(d.balanceKobo,amount);d.contributionCount++;d.recent.push(entry)
   }else{
    sent+=amount;if(m)m.sent=add(m.sent,amount)
    let d=beneficiaries.beneficiaries.find(d=>d.id===l.destination_id)
    if(!d){d={id:l.destination_id,name:l.destination_name,category:'Other',bank:'Archived destination',accountSuffix:'',settledKobo:'0',reservedKobo:'0',postedFeeKobo:'0',operationCount:0,recent:[]};beneficiaries.beneficiaries.push(d)}
    d.settledKobo=add(d.settledKobo,amount);d.operationCount++;d.recent.push({id:entry.reference,state:'succeeded',principalKobo:amount.toString(),feeBudgetKobo:'0',observedFeeKobo:'0',postedFeeKobo:'0',claimedAt:entry.postedAt})
   }
  }
  if(allocated+kobo(c.run.remaining_kobo)!==gross)throw Error('Run does not conserve salary')
  splits.push({payment:c.id,cycle:c.cycle+'-01',intent:c.run.trigger_kind==='manual'?'manual':'automatic',createdAt:c.run.executed_at,source:'admin',gross:c.amount_kobo,net:c.amount_kobo,plannedRemainder:c.run.remaining_kobo,lines:c.allocations.map(l=>({destination:l.destination_name,priority:l.priority??0,requested:l.requested_kobo,available:l.available_kobo??null,feeReserved:0,state:l.status==='planned'?(l.destination_kind==='wallet'?'wallet':'beneficiary'):'skipped',reason:l.status==='planned'?null:l.status}))})
 }
 const available=received-saved-sent
 if(available<0n||received!==kobo(report.received_kobo)||available!==kobo(report.available_kobo)||saved!==kobo(report.savings_kobo)||sent!==kobo(report.beneficiary_kobo))throw Error('Simulation ledger mismatch')
 let configured=0,met=0
 for(const d of saves.destinations){
  d.recent.sort((a,b)=>-dateOrder(a,b));d.recent=d.recent.slice(0,25)
  if(d.targetKobo!==null){configured++;const ratio=BigInt(d.balanceKobo)*10000n/BigInt(d.targetKobo);d.progressBasisPoints=Number(ratio>10000n?10000n:ratio);if(ratio>=10000n)met++}
 }
 for(const d of beneficiaries.beneficiaries)d.recent=d.recent.sort((a,b)=>Date.parse(b.claimedAt!)-Date.parse(a.claimedAt!)).slice(0,25)
 saves.totalKobo=saved.toString();beneficiaries.settledKobo=sent.toString()
 const balances={salary_kobo:available.toString(),savings_kobo:saved.toString(),reserved_kobo:'0',spendable_kobo:available.toString()}
 const analytics:Analytics={cycle:months[5].cycle,balances,income:{expected:profile.expected_kobo===null?null:kobo(profile.expected_kobo).toString(),payday:profile.payday},targets:{configured,met},months}
 entries.sort(dateOrder)
 const history:WalletHistory={rows:entries.slice().reverse().slice(0,100),truncated:entries.length>100,simulation:true}
 return {analytics,savings:saves,beneficiaries,history,splits:{rows:splits.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,25)},entries,credits:report.credits}
}
export function simulationStatement(entries:HistoryEntry[],start:unknown,end:unknown):WalletStatement{
 const range=walletStatementRange(start,end)
 if(entries.length>500)throw Error('Statement limit exceeded')
 let opening=0n,incoming=0n,outgoing=0n,balance=0n
 const rows:WalletStatement['rows']=[]
 for(const e of entries){
  const day=lagosDay(e.postedAt)
  if(day>range.end)break
  const n=BigInt(e.amountKobo);balance+=e.direction==='credit'?n:-n
  if(day<range.start){opening=balance;continue}
  if(e.direction==='credit')incoming+=n;else outgoing+=n
  rows.push({...e,day,balanceKobo:balance.toString()})
 }
 return {start:range.start,end:range.end,openingKobo:opening.toString(),incomingKobo:incoming.toString(),outgoingKobo:outgoing.toString(),closingKobo:balance.toString(),rows,simulation:true}
}
export function simulationReview(p:any):ManualReview{
 if(p.state!=='ready')return {state:p.state==='no-rules'?'no_rules':p.state==='already-executed'?'no_credit':'held'}
 return {state:'ready',payment:p.credit_id,revision:p.revision,gross:p.amount_kobo,net:p.amount_kobo,remaining:p.remaining_kobo,canExecute:true,lines:p.lines.map((l:SimLine)=>({destination:l.destination_name,priority:l.priority??0,requested:l.requested_kobo,available:l.available_kobo??0,state:l.status==='planned'?l.destination_kind:'skipped',reason:l.status==='planned'?null:l.status}))}
}
