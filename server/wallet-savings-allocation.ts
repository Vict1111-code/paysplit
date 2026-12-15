// CI-only, no provider writes and no route or worker activation.
import type {SupabaseClient} from '@supabase/supabase-js'
import type {WalletTarget,WalletMovement,ProductIdentity} from './hepaid-wallet.js'
import type {WalletBalance} from './wallet-reconciliation.js'
import {normalizeDispatchStatement} from './wallet-dispatch-gate.js'
type Snapshot={owner:string,wallet_id:string,wallet_reference:string,blocked:boolean,movements:unknown[],salary:number,savings:number,reserved:number,active_rules:unknown[],first_payment:string|null,allocation_cycle:string}
type Port={snapshot:()=>Promise<Snapshot|null>,allocate:(snapshot:Snapshot,observedAt:string,available:number,inTransit:number,movements:unknown[])=>Promise<unknown>}
type Reads={verify:(key:string,expected:ProductIdentity)=>Promise<ProductIdentity>,balance:(key:string,target:WalletTarget)=>Promise<WalletBalance>,movements:(key:string,target:WalletTarget)=>Promise<WalletMovement[]>}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export function savingsAllocationConfiguration(env:Record<string,string|undefined>){
 if(env.PAYSPLIT_WALLET_AUTO_SAVINGS===undefined||env.PAYSPLIT_WALLET_AUTO_SAVINGS==='false')return null
 if(env.PAYSPLIT_WALLET_AUTO_SAVINGS!=='true'||env.PAYSPLIT_ACCOUNTING_FENCE!=='true'||env.PAYSPLIT_WALLET_RECOVERY!=='true'||
 !env.HEPAID_SECRET_KEY?.startsWith('hp_test_sk_')||env.HEPAID_SECRET_KEY.length<=11||
 !uuid(env.HEPAID_PRODUCT_ID)||!uuid(env.HEPAID_ORGANIZATION_ID))throw Error('Invalid savings allocation configuration')
 return {key:env.HEPAID_SECRET_KEY,product:{productId:env.HEPAID_PRODUCT_ID,organizationId:env.HEPAID_ORGANIZATION_ID}}
}
export async function allocateVerifiedSavings(port:Port,target:WalletTarget,env:Record<string,string|undefined>,reads:Reads){
 const cfg=savingsAllocationConfiguration(env)
 if(!cfg)return {state:'disabled'} as const
 try{
  const observedAt=new Date().toISOString()
  const snapshot=await port.snapshot()
  if(!snapshot||snapshot.blocked!==false||snapshot.owner!==target.customerId||snapshot.wallet_id!==target.id||snapshot.wallet_reference!==target.reference)
   throw Error('Local state held')
  if(![snapshot.salary,snapshot.savings,snapshot.reserved].every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('Unsafe balance')
  const identity=await reads.verify(cfg.key,cfg.product)
  if(identity.productId!==cfg.product.productId||identity.organizationId!==cfg.product.organizationId)throw Error('Unmatched product')
  const before=await reads.balance(cfg.key,target)
  if(before.inTransit!==0||!Number.isSafeInteger(before.available)||before.available<0)throw Error('Provider balance held')
  const rows=await reads.movements(cfg.key,target)
  const after=await reads.balance(cfg.key,target)
  if(before.available!==after.available||before.inTransit!==after.inTransit||
    BigInt(after.available)!==BigInt(snapshot.salary)+BigInt(snapshot.savings))throw Error('Balance mismatch')
  const movements=normalizeDispatchStatement(rows,after.available)
  const result=await port.allocate(snapshot,observedAt,after.available,after.inTransit,movements)
  if(!result||typeof result!=='object'||!('state' in result)||typeof result.state!=='string')throw Error('Invalid allocation result')
  if(!['executed','already_allocated','held','beneficiary_held','no_rules','no_credit'].includes(result.state))throw Error('Unexpected state')
  return {state:result.state}
 }catch{return {state:'held'} as const}
}
export function savingsAllocationPort(db:SupabaseClient,owner:string):Port{
 return {
  async snapshot(){
   const r=await db.rpc('wallet_savings_allocation_snapshot',{owner_id:owner})
   if(r.error)throw Error('Savings snapshot unavailable')
   return r.data as Snapshot|null
  },
  async allocate(snapshot,observedAt,available,inTransit,movements){
   const r=await db.rpc('allocate_reconciled_wallet_savings',{owner_id:owner,reviewed:snapshot,observed_at:observedAt,provider_available:available,provider_in_transit:inTransit,statement_movements:movements})
   if(r.error)throw Error('Allocation outcome unknown; reconcile')
   return r.data
  }
 }
}
