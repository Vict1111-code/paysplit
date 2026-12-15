export type ManualLine={destination:string,priority:number,requested:number,available:number,state:'wallet'|'beneficiary'|'skipped',reason:string|null}
export type ManualReview={state:'ready',revision:string,payment:string,gross:number,net:number,remaining:number,lines:ManualLine[],canExecute:boolean}|{state:'disabled'|'held'|'no_credit'|'no_rules'|'beneficiary_held'}
const integer=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)
export function manualReview(owner:string,s:unknown):ManualReview{
 if(!record(s))return {state:'held'}
 if(s.state==='no_credit'||s.state==='no_rules'||s.state==='beneficiary_held'||s.state==='held')return {state:s.state}
 if(s.state!=='ready'||s.owner!==owner||s.blocked!==false||!uuid(s.manual_payment)||typeof s.revision!=='string'||!/^[a-f0-9]{64}$/.test(s.revision)||!record(s.manual_plan))return {state:'held'}
 const p=s.manual_plan
 if(p.payment!==s.manual_payment||!integer(p.gross)||!integer(p.net)||!integer(p.remaining)||p.net>p.gross||!Array.isArray(p.lines)||p.lines.length>200)return {state:'held'}
 const lines:ManualLine[]=[]
 let allocated=0n
 let remaining=BigInt(p.net)
 for(const l of p.lines){
  if(!record(l)||l.kind!=='wallet'||!['wallet','skipped'].includes(String(l.state))||typeof l.label!=='string'||!integer(l.priority)||l.priority<1||l.priority>10||!integer(l.requested)||l.feeReserved!==0||(l.reason!==null&&typeof l.reason!=='string'))return {state:'held'}
  // Existing snapshots may omit available; derive the same amount from the
  // original immutable net and prior planned debits, never today's balance.
  if(l.available!==undefined&&(!integer(l.available)||BigInt(l.available)!==remaining))return {state:'held'}
  const available=Number(remaining)
  if(l.state==='wallet'){
   if(l.requested===0||BigInt(l.requested)>remaining)return {state:'held'}
   allocated+=BigInt(l.requested);remaining-=BigInt(l.requested)
  }else if(l.reason==='insufficient'&&BigInt(l.requested)<=remaining)return {state:'held'}
  lines.push({destination:l.label,priority:l.priority,requested:l.requested,available,state:l.state as ManualLine['state'],reason:l.reason as string|null})
 }
 if(allocated+BigInt(p.remaining)!==BigInt(p.net))return {state:'held'}
 return {state:'ready',revision:s.revision,payment:s.manual_payment,gross:p.gross,net:p.net,remaining:p.remaining,lines,canExecute:allocated>0n}
}
export type SplitHistoryRow={payment:string,cycle:string,intent:'manual'|'automatic',createdAt:string,source:'bank'|'admin',gross:number,net:number,plannedRemainder:number,lines:{destination:string,priority:number,requested:number,available?:number|null,feeReserved?:number|null,state:string,reason:string|null}[]}
