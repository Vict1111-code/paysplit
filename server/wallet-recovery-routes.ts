// Server-only provider reads and idempotent local recovery. No transfer POST.
import type {SupabaseClient} from '@supabase/supabase-js'
import {accountingMode} from './accounting-mode.js'
import {recoveryConfiguration,recoveryRequest,assertRecoveryOwner,isUuid,isReference,persistMatchedCredit} from './wallet-route-policy.js'
import {parseBankWalletCredit} from './wallet-credit-event.js'
import {verifyWalletProduct,listWalletMovements,readWalletBankTransaction,recoverWalletCredit,matchDirectWalletCredit,reconcileWalletPayout} from './hepaid-wallet.js'
import {recoverBankTopUp,recoverAndPostBankTopUp,bankRecoveryPort} from './wallet-bank-recovery.js'
import {recoverClaimedFunding,directRecoveryPort} from './wallet-direct-recovery.js'
import {recoverClaimedPayout,payoutRecoveryPort} from './wallet-payout-recovery.js'
import type {WalletTarget} from './hepaid-wallet.js'
const bankReads={verify:verifyWalletProduct,movements:listWalletMovements,transaction:readWalletBankTransaction}
const fundingReads={verify:verifyWalletProduct,recover:recoverWalletCredit,movements:listWalletMovements,match:matchDirectWalletCredit}
const payoutReads={verify:verifyWalletProduct,transfer:reconcileWalletPayout,movements:listWalletMovements}
function config(){const c=recoveryConfiguration(process.env);if(!c)throw Error('Wallet recovery disabled');return c}
async function targetFor(db:SupabaseClient,owner:string):Promise<WalletTarget>{
 if(!isUuid(owner))throw Error('Invalid owner')
 assertRecoveryOwner(owner,owner,await accountingMode(db,owner,true))
 const r=await db.from('salary_wallet_registry').select('user_id,wallet_id,wallet_reference').eq('user_id',owner).maybeSingle()
 if(r.error||!r.data||r.data.user_id!==owner||!isUuid(r.data.wallet_id)||r.data.wallet_reference!=='salary_wallet_'+owner)
 throw Error('Wallet unavailable')
 return {id:r.data.wallet_id,customerId:owner,reference:r.data.wallet_reference}
}
export async function recoverSignedWalletCredit(db:SupabaseClient,event:unknown){
 const {key,product}=config()
 const args=parseBankWalletCredit(event)
 // Parser checked the event structure. Read reference from the same signed
 // payload, then independently verify the provider's current recorded state.
 const ref=(event as {data:{transaction:{reference?:unknown}}}).data.transaction.reference
 if(!isReference(ref))throw Error('Missing transaction reference')
 const target=await targetFor(db,args.owner_id)
 if(target.id!==args.provider_wallet||target.reference!==args.reference)throw Error('Unmatched wallet')
 const r=await recoverBankTopUp(key,target,product,ref,bankReads)
 if(r.state!=='matched')throw Error('Credit reconciliation required')
 await persistMatchedCredit(args,r.evidence,{
  async capture(){const c=await db.rpc('capture_bank_wallet_credit',args);if(c.error)throw Error('Event capture unavailable');return c.data},
  async post(){return bankRecoveryPort(db).commit(r.evidence)}
 })
}
export async function recoverSignedWalletPayout(db:SupabaseClient,operation:string){
 const {key,product}=config()
 if(!isUuid(operation))throw Error('Invalid payout')
 const row=await db.from('wallet_payout_reservations').select('user_id').eq('id',operation).maybeSingle()
 if(row.error||!row.data)throw Error('Unknown payout')
 await targetFor(db,row.data.user_id)
 const r=await recoverClaimedPayout(payoutRecoveryPort(db,operation),key,product,payoutReads)
 if(r.state!=='settled')throw Error('Payout reconciliation required')
}
export async function recoverOwnWalletOperation(db:SupabaseClient,owner:string,body:unknown){
 const {key,product}=config()
 const request=recoveryRequest(body)
 const target=await targetFor(db,owner)
 if(request.kind==='bank'){
  const r=await recoverAndPostBankTopUp(key,target,product,request.reference,bankReads,bankRecoveryPort(db))
  return {state:r.state}
 }
 if(request.kind==='funding'){
  const row=await db.from('wallet_salary_funding').select('customer').eq('id',request.id).eq('customer',owner).maybeSingle()
  if(row.error||!row.data)throw Error('Recovery account unavailable')
  assertRecoveryOwner(owner,row.data.customer,'wallet')
  const r=await recoverClaimedFunding(directRecoveryPort(db,request.id),key,product,fundingReads)
  return {state:r.state}
 }
 const row=await db.from('wallet_payout_reservations').select('user_id').eq('id',request.id).eq('user_id',owner).maybeSingle()
 if(row.error||!row.data)throw Error('Recovery account unavailable')
 assertRecoveryOwner(owner,row.data.user_id,'wallet')
 const r=await recoverClaimedPayout(payoutRecoveryPort(db,request.id),key,product,payoutReads)
 return {state:r.state}
}

