// An explicit sandbox stage is an execution hold, not a financial authorization.
// Unset preserves the existing shared deployment behavior; malformed stages hold.
export function sandboxFinancialHold(env:Record<string,string|undefined>=process.env){
 return env.PAYSPLIT_SANDBOX_STAGE!==undefined
}
const readActions=new Set(['accounting','wallet-analytics','wallet-split-history','wallet-salary-account','wallet-beneficiaries','wallet-savings','wallet-statement','wallet-history'])
const readAdminActions=new Set(['overview','customer','settings','audit','wallet_overview'])
export function sandboxPaymentAllowed(action:unknown,env:Record<string,string|undefined>=process.env){
 return !sandboxFinancialHold(env)||(typeof action==='string'&&readActions.has(action))
}
export function sandboxAdminAllowed(action:unknown,env:Record<string,string|undefined>=process.env){
 return !sandboxFinancialHold(env)||(typeof action==='string'&&readAdminActions.has(action))
}
export function requireSandboxFinancialExecution(env:Record<string,string|undefined>=process.env){
 if(sandboxFinancialHold(env))throw Error('Sandbox financial execution held')
}
