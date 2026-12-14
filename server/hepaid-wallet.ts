// Isolated provider adapter. No application route calls this module yet.
const BASE = 'https://hepaid-be-dev-14573850302.europe-west1.run.app/v1'
type RecordData = Record<string, unknown>
function object(v: unknown): v is RecordData {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
function reference(v: string) {
  if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(v)) throw Error('Invalid provider reference')
  return v
}
function testKey(key: string) {
  if (!key.startsWith('hp_test_sk_') || key.length <= 11) throw Error('Sandbox only')
}
function nonnegative(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}
function validId(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
}
export class WalletProviderError extends Error {
  readonly stage: 'wallet_read' | 'wallet_credit' | 'wallet_provision' | 'wallet_payout' | 'recipient_read'
  readonly httpStatus?: number
  constructor(stage: 'wallet_read' | 'wallet_credit' | 'wallet_provision' | 'wallet_payout' | 'recipient_read', httpStatus?: number) {
    super(stage === 'wallet_credit' ? 'Credit outcome unconfirmed; reconcile original reference' : stage === 'wallet_provision' ? 'Wallet provisioning unconfirmed; reconcile original reference' : stage === 'wallet_payout' ? 'Payout outcome unconfirmed; reconcile original reference' : stage === 'recipient_read' ? 'Recipient unavailable' : 'Wallet unavailable')
    this.stage = stage
    this.httpStatus = httpStatus
  }
}
async function call(key: string, path: string, stage: 'wallet_read' | 'wallet_credit' | 'wallet_provision' | 'wallet_payout' | 'recipient_read', body?: object, idem?: string): Promise<unknown> {
  testKey(key)
  try {
    const headers: Record<string,string> = { Authorization: 'Bearer '+key, 'Content-Type':'application/json' }
    if (idem) headers['Idempotency-Key'] = idem
    const response = await fetch(BASE+path, {method: body ? 'POST':'GET', headers,
      body:body?JSON.stringify(body):undefined, redirect:'error', cache:'no-store',
      signal:AbortSignal.timeout(10000)})
    if (!response.ok) throw new WalletProviderError(stage,response.status)
    const result: unknown = await response.json()
    if (!object(result) || result.success !== true || result.error !== null || !object(result.data))
      throw new WalletProviderError(stage,response.status)
    return result.data
  } catch (error) {
    if (error instanceof WalletProviderError) throw error
    throw new WalletProviderError(stage)
  }
}
export type WalletTarget = { reference: string, id: string, customerId: string }
export function parseWallet(data: unknown, target: WalletTarget) {
  if (!object(data) || !validId(target.id) || !target.customerId ||
      data.id !== target.id || data.reference !== target.reference || data.mode !== 'Test' ||
      data.status !== 'Active' || data.currency !== 'NGN' || !object(data.customer) ||
      data.customer.externalId !== target.customerId || data.link !== null ||
      !object(data.balance) || !nonnegative(data.balance.available) || !nonnegative(data.balance.inTransit))
    throw new WalletProviderError('wallet_read')
  return {id:target.id, reference:target.reference, available:data.balance.available, inTransit:data.balance.inTransit}
}
export async function readWallet(key: string, target: WalletTarget) {
  return parseWallet(await call(key,'/wallets/'+encodeURIComponent(reference(target.reference)),'wallet_read'),target)
}
export type WalletCreditRequest = { reference: string, amount: number, narration: string }
function checkRequest(request: WalletCreditRequest) {
  reference(request.reference)
  if (!nonnegative(request.amount) || request.amount === 0 ||
      typeof request.narration !== 'string' || !request.narration.trim() || request.narration.length > 100)
    throw Error('Invalid wallet credit request')
}
export function parseWalletCredit(data: unknown, target: WalletTarget, request: WalletCreditRequest) {
  checkRequest(request)
  if (!object(data) || !validId(data.id) || data.reference !== request.reference ||
      data.wallet !== target.reference || data.sourceWallet !== null || data.batchReference !== null ||
      data.amount !== request.amount || data.currency !== 'NGN' || data.narration !== request.narration ||
      typeof data.createdAt !== 'string' || !Number.isFinite(Date.parse(data.createdAt)))
    throw new WalletProviderError('wallet_credit')
  // The observed credit envelope has no mode/status field. Test-only key and
  // the preceding matching wallet GET establish the environment.
  return { payment: data.id, reference:request.reference, wallet:target.reference,
    amount_kobo:request.amount, paid:data.createdAt }
}
// Caller MUST persist the immutable request and target before invoking.
// A repeated invocation is allowed only with exactly the same request/target.
// Never generate a new reference after an uncertain result.
export async function creditWallet(key: string, target: WalletTarget, request: WalletCreditRequest) {
  testKey(key)
  checkRequest(request)
  await readWallet(key,target)
  const data = await call(key,'/wallets/'+encodeURIComponent(target.reference)+'/credits','wallet_credit',
    {reference:request.reference,amount:request.amount,narration:request.narration},request.reference)
  return parseWalletCredit(data,target,request)
}

