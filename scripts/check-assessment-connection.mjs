// Read-only production build gate. Do not emit credentials, records, or provider responses.
import {checkSandboxRelease} from './sandbox-release-config.mjs'
import {createClient} from '@supabase/supabase-js'
const env=process.env
try{
 if(checkSandboxRelease(env,Number(process.versions.node.split('.')[0])).state!=='offline_configuration_pass'||env.PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT!=='true')throw Error('configuration')
 const url=env.VITE_SUPABASE_URL
 const key=env.PAYSPLIT_SANDBOX_SERVER_KEY_PENDING
 const pub=env.VITE_SUPABASE_PUBLISHABLE_KEY
 const options={auth:{persistSession:false,autoRefreshToken:false}}
 const db=createClient(url,key,options)
 // HEAD only: verifies the new server key can read the expected isolated schema.
 const r=await db.from('wallet_onboarding_intents').select('user_id',{head:true}).limit(0)
 if(r.error)throw Error('server_key_or_schema')
 const a=await fetch(url+'/auth/v1/settings',{headers:{apikey:pub},redirect:'error',signal:AbortSignal.timeout(10000)})
 if(!a.ok)throw Error('publishable_key')
 await a.body?.cancel()
 console.log('Assessment database connection passed (read-only)')
}catch{console.error('Assessment database connection held');process.exitCode=1}
