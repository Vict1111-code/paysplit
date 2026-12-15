// Bounded retry for read-only account initialization. Never infer accounting
// mode from network errors or authentication failures.
export class AccountLoadError extends Error{
 readonly retryable:boolean
 constructor(retryable:boolean){super('Account unavailable');this.retryable=retryable}
}
export async function readAccountWithRetry<T>(read:()=>Promise<T>,wait:(ms:number)=>Promise<void>=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 for(let attempt=0;;attempt++){
  try{return await read()}catch(error){
   if(!(error instanceof AccountLoadError)||!error.retryable||attempt>=2)throw error
   await wait(attempt===0?400:1000)
  }
 }
}
export function retryableAccountStatus(status:number){return status===408||status===429||status>=500&&status<=599}
