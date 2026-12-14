// Offline operator configuration gate; no provider calls or remote mutations.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const projectRef=v=>typeof v==='string'&&/^[a-z0-9]{20}$/.test(v)
const flags=['PAYSPLIT_ACCOUNTING_FENCE','PAYSPLIT_WALLET_ADMIN','PAYSPLIT_WALLET_ONBOARDING','PAYSPLIT_CUSTOM_KYC','PAYSPLIT_WALLET_RECOVERY','PAYSPLIT_WALLET_FUNDING','PAYSPLIT_WALLET_SUBMISSION','PAYSPLIT_WALLET_WORKER','PAYSPLIT_WALLET_AUTO_SAVINGS','PAYSPLIT_WALLET_MANUAL']
const present=v=>typeof v==='string'&&v.trim().length>0
export function checkSandboxRelease(env,nodeMajor){
 const failures=[],warnings=[]
 if(nodeMajor!==24)failures.push('unsupported_node_major')
 // Require explicit independent expected target and shared-project exclusion.
 const sandbox=env.PAYSPLIT_EXPECTED_SANDBOX_PROJECT_REF
 const shared=env.PAYSPLIT_SHARED_PROJECT_REF
 if(!projectRef(sandbox)||!projectRef(shared)||sandbox===shared)failures.push('isolated_project_ref_required')
 try{
  const u=new URL(env.VITE_SUPABASE_URL??'')
  if(u.protocol!=='https:'||u.hostname!==sandbox+'.supabase.co'||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)
   failures.push('supabase_url_target_mismatch')
 }catch{failures.push('supabase_url_invalid')}
 const pub=env.VITE_SUPABASE_PUBLISHABLE_KEY
 if(!present(pub)||!(pub.startsWith('sb_publishable_')||legacyRole(pub,'anon')))failures.push('publishable_key_invalid')
 const secret=env.SUPABASE_SECRET_KEY
 if(!present(secret)||!(secret.startsWith('sb_secret_')||legacyRole(secret,'service_role'))||secret===pub)failures.push('server_key_invalid')
 const key=env.HEPAID_SECRET_KEY
 if(!present(key)||!key.startsWith('hp_test_sk_')||key.length<=11)failures.push('hepaid_test_key_required')
 if(!uuid(env.HEPAID_PRODUCT_ID)||!uuid(env.HEPAID_ORGANIZATION_ID))failures.push('hepaid_pinned_identity_required')
 for(const flag of flags)if(env[flag]!==undefined&&env[flag]!=='false')failures.push('baseline_flag_not_disabled:'+flag)
 if(env.PAYSPLIT_WALLET_WORKER_BATCH!==undefined&&!/^[1-5]$/.test(env.PAYSPLIT_WALLET_WORKER_BATCH))failures.push('invalid_worker_batch')
 if(!present(env.CRON_SECRET)||env.CRON_SECRET.length<32)failures.push('cron_secret_required')
 if(!present(env.HEPAID_WEBHOOK_SECRET))warnings.push('signed_hepaid_callback_unconfigured')
 for(const name of ['DOJAH_APP_ID','DOJAH_SECRET_KEY','DOJAH_WIDGET_ID','DOJAH_WEBHOOK_SECRET','SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM_EMAIL'])if(!present(env[name]))warnings.push('integration_unconfigured:'+name)
 return {state:failures.length?'held':'offline_configuration_pass',failures,warnings}
}
function legacyRole(value,expected){
 try{
  const segments=value.split('.')
  return segments.length===3&&JSON.parse(Buffer.from(segments[1],'base64url').toString('utf8')).role===expected
 }catch{return false}
}
