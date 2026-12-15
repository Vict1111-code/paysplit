// Read-only view of already-posted wallet journal entries, never a payment instruction.
export const HISTORY_LIMIT=100
export type HistoryKind='salary'|'deposit_fee'|'saving'|'payout'|'payout_fee'|'reversal'|'fee_return'
export type HistoryEntry={reference:string,postedAt:string,kind:HistoryKind,direction:'credit'|'debit',amountKobo:string,simulation?:boolean,destination?:string}
export type WalletHistory={rows:HistoryEntry[],truncated:boolean,simulation?:boolean}
export const historyLabels:Record<HistoryKind,string>={
 salary:'Salary credit',deposit_fee:'Deposit fee',saving:'Savings allocation',payout:'Bank payout',
 payout_fee:'Transfer fee',reversal:'Payout reversal',fee_return:'Transfer fee return'
}
const types:Record<string,{kind:HistoryKind,debit:string,credit:string}>={
 deposit:{kind:'salary',debit:'clearing',credit:'salary'},
 'deposit-fee':{kind:'deposit_fee',debit:'salary',credit:'fee'},
 saving:{kind:'saving',debit:'salary',credit:'wallet'},
 payout:{kind:'payout',debit:'salary',credit:'clearing'},
 'payout-fee':{kind:'payout_fee',debit:'salary',credit:'fee'},
 'payout-return':{kind:'reversal',debit:'clearing',credit:'salary'},
 'payout-fee-return':{kind:'fee_return',debit:'fee',credit:'salary'}
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function validateWalletPostings(input:unknown,owner:string,max:number):HistoryEntry[]{
 if(!uuid.test(owner)||!Array.isArray(input)||input.length>max)throw Error('Invalid history')
 const seen=new Set<string>()
 const rows=input.map((r:unknown):HistoryEntry=>{
  if(!r||typeof r!=='object'||Array.isArray(r))throw Error('Invalid posting')
  const row=r as Record<string,unknown>
  if(row.user_id!==owner||typeof row.reference!=='string'||seen.has(row.reference)||
   typeof row.posted_at!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(row.posted_at)||!Number.isFinite(Date.parse(row.posted_at))||
   typeof row.amount_kobo!=='number'||!Number.isSafeInteger(row.amount_kobo)||row.amount_kobo<1||row.amount_kobo>999999999999)
   throw Error('Invalid posting')
  const [prefix,...ids]=row.reference.split(':')
  const type=Object.hasOwn(types,prefix)?types[prefix]:undefined
  if(!type||ids.length!==(prefix==='saving'?2:1)||!ids.every(id=>uuid.test(id))||
   row.debit!==type.debit||row.credit!==type.credit)throw Error('Unsupported posting')
  seen.add(row.reference)
  return {reference:row.reference,postedAt:row.posted_at,kind:type.kind,direction:type.credit==='salary'?'credit':'debit',
   amountKobo:String(row.amount_kobo)}
 })
 return rows
}
export function projectWalletHistory(input:unknown,owner:string):WalletHistory{
 const rows=validateWalletPostings(input,owner,HISTORY_LIMIT+1)
 return {rows:rows.slice(0,HISTORY_LIMIT),truncated:rows.length>HISTORY_LIMIT}
}
