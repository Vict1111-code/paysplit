export type WalletAdminRule={id:string,name:string,destination:string,kind:'fixed'|'percentage',destination_kind:'wallet'|'beneficiary',amount:number,priority:number}
export type WalletAdminReview={state:'review_only',customer:string,wallet_id:string,wallet_reference:string,review_revision:string,
 banks:{bank:string,bank_code:string,suffix:string}[],funding_enabled:false,submission_enabled?:boolean,funding_cycle:string,
 funding_request:null|{id:string,amount:number,state:'ready'|'submitting'|'confirmed',posted:boolean,can_cancel:boolean,can_submit?:boolean,cycle:string},rules:WalletAdminRule[]}
export type WalletAdminView=WalletAdminReview|{state:'disabled'|'held'}
export type WalletPrepare={id:string,wallet:string,revision:string,amount:number}
export type WalletSubmit={id:string,wallet:string,revision:string,amount:number,cycle:string,confirm:true}
export type WalletCancellationReason='stale_review'|'admin_withdrawal'
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
export function walletAdminInput(operation:unknown,target:unknown,payload:unknown){
 if(!uuid(target))throw Error('Invalid customer')
 if(operation==='wallet_review')return {operation,owner:target} as const
 if(operation==='wallet_submit'){
  if(!record(payload)||!uuid(payload.id)||!uuid(payload.wallet)||typeof payload.revision!=='string'||!/^[0-9a-f]{64}$/.test(payload.revision)||
   typeof payload.amount!=='number'||!Number.isSafeInteger(payload.amount)||payload.amount<1||payload.amount>999999999999||
   typeof payload.cycle!=='string'||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(payload.cycle)||payload.confirm!==true)throw Error('Invalid submission confirmation')
  const submission:WalletSubmit={id:payload.id,wallet:payload.wallet,revision:payload.revision,amount:payload.amount,cycle:payload.cycle,confirm:true}
  return {operation,owner:target,submission} as const
 }
 if(operation==='wallet_cancel'){
  if(!record(payload)||!uuid(payload.id)||(payload.reason!=='stale_review'&&payload.reason!=='admin_withdrawal'))throw Error('Invalid cancellation')
  return {operation,owner:target,cancellation:{id:payload.id,reason:payload.reason}} as const
 }
 if(operation!=='wallet_prepare'||!record(payload)||!uuid(payload.id)||!uuid(payload.wallet)||
 typeof payload.revision!=='string'||!/^[0-9a-f]{64}$/.test(payload.revision)||typeof payload.amount!=='number'||
 !Number.isSafeInteger(payload.amount)||payload.amount<1||payload.amount>999999999999)
 throw Error('Invalid funding preparation')
 return {operation,owner:target,request:{id:payload.id,wallet:payload.wallet,revision:payload.revision,amount:payload.amount}} as const
}
export function walletAdminEnabled(env:Record<string,string|undefined>){
 if(env.PAYSPLIT_WALLET_ADMIN===undefined||env.PAYSPLIT_WALLET_ADMIN==='false')return false
 if(env.PAYSPLIT_WALLET_ADMIN!=='true'||env.PAYSPLIT_ACCOUNTING_FENCE!=='true')throw Error('Invalid wallet admin configuration')
 return true
}
export function walletAdminMessage(f:WalletAdminReview['funding_request']){
 if(!f)return 'No recorded funding request.'
 if(f.posted)return 'Statement verified and salary posted.'
 if(f.state==='confirmed')return 'Provider receipt recorded; salary posting requires reconciliation.'
 if(f.state==='submitting')return 'Submission unresolved; do not retry or create a replacement.'
 return 'Prepared only. No funds have moved.'
}
