// Candidate matching and recovery contract. No route imports this module.
import type {WalletTarget,WalletMovement,ProductIdentity} from './hepaid-wallet.js'
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
const obj=(s:unknown):s is Record<string,unknown>=>typeof s==='object'&&s!==null&&!Array.isArray(s)
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=999999999999
const timestamp=(s:unknown):s is string=>typeof s==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s))
const ref=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_.:-]{1,100}$/.test(s)
export function matchBankTopUp(target:WalletTarget,product:ProductIdentity,movement:WalletMovement,tx:unknown){
 if(!uuid(target.id)||!uuid(target.customerId)||target.reference!=='salary_wallet_'+target.customerId||
 !uuid(product.productId)||!uuid(product.organizationId)||!uuid(movement.id)||
 movement.type!=='TopUp'||!ref(movement.reference)||!money(movement.amount)||movement.amount===0||
 !money(movement.fee)||!timestamp(movement.createdAt))throw Error('Invalid top-up evidence')
 if(!obj(tx)||!uuid(tx.id)||tx.reference!==movement.reference||tx.walletId!==target.id||
 tx.productId!==product.productId||tx.organizationId!==product.organizationId||
 tx.mode!=='Test'||tx.currency!=='NGN'||tx.status!=='Succeeded'||tx.source!=='VirtualAccount'||
 tx.paymentMethod!=='BankTransfer'||!uuid(tx.virtualAccountId)||tx.amountRefunded!==0||
 !money(tx.amount)||tx.amount===0||tx.amountPaid!==tx.amount||!money(tx.fee)||tx.fee>tx.amount||
 (tx.feePaidBy!=='Recipient'&&tx.feePaidBy!=='Organization')||!timestamp(tx.paidAt))
 throw Error('Unmatched bank transaction')
 const walletFee=tx.feePaidBy==='Recipient'?tx.fee:0
 const net=tx.amount-walletFee
 // Statement fee is the fee deducted from this wallet; if the organization
 // bears it the statement must show zero. Any other shape requires review.
 if(movement.amount!==net||movement.fee!==walletFee)throw Error('Unmatched top-up amount or fee')
 if(Date.parse(movement.createdAt)<Date.parse(tx.paidAt))throw Error('Unmatched top-up timing')
 return {payment:tx.id,movement:movement.id,transaction_reference:movement.reference,
 owner_id:target.customerId,provider_wallet:target.id,wallet_reference:target.reference,
 gross:tx.amount,fee:tx.fee,payer:tx.feePaidBy,net,paid:tx.paidAt,movement_at:movement.createdAt}
}
export type BankTopUpEvidence=ReturnType<typeof matchBankTopUp>
type Reads={
 verify:(key:string,expected:ProductIdentity)=>Promise<ProductIdentity>,
 movements:(key:string,target:WalletTarget)=>Promise<WalletMovement[]>,
 transaction:(key:string,reference:string)=>Promise<unknown>
}
// A single requested reference is recovered. No synthetic webhook/event ID,
// mutation, or new payment. The caller must persist evidence atomically later.
export async function recoverBankTopUp(key:string,target:WalletTarget,expected:ProductIdentity,reference:string,reads:Reads){
 if(!key.startsWith('hp_test_sk_')||key.length<=11||!ref(reference))throw Error('Invalid sandbox recovery request')
 try{
  const product=await reads.verify(key,expected)
  if(product.productId!==expected.productId||product.organizationId!==expected.organizationId)throw Error('Wrong product')
  const rows=await reads.movements(key,target)
  const matches=rows.filter(m=>m.reference===reference)
  if(matches.length!==1||matches[0].type!=='TopUp')throw Error('Unique top-up required')
  const tx=await reads.transaction(key,reference)
  const evidence=matchBankTopUp(target,expected,matches[0],tx)
  return {state:'matched' as const,evidence}
 }catch{
  return {state:'reconciliation_required' as const}
 }
}

// Server-only port. The caller must load the target and product from trusted
// configuration, not user-supplied wallet identifiers.
export type BankRecoveryPort={commit:(evidence:BankTopUpEvidence)=>Promise<string>}
export async function recoverAndPostBankTopUp(key:string,target:WalletTarget,expected:ProductIdentity,reference:string,reads:Reads,port:BankRecoveryPort){
 const r=await recoverBankTopUp(key,target,expected,reference,reads)
 if(r.state!=='matched')return r
 try{
  const payment=await port.commit(r.evidence)
  if(payment!==r.evidence.payment)throw Error('Unmatched posting')
  return {state:'posted' as const,payment}
 }catch{return {state:'reconciliation_required' as const}}
}
import type {SupabaseClient} from '@supabase/supabase-js'
export function bankRecoveryPort(db:SupabaseClient):BankRecoveryPort{
 return {async commit(e){
  const r=await db.rpc('recover_and_post_bank_topup',{
   payment:e.payment,movement:e.movement,transaction_reference:e.transaction_reference,
   owner_id:e.owner_id,provider_wallet:e.provider_wallet,wallet_reference:e.wallet_reference,
   gross:e.gross,fee:e.fee,payer:e.payer,verified_net:e.net,paid:e.paid,movement_at:e.movement_at})
  if(r.error||typeof r.data!=='string')throw Error('Bank credit recovery unavailable')
  return r.data
 }}
}
