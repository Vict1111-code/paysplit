// Runtime isolation guard for native sandbox onboarding. Never log configuration values.
import {ProviderError,type Config} from './providers.js'
const projectRef=(value:unknown):value is string=>typeof value==='string'&&/^[a-z0-9]{20}$/.test(value)
export function assertNativeSandboxTarget(env:Config){
 const sandbox=env.PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF,shared=env.PAYSPLIT_SHARED_PROJECT_REF
 const held=()=>{throw new ProviderError('NATIVE_SANDBOX_TARGET_HELD')}
 if(env.PAYSPLIT_SANDBOX_STAGE!=='onboarding'||!projectRef(sandbox)||!projectRef(shared)||sandbox===shared)held()
 // A public assessment can use a production URL only on the explicitly isolated test database.
 if(env.VERCEL_ENV!==undefined&&env.VERCEL_ENV!=='preview'&&!(env.VERCEL_ENV==='production'&&env.PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT==='true'))held()
 let target:URL
 try{target=new URL(env.VITE_SUPABASE_URL??'')}catch{return held()}
 if(target.origin!=='https://'+sandbox+'.supabase.co'||target.username||target.password||target.pathname!=='/'||target.search||target.hash)held()
 for(const flag of ['PAYSPLIT_ACCOUNTING_FENCE','PAYSPLIT_WALLET_ONBOARDING','PAYSPLIT_CUSTOM_KYC'])if(env[flag]!=='true')held()
 for(const flag of ['PAYSPLIT_WALLET_ADMIN','PAYSPLIT_WALLET_RECOVERY','PAYSPLIT_WALLET_FUNDING','PAYSPLIT_WALLET_SUBMISSION','PAYSPLIT_WALLET_WORKER','PAYSPLIT_WALLET_AUTO_SAVINGS','PAYSPLIT_WALLET_MANUAL','DOJAH_SANDBOX_ACCEPT_SIMULATED_BIOMETRICS'])if(env[flag]!==undefined&&env[flag]!=='false')held()
}
