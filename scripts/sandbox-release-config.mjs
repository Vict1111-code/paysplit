// Offline operator configuration gate; no provider calls or remote mutations.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const projectRef=v=>typeof v==='string'&&/^[a-z0-9]{20}$/.test(v)
const flags=['PAYSPLIT_ACCOUNTING_FENCE','PAYSPLIT_WALLET_ADMIN','PAYSPLIT_WALLET_ONBOARDING','PAYSPLIT_CUSTOM_KYC','PAYSPLIT_WALLET_RECOVERY','PAYSPLIT_WALLET_FUNDING','PAYSPLIT_WALLET_SUBMISSION','PAYSPLIT_WALLET_WORKER','PAYSPLIT_WALLET_AUTO_SAVINGS','PAYSPLIT_WALLET_MANUAL']
const present=v=>typeof v==='string'&&v.trim().length>0
export function checkSandboxRelease(env,nodeMajor){
 const failures=[],warnings=[]
 const stage=env.PAYSPLIT_SANDBOX_STAGE??'baseline'
 const onboarding=stage==='onboarding'
 if(stage!=='baseline'&&!onboarding)failures.push('unsupported_sandbox_stage')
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
 const assessment=env.PAYSPLIT_PUBLIC_SANDBOX_ASSESSMENT==='true'
 if(assessment&&(env.VERCEL_ENV!=='production'||!onboarding))failures.push('public_assessment_target_required')
 const sim=env.PAYSPLIT_ASSESSMENT_SIMULATION
 if(sim!==undefined&&sim!=='false'&&!(sim==='true'&&assessment&&env.VERCEL_ENV==='production'&&onboarding))failures.push('assessment_simulation_target_required')
 const prep=env.PAYSPLIT_ASSESSMENT_FUNDING_PREPARATION
 if(prep!==undefined&&prep!=='false'&&!(prep==='true'&&assessment&&env.VERCEL_ENV==='production'&&onboarding))failures.push('assessment_funding_preparation_target_required')
 const secret=assessment?env.PAYSPLIT_SANDBOX_SERVER_KEY_PENDING:env.SUPABASE_SECRET_KEY
 if(!present(secret)||!(secret.startsWith('sb_secret_')||legacyRole(secret,'service_role'))||secret===pub)failures.push('server_key_invalid')
 const key=env.HEPAID_SECRET_KEY
 if(!present(key)||!key.startsWith('hp_test_sk_')||key.length<=11)failures.push('hepaid_test_key_required')
 if(!uuid(env.HEPAID_PRODUCT_ID)||!uuid(env.HEPAID_ORGANIZATION_ID))failures.push('hepaid_pinned_identity_required')
 const requiredOnboarding=new Set(['PAYSPLIT_ACCOUNTING_FENCE','PAYSPLIT_WALLET_ONBOARDING','PAYSPLIT_CUSTOM_KYC'])
 for(const flag of flags){
  if(onboarding&&requiredOnboarding.has(flag)){
   if(env[flag]!=='true')failures.push('onboarding_flag_required:'+flag)
  }else if(env[flag]!==undefined&&env[flag]!=='false')failures.push((onboarding?'onboarding_flag_not_disabled:':'baseline_flag_not_disabled:')+flag)
 }
 if(onboarding){
  if(env.DOJAH_BASE_URL!=='https://sandbox.dojah.io')failures.push('dojah_sandbox_endpoint_required')
  for(const name of ['DOJAH_APP_ID','DOJAH_SECRET_KEY'])if(!present(env[name]))failures.push('onboarding_credential_required:'+name)
  if(!secret?.startsWith('sb_secret_')||secret.length<='sb_secret_'.length)failures.push('onboarding_server_key_required')
  if(env.DOJAH_SANDBOX_ACCEPT_SIMULATED_BIOMETRICS!==undefined&&env.DOJAH_SANDBOX_ACCEPT_SIMULATED_BIOMETRICS!=='false')failures.push('simulated_biometrics_not_disabled')
 }
 if(env.PAYSPLIT_WALLET_WORKER_BATCH!==undefined&&!/^[1-5]$/.test(env.PAYSPLIT_WALLET_WORKER_BATCH))failures.push('invalid_worker_batch')
 if(!present(env.CRON_SECRET)||env.CRON_SECRET.length<32)failures.push('cron_secret_required')
 if(!present(env.HEPAID_WEBHOOK_SECRET))warnings.push('signed_hepaid_callback_unconfigured')
 for(const name of ['DOJAH_APP_ID','DOJAH_SECRET_KEY','DOJAH_WIDGET_ID','DOJAH_WEBHOOK_SECRET','SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM_EMAIL'])if(!present(env[name]))warnings.push('integration_unconfigured:'+name)
 return {state:failures.length?'held':'offline_configuration_pass',stage:stage==='baseline'||onboarding?stage:'invalid',failures,warnings}
}
function legacyRole(value,expected){
 try{
  const segments=value.split('.')
  return segments.length===3&&JSON.parse(Buffer.from(segments[1],'base64url').toString('utf8')).role===expected
 }catch{return false}
}
