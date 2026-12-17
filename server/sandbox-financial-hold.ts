import {assertNativeSandboxTarget} from './native-sandbox-target.js'
// An explicit sandbox stage is an execution hold, not a financial authorization.
// Every hosted Vercel build is assessment-only; unset is allowed only in local isolated tests.
export function sandboxFinancialHold(env:Record<string,string|undefined>=process.env){
 return env.PAYSPLIT_SANDBOX_STAGE!==undefined||env.VERCEL_ENV!==undefined||env.VERCEL==='1'
}
const readActions=new Set(['accounting','wallet-analytics','wallet-split-history','wallet-salary-account','wallet-beneficiaries','wallet-savings','wallet-statement','wallet-history'])
const readAdminActions=new Set(['overview','customer','settings','audit','wallet_overview'])
export function sandboxPaymentAllowed(action:unknown,env:Record<string,string|undefined>=process.env){
 return !sandboxFinancialHold(env)||(typeof action==='string'&&readActions.has(action))
}
const preparationActions=new Set(['wallet_review','wallet_prepare','wallet_cancel'])
// Narrow opt-in for immutable request preparation, not provider or ledger execution.
// The general financial hold remains active, including for wallet_submit.
export function assessmentFundingPreparationAllowed(action:unknown,env:Record<string,string|undefined>){
 if(typeof action!=='string'||!preparationActions.has(action)||env.PAYSPLIT_ASSESSMENT_FUNDING_PREPARATION!=='true'||env.VERCEL_ENV!=='production'||env.PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT!=='true'||!env.HEPAID_SECRET_KEY?.startsWith('hp_test_sk_')||env.HEPAID_SECRET_KEY.length<=11)return false
 try{assertNativeSandboxTarget(env);return true}catch{return false}
}
export function sandboxAdminAllowed(action:unknown,env:Record<string,string|undefined>=process.env){
 return !sandboxFinancialHold(env)||(typeof action==='string'&&readAdminActions.has(action))||assessmentFundingPreparationAllowed(action,env)
}
export function requireSandboxFinancialExecution(env:Record<string,string|undefined>=process.env){
 if(sandboxFinancialHold(env))throw Error('Sandbox financial execution held')
}
