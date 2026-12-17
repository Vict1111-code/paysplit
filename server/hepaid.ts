import {requireSandboxFinancialExecution} from './sandbox-financial-hold.js'
import { createHmac, timingSafeEqual } from 'node:crypto'

export function signed(raw: Uint8Array, header: string, secret: string, now = Date.now()) {
  const match = /^t=(\d+),\s*v1=([a-f0-9]{64})$/.exec(header)
  if (!match || !secret.startsWith('whsec_') || Math.abs(now/1000 - Number(match[1])) > 300) return false
  const expected = createHmac('sha256',secret).update(match[1]+'.').update(raw).digest()
  return timingSafeEqual(expected,Buffer.from(match[2],'hex'))
}

type Credit = {
  transaction?: { id:string, status:string, mode:string, currency:string, source:string,
    virtualAccountId:string, amountPaid:number, amount:number, amountRefunded:number, paidAt:string }
  virtualAccount?: { id:string, status:string, currency:string, mode:string }
}

export function credit(event:string, payload:Credit) {
  const tx = payload?.transaction
  const account = payload?.virtualAccount
  if (!tx?.id || !event || !account?.id || tx.source!=='VirtualAccount' ||
    tx.status!=='Succeeded' || tx.currency!=='NGN' || tx.mode!=='Test' ||
    account.status!=='Active' || account.currency!=='NGN' || account.mode!=='Test' ||
    account.id!==tx.virtualAccountId || !Number.isSafeInteger(tx.amount) || tx.amount<=0 ||
    tx.amountPaid!==tx.amount || tx.amountRefunded!==0 || !Number.isFinite(Date.parse(tx.paidAt)))
    throw Error('Unexpected credit')
  return { event,payment:tx.id,account:account.id,amount_kobo:tx.amount,paid:tx.paidAt }
}

export type Recipient = { bank_code:string, account_number:string, account_name:string }
type Transfer = { mode:string, currency:string, amount:number, reference:string, status:string,
  recipient?: { bankCode:string, accountNumber:string } }

export function confirmed(result:Transfer, reference:string, amount:number, to:Recipient) {
  if (result?.mode!=='Test' || result.currency!=='NGN' || result.amount!==amount ||
      result.reference!==reference || result.recipient?.accountNumber!==to.account_number ||
      result.recipient?.bankCode!==to.bank_code) throw Error('Unmatched transfer')
  return ['Succeeded','Failed','Reversed'].includes(result.status) ? result.status.toLowerCase() : null
}

// Log only stable application references, fixed outcomes and HTTP status.
// Do not log provider messages, response bodies, identity data or credentials.
export function paymentDiagnostic(reference:string,stage:string,outcome:string,httpStatus?:number) {
  console.info(JSON.stringify({event:'hepaid_diagnostic',reference,stage,outcome,httpStatus}))
}

export async function resolvePayinRecipient(key:string, reference:string, to:Recipient) {
  if (!key.startsWith('hp_test_sk_')) throw Error('Sandbox only')
  const query = new URLSearchParams({currency:'NGN',bankCode:to.bank_code,accountNumber:to.account_number})
  let response:Response
  try {
    response=await fetch('https://hepaid-be-dev-14573850302.europe-west1.run.app/v1/banks/resolve?'+query,{
      headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(8000)
    })
  } catch {
    paymentDiagnostic(reference,'recipient_lookup','network_error')
    return null
  }
  if (!response.ok) {
    paymentDiagnostic(reference,'recipient_lookup','http_error',response.status)
    return null
  }
  const result=await response.json().catch(()=>null)
  const account=result?.data
  if (result?.success!==true) {
    paymentDiagnostic(reference,'recipient_lookup','provider_rejected',response.status)
    return null
  }
  if (account?.bankCode!==to.bank_code || account?.accountNumber!==to.account_number ||
      typeof account?.accountName!=='string' || !account.accountName.trim()) {
    paymentDiagnostic(reference,'recipient_lookup','unmatched_recipient',response.status)
    return null
  }
  paymentDiagnostic(reference,'recipient_lookup','matched',response.status)
  return account.accountName as string
}

