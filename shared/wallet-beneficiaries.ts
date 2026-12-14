import {validateWalletPostings} from './wallet-history.js'
export const BENEFICIARY_LIMIT=100
export const OPERATION_LIMIT=200
export const PAYOUT_POSTING_LIMIT=800
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isId=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v)
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=999999999999
const date=(v:unknown):v is string=>typeof v==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v))
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
export const payoutStates=['reserved','submitting','pending','processing','succeeded','failed','reversed'] as const
type State=typeof payoutStates[number]
export type BeneficiaryOperation={id:string,state:State,principalKobo:string,feeBudgetKobo:string,observedFeeKobo:string|null,postedFeeKobo:string,claimedAt:string|null}
export type BeneficiaryView={id:string,name:string,category:string,bank:string,accountSuffix:string,settledKobo:string,reservedKobo:string,postedFeeKobo:string,operationCount:number,recent:BeneficiaryOperation[]}
export type BeneficiaryReport={beneficiaries:BeneficiaryView[],settledKobo:string,reservedKobo:string,postedFeeKobo:string}
function complete(v:unknown,count:unknown,limit:number):v is unknown[]{return Array.isArray(v)&&v.length<=limit&&count===v.length}
export function beneficiaryReport(owner:string,destinations:unknown,destinationCount:unknown,operations:unknown,operationCount:unknown,postings:unknown,postingCount:unknown,expectedReserved:string):BeneficiaryReport{
 if(!isId(owner)||!complete(destinations,destinationCount,BENEFICIARY_LIMIT)||!complete(operations,operationCount,OPERATION_LIMIT)||!complete(postings,postingCount,PAYOUT_POSTING_LIMIT)||!/^\d+$/.test(expectedReserved))throw Error('Incomplete beneficiary activity')
 const map=new Map<string,BeneficiaryView>(), opMap=new Map<string,{row:BeneficiaryOperation,destination:BeneficiaryView}>()
 for(const d of destinations){
  if(!record(d)||d.user_id!==owner||d.kind!=='beneficiary'||!isId(d.id)||map.has(d.id)||typeof d.name!=='string'||!d.name.trim()||d.name.length>64||
  typeof d.category!=='string'||!['Family','Personal','Rent','Utilities','Education','Bills','Other'].includes(d.category)||
  typeof d.bank!=='string'||!d.bank.trim()||typeof d.account_number!=='string'||!/^\d{10}$/.test(d.account_number))throw Error('Invalid beneficiary')
  map.set(d.id,{id:d.id,name:d.name,category:d.category,bank:d.bank,accountSuffix:d.account_number.slice(-4),settledKobo:'0',reservedKobo:'0',postedFeeKobo:'0',operationCount:0,recent:[]})
 }
 for(const o of operations){
  if(!record(o)||o.user_id!==owner||!isId(o.id)||opMap.has(o.id)||!isId(o.destination_id)||!map.has(o.destination_id)||o.reference!=='wallet_payout_'+o.id||
   !money(o.amount)||o.amount<100||o.amount>10000000000||!money(o.fee_budget)||!payoutStates.includes(o.state as State))throw Error('Invalid payout')
  const state=o.state as State, observed=!['reserved','submitting'].includes(state)
  if((state==='reserved'?o.claimed_at!==null:!date(o.claimed_at))||
   (observed?(!money(o.actual_fee)||o.actual_fee>o.fee_budget):o.actual_fee!==null)||
   (state==='reversed'?(!money(o.retained_fee)||(o.retained_fee!==0&&o.retained_fee!==o.actual_fee)):o.retained_fee!==null))throw Error('Invalid payout evidence')
  const dest=map.get(o.destination_id)!
  const row:BeneficiaryOperation={id:o.id,state,principalKobo:String(o.amount),feeBudgetKobo:String(o.fee_budget),observedFeeKobo:observed?String(o.actual_fee):null,postedFeeKobo:'0',claimedAt:o.claimed_at as string|null}
  opMap.set(o.id,{row,destination:dest})
 }
 const sums=new Map<string,{principal:bigint,fee:bigint}>()
 for(const p of validateWalletPostings(postings,owner,PAYOUT_POSTING_LIMIT)){
  const id=p.reference.split(':')[1],op=opMap.get(id)
  if(!op||!['payout','payout_fee','reversal','fee_return'].includes(p.kind))throw Error('Orphan payout posting')
  const sum=sums.get(id)??{principal:0n,fee:0n}
  const amount=BigInt(p.amountKobo)*(p.direction==='debit'?1n:-1n)
  if(p.kind==='payout'||p.kind==='reversal')sum.principal+=amount;else sum.fee+=amount
  sums.set(id,sum)
 }
 let settled=0n,reserved=0n,fees=0n
 for(const o of operations){
  const raw=o as Record<string,unknown>,{row,destination:d}=opMap.get(raw.id as string)!
  const sum=sums.get(row.id)??{principal:0n,fee:0n}
  const principal=row.state==='succeeded'?BigInt(row.principalKobo):0n
  const fee=row.state==='succeeded'?BigInt(row.observedFeeKobo!):row.state==='reversed'?BigInt(raw.retained_fee as number):0n
  if(sum.principal!==principal||sum.fee!==fee)throw Error('Payout ledger mismatch')
  const held=['reserved','submitting','pending','processing'].includes(row.state)?BigInt(row.principalKobo)+BigInt(row.feeBudgetKobo):0n
  row.postedFeeKobo=fee.toString()
  settled+=principal;reserved+=held;fees+=fee
  d.settledKobo=(BigInt(d.settledKobo)+principal).toString()
  d.reservedKobo=(BigInt(d.reservedKobo)+held).toString()
  d.postedFeeKobo=(BigInt(d.postedFeeKobo)+fee).toString()
  d.operationCount++
  if(d.recent.length<25)d.recent.push(row)
 }
 if(reserved!==BigInt(expectedReserved))throw Error('Reservation total mismatch')
 return {beneficiaries:[...map.values()],settledKobo:settled.toString(),reservedKobo:reserved.toString(),postedFeeKobo:fees.toString()}
}
