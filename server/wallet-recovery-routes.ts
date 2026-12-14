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
