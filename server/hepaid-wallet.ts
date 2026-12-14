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

export type ProductIdentity={productId:string,organizationId:string}
export async function verifyWalletProduct(key:string,expected:ProductIdentity) {
 testKey(key)
 if(!validId(expected.productId)||!validId(expected.organizationId))throw Error('Expected product required')
 const data=await call(key,'/product','wallet_read')
 if(!object(data)||data.mode!=='Test'||data.keyKind!=='Secret'||data.productId!==expected.productId||
    data.organizationId!==expected.organizationId)throw Error('Unmatched sandbox product')
 return expected
}
const movementTypes=['TopUp','Withdrawal','WithdrawalReturned','WithdrawalReversed','Adjustment','Credit',
 'MoveIn','MoveOut','Payment','PaymentRefund','TransferIn','TransferOut','PersonCredit','WalletCredit'] as const
type MovementType=typeof movementTypes[number]
export type WalletMovement={id:string,type:MovementType,amount:number,fee:number,balanceAfter:number,reference:string|null,createdAt:string}
function timestamp(v:unknown):v is string {
 return typeof v==='string'&&Number.isFinite(Date.parse(v))&&/(Z|[+-]\d{2}:\d{2})$/.test(v)
}
export function parseWalletMovement(data:unknown):WalletMovement {
 if(!object(data)||!validId(data.id)||typeof data.type!=='string'||
 !movementTypes.includes(data.type as MovementType)||typeof data.amount!=='number'||!Number.isSafeInteger(data.amount)||
 !nonnegative(data.fee)||!nonnegative(data.balanceAfter)||!timestamp(data.createdAt)||
 !(data.reference===null||typeof data.reference==='string'&&/^[A-Za-z0-9_.:-]{1,100}$/.test(data.reference)))
 throw Error('Invalid statement movement')
 const type=data.type as MovementType
 if((['TopUp','Credit','WithdrawalReturned','WithdrawalReversed'].includes(type)&&data.amount<=0)||
 (type==='Withdrawal'&&(data.amount>=0||data.fee>=-data.amount))||
 (type==='Credit'&&data.fee!==0))throw Error('Invalid statement direction or fee')
 // Sender, description and metadata are not needed for reconciliation.
 return {id:data.id,type,amount:data.amount,fee:data.fee,balanceAfter:data.balanceAfter,reference:data.reference,createdAt:data.createdAt}
}
async function readWalletPages<T extends {id:string,createdAt:string}>(key:string,path:string,parse:(v:unknown)=>T) {
 const pageSize=100,limit=50
 let expectedTotal:number|undefined
 const all:T[]=[],seen=new Set<string>()
 for(let page=1;page<=limit;page++){
  const data=await call(key,path+(path.includes('?')?'&':'?')+'page='+page+'&pageSize='+pageSize,'wallet_read')
  if(!object(data)||data.page!==page||data.pageSize!==pageSize||!nonnegative(data.totalCount)||
  data.totalCount>limit*pageSize||!Array.isArray(data.items))throw Error('Invalid statement page')
  if(expectedTotal===undefined)expectedTotal=data.totalCount
  if(expectedTotal!==data.totalCount||data.items.length!==Math.min(pageSize,Math.max(0,expectedTotal-all.length)))
    throw Error('Changing or incomplete history')
  for(const raw of data.items){
   const row=parse(raw)
   if(seen.has(row.id)||all.length&&Date.parse(row.createdAt)>Date.parse(all[all.length-1].createdAt))
    throw Error('Duplicate or unordered history')
   seen.add(row.id);all.push(row)
  }
  if(all.length===expectedTotal)return all
 }
 throw Error('History limit exceeded')
}
// BalanceAfter is documented as post-movement balance. Check adjacency using
// signed amounts, without assuming it equals available or available+inTransit.
export function checkMovementChain(rows:readonly WalletMovement[]){
 for(let i=0;i+1<rows.length;i++){
  if(BigInt(rows[i+1].balanceAfter)+BigInt(rows[i].amount)!==BigInt(rows[i].balanceAfter))
   throw Error('Broken statement balance chain')
 }
}
export async function listWalletMovements(key:string,target:WalletTarget){
 const before=await readWallet(key,target)
 const path='/wallets/'+encodeURIComponent(reference(target.reference))+'/transactions'
 const first=await readWalletPages(key,path,parseWalletMovement)
 checkMovementChain(first)
 const second=await readWalletPages(key,path,parseWalletMovement)
 checkMovementChain(second)
 if(JSON.stringify(first)!==JSON.stringify(second))throw Error('Statement changed during read')
 const after=await readWallet(key,target)
 if(before.available!==after.available||before.inTransit!==after.inTransit)throw Error('Wallet balance changed during statement read')
 // Two matching reads reduce offset-pagination races; not absolute proof of
 // statement completeness, opening balance, or permission to initiate payments.
 return first
}
export async function recoverWalletCredit(key:string,target:WalletTarget,request:WalletCreditRequest){
 testKey(key);checkRequest(request)
 await readWallet(key,target)
 const data=await call(key,'/wallet-credits/'+encodeURIComponent(reference(request.reference)),'wallet_credit')
 return parseWalletCredit(data,target,request)
}
export type WalletCreditHistoryEntry={id:string,reference:string,wallet:string,sourceWallet:string|null,batchReference:string|null,amount:number,createdAt:string}
export async function listWalletCredits(key:string,target:WalletTarget){
 await readWallet(key,target)
 return readWalletPages(key,'/wallet-credits?wallet='+encodeURIComponent(reference(target.reference)),(data):WalletCreditHistoryEntry=>{
  if(!object(data)||!validId(data.id)||typeof data.reference!=='string'||data.wallet!==target.reference||
   data.currency!=='NGN'||!nonnegative(data.amount)||data.amount===0||!timestamp(data.createdAt)||
   !(data.sourceWallet===null||typeof data.sourceWallet==='string')||
   !(data.batchReference===null||typeof data.batchReference==='string'))throw Error('Invalid wallet credit history')
  return {id:data.id,reference:reference(data.reference),wallet:target.reference,sourceWallet:data.sourceWallet,
   batchReference:data.batchReference,amount:data.amount,createdAt:data.createdAt}
 })
}
// The list endpoint is product-wide; do not return other wallets' recipients
// or persist their metadata. Reconcile individual operations by exact GET.
export async function listWalletTransferReferences(key:string,target:WalletTarget){
 await readWallet(key,target)
 const rows=await readWalletPages(key,'/transfers',data=>{
  if(!object(data)||!validId(data.id)||typeof data.reference!=='string'||!timestamp(data.createdAt)||
   data.mode!=='Test'||data.currency!=='NGN'||!(data.sourceWallet===null||typeof data.sourceWallet==='string')||
   !['Pending','Processing','Succeeded','Failed','Reversed'].includes(String(data.status))||
   !nonnegative(data.amount)||!nonnegative(data.fee))throw Error('Invalid transfer history')
  return {id:data.id,reference:reference(data.reference),createdAt:data.createdAt,sourceWallet:data.sourceWallet,
    status:String(data.status),amount:data.amount,fee:data.fee}
 })
 return rows.filter(r=>r.sourceWallet===target.reference)
}
// Direct credit receipt states the received amount (no fee); require a matching
// statement Credit entry, never an unrelated balance increase or movement ID.
export function matchDirectWalletCredit(rows:readonly WalletMovement[],receipt:ReturnType<typeof parseWalletCredit>){
 const matches=rows.filter(r=>r.reference===receipt.reference)
 if(matches.length!==1||matches[0].type!=='Credit'||matches[0].amount!==receipt.amount_kobo||matches[0].fee!==0)
  throw Error('Direct credit movement unconfirmed')
 return {payment:receipt.payment,movement:matches[0].id,reference:receipt.reference,net_kobo:receipt.amount_kobo,fee_kobo:0}
}
// Only statement-backed reversal evidence releases principal. A returned
// withdrawal is a failure refund, not a bank reversal; never conflate them.
export function matchWalletReversal(rows:readonly WalletMovement[],request:WalletPayoutRequest,actualFee:number){
 if(!nonnegative(actualFee)||!nonnegative(request.amount)||request.amount===0)throw Error('Invalid reversal request')
 const matches=rows.filter(r=>r.reference===request.reference)
 const withdrawal=matches.filter(r=>r.type==='Withdrawal'),reversal=matches.filter(r=>r.type==='WithdrawalReversed')
 if(matches.length!==2||withdrawal.length!==1||reversal.length!==1||
 BigInt(withdrawal[0].amount)!==-(BigInt(request.amount)+BigInt(actualFee))||withdrawal[0].fee!==actualFee||
 reversal[0].amount!==request.amount||Date.parse(reversal[0].createdAt)<Date.parse(withdrawal[0].createdAt))
 throw Error('Unmatched reversal statement')
 return {withdrawal:withdrawal[0].id,reversal:reversal[0].id,retainedFee:actualFee}
}

// The provider returns its last recorded transaction, not a new gateway check.
// Only normalized fields required by the bank recovery matcher leave this call.
export async function readWalletBankTransaction(key:string,transactionReference:string){
 const data=await call(key,'/transactions/'+encodeURIComponent(reference(transactionReference)),'wallet_read')
 if(!object(data)||data.reference!==transactionReference)throw Error('Unmatched transaction reference')
 const {id,reference:ref,mode,status,amount,currency,amountPaid,amountRefunded,fee,feePaidBy,paidAt,productId,organizationId,source,paymentMethod,virtualAccountId,walletId}=data
 return {id,reference:ref,mode,status,amount,currency,amountPaid,amountRefunded,fee,feePaidBy,paidAt,productId,organizationId,source,paymentMethod,virtualAccountId,walletId}
}

 // Recover the original immutable reference; never create a second wallet.
export async function recoverProvisionedWallet(key:string,owner:WalletOwner,method:WalletIdentity['method']){
 return parseProvisionedWallet(await call(key,'/wallets/'+encodeURIComponent(walletReference(owner)),'wallet_read'),owner,method)
}