export type WalletIdentity = { method:'bvn'|'nin', number:string, name:string }
export type WalletOwner = { customerId:string, email:string }
function walletReference(owner:WalletOwner) {
  if (!validId(owner.customerId) || typeof owner.email!=='string' ||
      !/^[^@\s]+@[^@\s]+$/.test(owner.email) || owner.email.length>254)
    throw Error('Invalid wallet owner')
  return 'salary_wallet_'+owner.customerId
}
export function parseProvisionedWallet(data:unknown,owner:WalletOwner,method:WalletIdentity['method']) {
  const ref=walletReference(owner)
  if (!object(data) || !validId(data.id)) throw new WalletProviderError('wallet_provision')
  const target={id:data.id,reference:ref,customerId:owner.customerId}
  const balances=parseWallet(data,target)
  // Staging is not migration: an existing funded wallet requires separate reconciliation.
  if (balances.available!==0 || balances.inTransit!==0 || !object(data.fundingAccount) ||
      data.fundingAccount.identityType !== (method==='bvn'?'Bvn':'Nin') ||
      !Array.isArray(data.fundingAccount.accounts) || !data.fundingAccount.accounts.length)
    throw new WalletProviderError('wallet_provision')
  const accounts=data.fundingAccount.accounts.map((bank:unknown)=>{
    if (!object(bank) || typeof bank.bankCode!=='string' || !bank.bankCode.trim() ||
        typeof bank.bankName!=='string' || !bank.bankName.trim() ||
        typeof bank.accountNumber!=='string' || !/^\d{10}$/.test(bank.accountNumber) ||
        typeof bank.accountName!=='string' || !bank.accountName.trim())
      throw new WalletProviderError('wallet_provision')
    return {bank_code:bank.bankCode,bank:bank.bankName,account_number:bank.accountNumber,account_name:bank.accountName}
  })
  if (new Set(accounts.map(a=>a.bank_code+':'+a.account_number)).size!==accounts.length)
    throw new WalletProviderError('wallet_provision')
  // A funding-account UUID is not part of the documented wallet response.
  // Keep the provider wallet ID, reference and bank coordinates separately.
  return {wallet_id:target.id,wallet_reference:ref,customer_id:owner.customerId,accounts}
}
// Server-only: identity must come from an authoritative KYC result for owner.
// Do not log or persist raw identity numbers. No phone: no HePaid app linking.
export async function provisionWallet(key:string,owner:WalletOwner,identity:WalletIdentity) {
  testKey(key)
  const ref=walletReference(owner)
  if (!['bvn','nin'].includes(identity.method) || typeof identity.number!=='string' ||
      !/^\d{11}$/.test(identity.number) || typeof identity.name!=='string' ||
      !identity.name.trim() || identity.name.length>200) throw Error('Invalid verified identity')
  const data=await call(key,'/wallets','wallet_provision',{
    reference:ref,currency:'NGN',
    customer:{externalId:owner.customerId,email:owner.email,name:identity.name},
    identity:{type:identity.method==='bvn'?'Bvn':'Nin',number:identity.number}
  },ref)
  return parseProvisionedWallet(data,owner,identity.method)
}

