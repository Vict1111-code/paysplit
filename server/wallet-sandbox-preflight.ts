// Read-only preflight for a dedicated EMPTY HePaid Test wallet.
// No database changes, credentials output, or provider payment operations.
import type {ProductIdentity,WalletTarget,WalletMovement} from './hepaid-wallet.js'
type Reads={
 verify:(key:string,identity:ProductIdentity)=>Promise<ProductIdentity>,
 balance:(key:string,target:WalletTarget)=>Promise<{available:number,inTransit:number}>,
 movements:(key:string,target:WalletTarget)=>Promise<WalletMovement[]>
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export async function sandboxPreflight(env:Record<string,string|undefined>,reads:Reads){
 if(env.PAYSPLIT_SANDBOX_READONLY_PREFLIGHT!=='true')return {state:'disabled',checks:[]}
 const key=env.HEPAID_SECRET_KEY,productId=env.HEPAID_PRODUCT_ID,organizationId=env.HEPAID_ORGANIZATION_ID
 const owner=env.PAYSPLIT_TEST_WALLET_OWNER,wallet=env.PAYSPLIT_TEST_WALLET_ID
 if(!key?.startsWith('hp_test_sk_')||key.length<=11||!uuid(productId)||!uuid(organizationId)||!uuid(owner)||!uuid(wallet))
  return {state:'held',checks:[],reason:'invalid_sandbox_configuration'}
 const checks:string[]=['test_configuration']
 const expected={productId,organizationId},target={customerId:owner,id:wallet,reference:'salary_wallet_'+owner}
 try{
  const identity=await reads.verify(key,expected)
  if(identity.productId!==productId||identity.organizationId!==organizationId)return {state:'held',checks,reason:'identity_mismatch'}
  checks.push('test_product_identity')
  const before=await reads.balance(key,target)
  checks.push('test_wallet_identity')
  if(before.available!==0||before.inTransit!==0)return {state:'held',checks,reason:'wallet_not_empty'}
  const rows=await reads.movements(key,target)
  const after=await reads.balance(key,target)
  if(!Array.isArray(rows)||rows.length!==0||after.available!==0||after.inTransit!==0)
   return {state:'held',checks,reason:'nonempty_or_unstable_statement'}
  checks.push('empty_stable_statement')
  return {state:'read_only_pass',checks}
 }catch{return {state:'held',checks,reason:'provider_read_unavailable'}}
}
