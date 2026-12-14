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
