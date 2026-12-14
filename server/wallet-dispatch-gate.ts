// CI-only orchestration: claim, but never send a provider payment.
import type {WalletTarget,WalletMovement,ProductIdentity} from './hepaid-wallet.js'
import type {WalletBalance} from './wallet-reconciliation.js'
import type {SupabaseClient} from '@supabase/supabase-js'
type Snapshot={owner:string,wallet_id:string,wallet_reference:string,blocked:boolean,movements:unknown[],salary:number,savings:number,reserved:number}
type Port={snapshot:()=>Promise<Snapshot>,claim:(snapshot:Snapshot,observedAt:string,available:number,inTransit:number,movements:unknown[])=>Promise<unknown|null>}
type Reads={verify:(key:string,expected:ProductIdentity)=>Promise<ProductIdentity>,
 balance:(key:string,target:WalletTarget)=>Promise<WalletBalance>,
 movements:(key:string,target:WalletTarget)=>Promise<WalletMovement[]>}
function integer(n:number){if(!Number.isSafeInteger(n))throw Error('Unsafe statement integer');return BigInt(n)}
export function normalizeDispatchStatement(rows:readonly WalletMovement[],available:number){
 const ids=new Set<string>()
 let next=integer(available)
 for(const row of rows){
  if(ids.has(row.id)||integer(row.balanceAfter)!==next||row.balanceAfter<0)throw Error('Invalid statement chain')
  ids.add(row.id);next-=integer(row.amount)
  if(next<0n)throw Error('Negative statement balance')
 }
 if(next!==0n)throw Error('Unverified opening balance')
 return rows.map(({id,type,reference,amount,fee})=>({id,type,reference,amount,fee})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
}
export async function claimWithReconciliation(port:Port,key:string,target:WalletTarget,expected:ProductIdentity,reads:Reads){
 if(!key.startsWith('hp_test_sk_')||key.length<=11)throw Error('Sandbox only')
 try{
  const observedAt=new Date().toISOString()
  const snapshot=await port.snapshot()
  if(snapshot.blocked!==false||snapshot.owner!==target.customerId||snapshot.wallet_id!==target.id||snapshot.wallet_reference!==target.reference)
   throw Error('Local state blocked')
  const product=await reads.verify(key,expected)
  if(product.productId!==expected.productId||product.organizationId!==expected.organizationId)throw Error('Wrong product')
  const before=await reads.balance(key,target)
  if(before.inTransit!==0||before.available<0)throw Error('In-flight or invalid provider balance')
  const statement=await reads.movements(key,target)
  const after=await reads.balance(key,target)
  if(before.available!==after.available||before.inTransit!==after.inTransit)throw Error('Changing balance')
  const normalized=normalizeDispatchStatement(statement,after.available)
  // SQL compares exact normalized evidence and re-reads the local snapshot
  // under the owner lock; a successful claim is not proof the POST occurred.
  const claim=await port.claim(snapshot,observedAt,after.available,after.inTransit,normalized)
  return claim===null?{state:'held' as const}:{state:'claimed' as const,claim}
 }catch{return {state:'held' as const}}
}

// Trusted server adapter: both calls are service-role only. Never pass raw
// snapshot or the returned recipient record through a user-facing route.
export function reconciledDispatchPort(db:SupabaseClient,owner:string,operation:string):Port{
 return {
  async snapshot(){
   const r=await db.rpc('wallet_dispatch_snapshot',{owner_id:owner})
   if(r.error||!r.data||typeof r.data!=='object'||Array.isArray(r.data))throw Error('Snapshot unavailable')
   return r.data as Snapshot
  },
  async claim(snapshot,observedAt,available,inTransit,movements){
   const r=await db.rpc('claim_reconciled_wallet_payout',{operation,reviewed:snapshot,observed_at:observedAt,
    provider_available:available,provider_in_transit:inTransit,statement_movements:movements})
   if(r.error)throw Error('Claim unavailable; reconcile before any submission')
   return r.data
  }
 }
}
