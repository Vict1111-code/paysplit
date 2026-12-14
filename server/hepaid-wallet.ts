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
  readonly stage: 'wallet_read' | 'wallet_credit'
  readonly httpStatus?: number
  constructor(stage: 'wallet_read' | 'wallet_credit', httpStatus?: number) {
    super(stage === 'wallet_credit' ? 'Credit outcome unconfirmed; reconcile original reference' : 'Wallet unavailable')
    this.stage = stage
    this.httpStatus = httpStatus
  }
}
async function call(key: string, path: string, stage: 'wallet_read' | 'wallet_credit', body?: object, idem?: string): Promise<unknown> {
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
