export type FundingRow={id:string,customer:string,amount:string,state:'ready'|'submitting'|'confirmed'|'cancelled',funding_cycle:string,created_at:string,posted:boolean}
export type WalletOverview={state:'available',simulation?:boolean,owners:number,frozen:number,net_received:string,receipts:number,salary:string,savings:string,reserved:string,spendable:string,unresolved_payouts:number,unposted_credits:number,funding:Record<'total'|'ready'|'submitting'|'unposted'|'cancelled'|'posted',number>,recent_funding:FundingRow[],recovery:Record<'owners'|'unqueued'|'due'|'leased'|'expired'|'last_held'|'last_error'|'oldest_due_seconds',number>}
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
const amount=(v:unknown)=>typeof v==='string'&&/^\d{1,30}$/.test(v)
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export function parseWalletOverview(v:unknown):WalletOverview{
 if(!v||typeof v!=='object')throw Error('Invalid report')
 const r=v as WalletOverview
 if(r.state!=='available'||!['owners','frozen','receipts','unresolved_payouts','unposted_credits'].every(k=>count(r[k as keyof WalletOverview]))||!['net_received','salary','savings','reserved','spendable'].every(k=>amount(r[k as keyof WalletOverview]))||BigInt(r.salary)-BigInt(r.reserved)!==BigInt(r.spendable)||!r.funding||!['total','ready','submitting','unposted','cancelled','posted'].every(k=>count(r.funding[k as keyof WalletOverview['funding']]))||r.funding.total!==r.funding.ready+r.funding.submitting+r.funding.unposted+r.funding.cancelled+r.funding.posted||!r.recovery||!['owners','unqueued','due','leased','expired','last_held','last_error','oldest_due_seconds'].every(k=>count(r.recovery[k as keyof WalletOverview['recovery']]))||r.recovery.owners!==r.owners||!Array.isArray(r.recent_funding)||r.recent_funding.length!==Math.min(50,r.funding.total))throw Error('Invalid report')
 const seen=new Set<string>()
 for(const f of r.recent_funding){
  if(!f||!uuid(f.id)||!uuid(f.customer)||seen.has(f.id)||!amount(f.amount)||BigInt(f.amount)<1n||!['ready','submitting','confirmed','cancelled'].includes(f.state)||typeof f.posted!=='boolean'||f.posted&&f.state!=='confirmed'||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(f.funding_cycle)||!Number.isFinite(Date.parse(f.created_at)))throw Error('Invalid funding record')
  seen.add(f.id)
 }
 return r
}
