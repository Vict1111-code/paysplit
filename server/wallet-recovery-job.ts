// Pure lease runner, one owner per invocation; no payment submission.
export type Lease={owner:string,token:string}
export type Outcome='complete'|'held'|'error'
export type RecoveryJobPort={
 claim:()=>Promise<Lease|null>,
 run:(owner:string)=>Promise<Outcome>,
 finish:(lease:Lease,outcome:Outcome)=>Promise<boolean>
}
export async function runRecoveryJob(port:RecoveryJobPort){
 const lease=await port.claim()
 if(!lease)return {state:'idle' as const}
 let outcome:Outcome='error'
 try{outcome=await port.run(lease.owner)}catch{/* report error, never resubmit */}
 if(!await port.finish(lease,outcome))return {state:'lease_lost' as const}
 return {state:outcome}
}
export function workerEnabled(value:string|undefined){
 if(value===undefined||value==='false')return false
 if(value==='true')return true
 throw Error('Invalid recovery worker configuration')
}

// One owner, one recovery pass and at most one savings allocation attempt.
// A recovery hold/error never enters allocation. SQL remains authoritative.
export async function runRecoveryAndSavings(owner:string,enabled:boolean,port:{
 recover:(owner:string)=>Promise<'complete'|'held'>,
 allocate:(owner:string)=>Promise<{state:string}>
}):Promise<Outcome>{
 const recovery=await port.recover(owner)
 if(recovery!=='complete'||!enabled)return recovery
 const result=await port.allocate(owner)
 if(['idle','executed','already_allocated','no_rules','no_credit'].includes(result.state))return 'complete'
 if(['held','beneficiary_held'].includes(result.state))return 'held'
 return 'error'
}