export async function transfer(key:string, reference:string, amount:number, to:Recipient, submit:boolean) {
  if(submit)requireSandboxFinancialExecution()
  if (!key.startsWith('hp_test_sk_')) throw Error('Sandbox only')
  const url = 'https://hepaid-be-dev-14573850302.europe-west1.run.app/v1/transfers'
  const stage=submit?'transfer_submit':'transfer_lookup'
  let response:Response
  try {
    response = await fetch(submit ? url : url+'/'+encodeURIComponent(reference), {
      method:submit ? 'POST' : 'GET', redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{ Authorization:'Bearer '+key, 'Content-Type':'application/json', 'Idempotency-Key':reference },
      body:submit ? JSON.stringify({ reference, amount, currency:'NGN', narration:reference.startsWith('admin_') ? 'PaySplit sandbox salary' : 'PaySplit salary allocation',
        recipient:{bankCode:to.bank_code, accountName:to.account_name, accountNumber:to.account_number} }) : undefined
    })
  } catch {
    paymentDiagnostic(reference,stage,'network_error')
    throw Error('Check transfer status')
  }
  if (!response.ok) {
    paymentDiagnostic(reference,stage,response.status===404 && !submit?'reference_not_found':'http_error',response.status)
    throw Error('Check transfer status')
  }
  const result=await response.json().catch(()=>null)
  if (result?.success!==true) {
    paymentDiagnostic(reference,stage,'provider_rejected',response.status)
    throw Error('Unknown transfer status')
  }
  let outcome:string|null
  try { outcome=confirmed(result.data,reference,amount,to) }
  catch {
    paymentDiagnostic(reference,stage,'unmatched_transfer',response.status)
    throw Error('Unmatched transfer')
  }
  paymentDiagnostic(reference,stage,outcome??'nonterminal',response.status)
  return outcome
}

// Fetch only the dedicated account created for this customer. The account UUID
// comes from our verified onboarding record, never from the browser.
export async function listCredits(key:string, userId:string, accountId:string) {
  if (!key.startsWith('hp_test_sk_') || !userId || !accountId) throw Error('Missing test account')
  const base = 'https://hepaid-be-dev-14573850302.europe-west1.run.app/v1/virtual-accounts/'
  const reference = encodeURIComponent('salary_'+userId)
  const verified = new Map<string,ReturnType<typeof credit>>()
  const virtualAccount = {id:accountId,status:'Active',mode:'Test',currency:'NGN'}
  const signal = AbortSignal.timeout(12000)
  for (let page=1; ;page++) {
    const res = await fetch(base+reference+'/transactions?page='+page+'&pageSize=100',{
      headers:{Authorization:'Bearer '+key},redirect:'error',cache:'no-store',signal
    })
    if (!res.ok) throw Error('Cannot read account history')
    const result=await res.json()
    const data=result.data
    if (result.success!==true || !Array.isArray(data?.items) || data.page!==page ||
        !Number.isSafeInteger(data.totalCount) || data.totalCount<0 ||
        !Number.isInteger(data.pageSize) || data.pageSize<1 || data.pageSize>100)
      throw Error('Unexpected credit page')
    for (const tx of data.items) {
      if (tx.status!=='Succeeded' || tx.amountRefunded>0) continue
      // Polls use the provider transaction ID as a stable event ID. The
      // database also deduplicates by payment ID across polls and webhooks.
      const args=credit(tx.id,{transaction:tx,virtualAccount})
      verified.set(args.payment,args)
    }
    if (page*data.pageSize>=data.totalCount) break
    if (!data.items.length) throw Error('Incomplete history')
  }
  return [...verified.values()].sort((a,b)=>Date.parse(a.paid)-Date.parse(b.paid) ||
    a.payment.localeCompare(b.payment))
}
