export type Month={cycle:string,net:bigint,saved:bigint,sent:bigint,fees:bigint}
export type Item={id:string,label:string,kind:string,date:string,state:string,amount:bigint,direction:string}
export type Wallet={id:string,name:string,category:string,balance:bigint,target:bigint|null}
export type Home={balance:bigint,reserved:bigint,savings:bigint,payday:number|null,months:Month[],wallets:Wallet[],activity:Item[],notices:string[],rules:number,accounts:{bank:string,accountName:string,accountNumber:string}[]}
export function kobo(v:unknown){
 if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)return BigInt(v)
 if(typeof v==='string'&&/^\d{1,30}$/.test(v))return BigInt(v)
 throw Error('Invalid amount')
}
export function cycles(now=new Date()){
 const t=new Date(now.getTime()+3600000)
 return Array.from({length:6},(_,i)=>new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()-5+i,1)).toISOString().slice(0,10))
}
export function legacyMonths(periods:string[],credits:{id:string,cycle:string,amount:number|string}[],allocations:{credit_id:string,kind:string,state:string,requested:number|string}[]){
 const months=new Map(periods.map(cycle=>[cycle,{cycle,net:0n,saved:0n,sent:0n,fees:0n}]))
 const ids=new Map<string,Month>()
 for(const c of credits){const m=months.get(c.cycle);if(!m||ids.has(c.id))throw Error('Invalid credit');m.net+=kobo(c.amount);ids.set(c.id,m)}
 for(const a of allocations){const m=ids.get(a.credit_id);if(!m)throw Error('Invalid allocation');if(a.state==='succeeded'){if(a.kind==='wallet')m.saved+=kobo(a.requested);else if(a.kind==='beneficiary')m.sent+=kobo(a.requested);else throw Error('Invalid destination')}}
 for(const m of months.values())if(m.saved+m.sent>m.net)throw Error('Invalid total')
 return [...months.values()]
}
