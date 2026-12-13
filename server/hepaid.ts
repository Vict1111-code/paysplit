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

export async function transfer(key:string, reference:string, amount:number, to:Recipient, submit:boolean) {
  if (!key.startsWith('hp_test_sk_')) throw Error('Sandbox only')
  const url = 'https://hepaid-be-dev-14573850302.europe-west1.run.app/v1/transfers'
  const response = await fetch(submit ? url : url+'/'+encodeURIComponent(reference), {
    method:submit ? 'POST' : 'GET', redirect:'error', signal:AbortSignal.timeout(8000),
    headers:{ Authorization:'Bearer '+key, 'Content-Type':'application/json', 'Idempotency-Key':reference },
    body:submit ? JSON.stringify({ reference, amount, currency:'NGN', narration:reference.startsWith('admin_') ? 'PaySplit sandbox salary' : 'PaySplit salary allocation',
      recipient:{bankCode:to.bank_code, accountName:to.account_name, accountNumber:to.account_number} }) : undefined
  })
  if (!response.ok) throw Error('Check transfer status')
  const result = await response.json()
  if (result.success!==true) throw Error('Unknown transfer status')
  return confirmed(result.data,reference,amount,to)
}
