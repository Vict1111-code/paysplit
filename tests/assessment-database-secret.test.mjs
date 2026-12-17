import test from 'node:test'
import assert from 'node:assert/strict'
import {databaseSecret,serverSecret} from '../server/providers.ts'
const ref='abcdefghijklmnopqrst',shared='bcdefghijklmnopqrstu'
const legacy={SUPABASE_SECRET_KEY:'sb_secret_original_fixture'}
const prod={...legacy,VERCEL_ENV:'production',PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'true',PAYSPLIT_SANDBOX_STAGE:'onboarding',PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF:ref,PAYSPLIT_SHARED_PROJECT_REF:shared,VITE_SUPABASE_URL:'https://'+ref+'.supabase.co',PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:'sb_secret_new_fixture'}
test('production selects the new sensitive credential without exposing or falling back to legacy',()=>{
 assert.equal(serverSecret(prod),prod.PAYSPLIT_SANDBOX_SERVER_KEY_PENDING)
 assert.equal(databaseSecret(legacy),legacy.SUPABASE_SECRET_KEY)
 assert.equal(databaseSecret({...prod,PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT:'false'}),legacy.SUPABASE_SECRET_KEY)
 for(const patch of [{PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:undefined},{VERCEL_ENV:'preview'},{PAYSPLIT_SANDBOX_STAGE:undefined},{VITE_SUPABASE_URL:'https://'+shared+'.supabase.co'},{PAYSPLIT_SHARED_PROJECT_REF:ref}])assert.throws(()=>databaseSecret({...prod,...patch}))
})
