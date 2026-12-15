import type {Destination} from './plan.js'
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const nonempty=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=200
export type SalaryAccount={accounts:{bank:string,accountNumber:string,accountName:string}[]}
export function salaryAccountView(owner:string,registry:unknown,onboarding:unknown,rows:unknown,count:unknown):SalaryAccount{
 if(!uuid(owner)||!record(registry)||registry.user_id!==owner||!uuid(registry.wallet_id)||registry.wallet_reference!=='salary_wallet_'+owner||
 !record(onboarding)||onboarding.user_id!==owner||onboarding.state!=='verified'||onboarding.account_id!==null||
 !nonempty(registry.kyc_reference)||registry.kyc_reference!==onboarding.provider_ref||
 !Array.isArray(rows)||rows.length<1||rows.length>10||count!==rows.length)throw Error('Salary account unavailable')
 const seen=new Set<string>()
 return {accounts:rows.map(b=>{
  if(!record(b)||b.user_id!==owner||!nonempty(b.bank)||!nonempty(b.account_name)||!nonempty(b.bank_code)||
   typeof b.account_number!=='string'||!/^\d{10}$/.test(b.account_number)||seen.has(b.bank_code+':'+b.account_number))throw Error('Invalid bank account')
  seen.add(b.bank_code+':'+b.account_number)
  return {bank:b.bank,accountNumber:b.account_number,accountName:b.account_name}
 })}
}
// Wallet planning must never fall back to legacy balance rows or silently
// treat a missing destination in an incomplete projection as zero.
export function walletPlanBalances(destinations:Pick<Destination,'id'|'kind'>[],report:unknown):Record<string,bigint>{
 if(!record(report)||!Array.isArray(report.destinations)||typeof report.totalKobo!=='string'||!/^\d+$/.test(report.totalKobo))throw Error('Savings balances unavailable')
 const expected=new Set(destinations.filter(d=>d.kind==='wallet').map(d=>d.id))
 const balances:Record<string,bigint>={},seen=new Set<string>()
 let total=0n
 for(const d of report.destinations){
  if(!record(d)||!uuid(d.id)||seen.has(d.id)||(!expected.delete(d.id)&&d.archived!==true)||typeof d.balanceKobo!=='string'||!/^\d+$/.test(d.balanceKobo))throw Error('Incomplete savings projection')
  seen.add(d.id);balances[d.id]=BigInt(d.balanceKobo);total+=balances[d.id]
 }
 if(expected.size||total!==BigInt(report.totalKobo))throw Error('Savings projection changed; refresh')
 return balances
}
