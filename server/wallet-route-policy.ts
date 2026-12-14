// Pure policy for the gated wallet recovery routes. No provider writes.
import type {ProductIdentity} from './hepaid-wallet.js'
import type {parseBankWalletCredit} from './wallet-credit-event.js'
import type {BankTopUpEvidence} from './wallet-bank-recovery.js'
export const isUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
export const isReference=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,100}$/.test(v)
export function recoveryConfiguration(env:Record<string,string|undefined>):{key:string,product:ProductIdentity}|null{
 if(env.PAYSPLIT_WALLET_RECOVERY===undefined||env.PAYSPLIT_WALLET_RECOVERY==='false')return null
 if(env.PAYSPLIT_WALLET_RECOVERY!=='true'||env.PAYSPLIT_ACCOUNTING_FENCE!=='true'||
 !env.HEPAID_SECRET_KEY?.startsWith('hp_test_sk_')||env.HEPAID_SECRET_KEY.length<=11||
 !isUuid(env.HEPAID_PRODUCT_ID)||!isUuid(env.HEPAID_ORGANIZATION_ID))throw Error('Invalid wallet recovery configuration')
 return {key:env.HEPAID_SECRET_KEY,product:{productId:env.HEPAID_PRODUCT_ID,organizationId:env.HEPAID_ORGANIZATION_ID}}
}
export type RecoveryRequest={kind:'bank',reference:string}|{kind:'funding',id:string}|{kind:'payout',id:string}
export function recoveryRequest(body:unknown):RecoveryRequest{
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid recovery request')
 const b=body as Record<string,unknown>
 if(b.kind==='bank'&&isReference(b.reference))return {kind:'bank' as const,reference:b.reference}
 if((b.kind==='funding'||b.kind==='payout')&&isUuid(b.id))return {kind:b.kind,id:b.id}
 throw Error('Invalid recovery request')
}
export function matchSignedCredit(args:ReturnType<typeof parseBankWalletCredit>,e:BankTopUpEvidence){
 if(args.payment!==e.payment||args.owner_id!==e.owner_id||args.provider_wallet!==e.provider_wallet||
 args.reference!==e.wallet_reference||args.gross!==e.gross||args.fee!==e.fee||args.payer!==e.payer||
 !Number.isFinite(Date.parse(args.paid))||Date.parse(args.paid)!==Date.parse(e.paid))
 throw Error('Signed event disagrees with provider evidence')
}
export async function persistMatchedCredit(args:ReturnType<typeof parseBankWalletCredit>,e:BankTopUpEvidence,
 port:{capture:()=>Promise<string>,post:()=>Promise<string>}){
 matchSignedCredit(args,e)
 // Capture the authentic event first. If posting fails, retain inbox evidence;
 // the retry must use the same event/payment, never invent a second payment.
 if(await port.capture()!==e.payment)throw Error('Event capture mismatch')
 if(await port.post()!==e.payment)throw Error('Posting mismatch')
 return e.payment
}
export function assertRecoveryOwner(owner:string,actual:unknown,mode:unknown){
 if(!isUuid(owner)||actual!==owner||mode!=='wallet')throw Error('Recovery account unavailable')
}
