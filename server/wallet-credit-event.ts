// Pure parser: only invoke after verifying the raw webhook signature.
// This candidate is not wired to any HTTP endpoint.
type RecordData=Record<string,unknown>
const obj=(v:unknown):v is RecordData=>typeof v==='object'&&v!==null&&!Array.isArray(v)
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=999999999999
export function parseBankWalletCredit(event:unknown) {
 if(!obj(event)||event.type!=='wallet.credited'||event.mode!=='Test'||!id(event.id)||!obj(event.data))
  throw Error('Invalid wallet event')
 const tx=event.data.transaction,w=event.data.wallet
 if(!obj(tx)||!obj(w)||!id(tx.id)||!id(w.id)||tx.walletId!==w.id||tx.mode!=='Test'||
  tx.status!=='Succeeded'||tx.currency!=='NGN'||tx.source!=='VirtualAccount'||
  tx.paymentMethod!=='BankTransfer'||tx.amountRefunded!==0||!money(tx.amountPaid)||tx.amountPaid===0||
  tx.amount!==tx.amountPaid||!money(tx.fee)||tx.fee>tx.amountPaid||
  (tx.feePaidBy!=='Recipient'&&tx.feePaidBy!=='Organization')||
  typeof tx.paidAt!=='string'||!Number.isFinite(Date.parse(tx.paidAt))||
  w.mode!=='Test'||w.status!=='Active'||w.currency!=='NGN'||!obj(w.customer)||
  !id(w.customer.externalId)||w.reference!=='salary_wallet_'+w.customer.externalId)
   throw Error('Unmatched wallet credit')
 // Linked wallet events are still real incoming credits; record evidence,
 // but never infer payout eligibility from the event snapshot.
 return {event:event.id,payment:tx.id,owner_id:w.customer.externalId,provider_wallet:w.id,
  reference:w.reference,gross:tx.amountPaid,fee:tx.fee,payer:tx.feePaidBy,paid:tx.paidAt}
}