export type WalletPayoutRequest = {
 reference:string, amount:number, narration:string, recipient:{bankCode:string,accountNumber:string,accountName:string},
 reservedFee:number
}
function checkPayout(target:WalletTarget,request:WalletPayoutRequest) {
 reference(request.reference)
 reference(target.reference)
 if(!validId(target.id)||!validId(target.customerId)||target.reference!=='salary_wallet_'+target.customerId||
   !nonnegative(request.amount)||request.amount<100||request.amount>10000000000||
   !nonnegative(request.reservedFee)||!Number.isSafeInteger(request.amount+request.reservedFee)||
   typeof request.narration!=='string'||!request.narration.trim()||request.narration.length>100||
   typeof request.recipient?.bankCode!=='string'||!request.recipient.bankCode.trim()||request.recipient.bankCode.length>20||
   typeof request.recipient.accountNumber!=='string'||!/^\d{10}$/.test(request.recipient.accountNumber)||
   typeof request.recipient.accountName!=='string'||!request.recipient.accountName.trim()||request.recipient.accountName.length>200)
  throw Error('Invalid wallet payout request')
}
export function parseWalletPayout(data:unknown,target:WalletTarget,request:WalletPayoutRequest) {
 checkPayout(target,request)
 if(!object(data)||!validId(data.id)||data.reference!==request.reference||
    data.sourceWallet!==target.reference||data.batchReference!==null||data.mode!=='Test'||data.currency!=='NGN'||
    data.amount!==request.amount||!nonnegative(data.fee)||
    !Number.isSafeInteger(request.amount+data.fee)||data.narration!==request.narration||
    !object(data.recipient)||data.recipient.bankCode!==request.recipient.bankCode||
    data.recipient.accountNumber!==request.recipient.accountNumber||data.recipient.accountName!==request.recipient.accountName||
    typeof data.createdAt!=='string'||!Number.isFinite(Date.parse(data.createdAt)))
  throw new WalletProviderError('wallet_payout')
 const status=data.status
 if(status!=='Pending'&&status!=='Processing'&&status!=='Succeeded'&&status!=='Failed'&&status!=='Reversed')
  throw new WalletProviderError('wallet_payout')
 // A fee above the local reservation is still real provider evidence. Return
 // it as a reconciliation exception, not a fabricated failure or refund.
 return {payment:data.id,reference:request.reference,sourceWallet:target.reference,
  amount:request.amount,fee:data.fee,status,feeExceedsReservation:data.fee>request.reservedFee}
}
// reservedFee must come from a reviewed, authoritative fee policy and a
// durable reservation. It is NOT a provider-side maximum-fee parameter.
// Caller must claim the immutable operation exactly once before submission.
// No automatic retries; an uncertain result must be reconciled by GET.
export async function submitWalletPayout(key:string,target:WalletTarget,request:WalletPayoutRequest) {
 testKey(key)
 checkPayout(target,request)
 const wallet=await readWallet(key,target)
 if(wallet.available<request.amount+request.reservedFee) throw Error('Insufficient provider wallet balance')
 const query=new URLSearchParams({currency:'NGN',bankCode:request.recipient.bankCode,accountNumber:request.recipient.accountNumber})
 const recipient=await call(key,'/banks/resolve?'+query,'recipient_read')
 if(!object(recipient)||recipient.bankCode!==request.recipient.bankCode||
   recipient.accountNumber!==request.recipient.accountNumber||recipient.accountName!==request.recipient.accountName)
  throw new WalletProviderError('recipient_read')
 const data=await call(key,'/transfers','wallet_payout',{
  reference:request.reference,amount:request.amount,currency:'NGN',narration:request.narration,
  recipient:request.recipient,sourceWallet:target.reference
 },request.reference)
 return parseWalletPayout(data,target,request)
}
export async function reconcileWalletPayout(key:string,target:WalletTarget,request:WalletPayoutRequest) {
 testKey(key)
 checkPayout(target,request)
 // Reconciliation must remain available even if the wallet later becomes
 // linked or closed, so do not require a new active-wallet preflight.
 return parseWalletPayout(await call(key,'/transfers/'+encodeURIComponent(request.reference),'wallet_payout'),target,request)
}