// One statement scan and at most one recovery of each kind per leased owner.
// Reuse the verified statement snapshot; each original receipt is still read.
// Unknown movement types or conflicting evidence are held, not synthesized.
export async function recoverWalletOwnerBatch(db:SupabaseClient,owner:string):Promise<'complete'|'held'>{
 const {key,product}=config()
 const target=await targetFor(db,owner)
 await verifyWalletProduct(key,product)
 const rows=await listWalletMovements(key,target)
 const known=new Set<string>()
 for(let i=0;i<rows.length;i+=100){
  const r=await db.from('wallet_movement_identity').select('movement_id').eq('owner_id',owner).in('movement_id',rows.slice(i,i+100).map(m=>m.id))
  if(r.error)throw Error('Movement registry unavailable')
  for(const m of r.data??[])known.add(m.movement_id)
 }
 const unknown=rows.filter(m=>!known.has(m.id))
 let held=unknown.length>0
 const cached=async()=>rows
 const topup=unknown.slice().reverse().find(m=>m.type==='TopUp'&&isReference(m.reference))
 if(topup&&topup.reference){
  const r=await recoverAndPostBankTopUp(key,target,product,topup.reference,{...bankReads,movements:cached},bankRecoveryPort(db))
  if(r.state!=='posted')held=true
 }
 const funding=await db.from('wallet_salary_funding').select('id').eq('customer',owner).in('state',['submitting','confirmed']).order('created_at').limit(1)
 if(funding.error)throw Error('Funding queue unavailable')
 if(funding.data?.[0]){
  const id=funding.data[0].id
  const e=await db.from('wallet_direct_credit_evidence').select('request_id').eq('request_id',id).maybeSingle()
  if(e.error)throw Error('Funding evidence unavailable')
  if(!e.data){
   const r=await recoverClaimedFunding(directRecoveryPort(db,id),key,product,{...fundingReads,movements:cached})
   if(r.state!=='posted')held=true
  }
 }
 const pending=await db.from('wallet_payout_reservations').select('id').eq('user_id',owner).in('state',['submitting','pending','processing']).order('claimed_at').limit(1)
 if(pending.error)throw Error('Payout queue unavailable')
 let operation=pending.data?.[0]?.id
 if(!operation){
  const reversal=unknown.slice().reverse().find(m=>m.type==='WithdrawalReversed'&&typeof m.reference==='string'&&/^wallet_payout_[a-f0-9-]{36}$/.test(m.reference))
  if(reversal?.reference){
   const r=await db.from('wallet_payout_reservations').select('id').eq('user_id',owner).eq('reference',reversal.reference).eq('state','succeeded').maybeSingle()
   if(r.error)throw Error('Reversal lookup unavailable')
   operation=r.data?.id
  }
 }
 if(operation){
  const r=await recoverClaimedPayout(payoutRecoveryPort(db,operation),key,product,{...payoutReads,movements:cached})
  if(r.state!=='settled'||r.status==='Pending'||r.status==='Processing')held=true
 }
 // Any initially unknown statement remains conservatively held until the next
 // observation confirms every movement has been registered.
 return held?'held':'complete'
}
