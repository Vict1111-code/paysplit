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

// Sequential admission bound; never abandon an in-flight financial recovery.
export function workerBatchLimit(value:string|undefined){
 if(value===undefined)return 1
 if(!/^[1-5]$/.test(value))throw Error('Invalid recovery batch limit')
 return Number(value)
}
export async function runRecoveryBatch(port:RecoveryJobPort,limit:number,now:()=>number=()=>performance.now(),admissionMs=20000){
 if(!Number.isInteger(limit)||limit<1||limit>5||!Number.isFinite(admissionMs)||admissionMs<=0)throw Error('Invalid recovery batch bounds')
 const start=now(),counts={complete:0,held:0,error:0,lease_lost:0}
 let stop:'limit'|'idle'|'budget'|'error'|'lease_lost'='limit'
 const seen=new Set<string>()
 const guarded:RecoveryJobPort={...port,async claim(){
  const lease=await port.claim()
  if(lease&&seen.has(lease.owner))throw Error('Repeated owner lease')
  if(lease)seen.add(lease.owner)
  return lease
 }}
 for(let i=0;i<limit;i++){
  if(now()-start>=admissionMs){stop='budget';break}
  let result:Awaited<ReturnType<typeof runRecoveryJob>>
  try{result=await runRecoveryJob(guarded)}catch{counts.error++;stop='error';break}
  if(result.state==='idle'){stop='idle';break}
  counts[result.state]++
  if(result.state==='error'||result.state==='lease_lost'){stop=result.state;break}
 }
 const state=counts.lease_lost?'lease_lost':counts.error?'error':counts.held?'held':counts.complete?'complete':'idle'
 return {state,counts,stop,elapsed_ms:Math.max(0,Math.round(now()-start))}
}
