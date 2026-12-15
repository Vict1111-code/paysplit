// CI-only cross-layer acceptance. Real PostgreSQL RPCs; simulated provider.
// No network, production credentials, actual Supabase endpoint, or browser.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {runRecoveryAndSavings} from '../../server/wallet-recovery-job.ts'
import {createAdminHandler} from '../../server/admin-http.ts'
import {submitReconciledFunding,reconciledFundingPort} from '../../server/wallet-reconciled-funding.ts'
import {recoverClaimedFunding,directRecoveryPort} from '../../server/wallet-direct-recovery.ts'
import {matchDirectWalletCredit} from '../../server/hepaid-wallet.ts'
import {allocateVerifiedSavings,savingsAllocationPort} from '../../server/wallet-savings-allocation.ts'

assert.equal(process.env.CI,'true','CI only')
assert.equal(process.env.PAYSPLIT_ISOLATED_LIFECYCLE,'true','Explicit isolated test flag required')
assert.equal(process.env.PGDATABASE,'paysplit_ci')
assert.equal(process.env.PGHOST,'127.0.0.1')
globalThis.fetch=async()=>{throw Error('Network requests forbidden in lifecycle test')}
const id=n=>'af000000-0000-4000-8000-'+String(n).padStart(12,'0')
const owner=id(1),actor=id(2),other=id(3),session=id(4),otherSession=id(5),wallet=id(6),requestId=id(8),payment=id(9),movementId=id(10)
const target={id:wallet,customerId:owner,reference:'salary_wallet_'+owner}
const product={productId:id(11),organizationId:id(12)}
const env={PAYSPLIT_WALLET_SUBMISSION:'true',PAYSPLIT_WALLET_ADMIN:'true',PAYSPLIT_ACCOUNTING_FENCE:'true',PAYSPLIT_WALLET_RECOVERY:'true',PAYSPLIT_WALLET_FUNDING:'true',PAYSPLIT_WALLET_AUTO_SAVINGS:'true',HEPAID_SECRET_KEY:'hp_test_sk_fixture',HEPAID_PRODUCT_ID:product.productId,HEPAID_ORGANIZATION_ID:product.organizationId}
const sql=statement=>execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-c',statement],{encoding:'utf8'}).trim()
const literal=v=>v===null?'NULL':typeof v==='number'&&Number.isSafeInteger(v)?String(v):"'"+(typeof v==='string'?v:JSON.stringify(v)).replaceAll("'","''")+"'"
const roleSql=statement=>sql('set role service_role; '+statement)
assert.equal(sql('select current_database()'),'paysplit_ci')
// The historical PG15 suite leaves other synthetic wallet owners. Measure
// the lifecycle contribution to global totals instead of assuming empty DB.
const baseline=JSON.parse(roleSql("select jsonb_build_object('owners', (select count(*) from public.wallet_accounting_modes where mode='wallet'), 'net', (select coalesce(sum(p.net_kobo),0)::text from public.wallet_posted_credits p join public.wallet_accounting_modes m using(user_id) where m.mode='wallet'), 'salary', (select coalesce(sum(case when j.credit='salary' then j.amount_kobo else -j.amount_kobo end),0)::text from public.wallet_candidate_journal j join public.wallet_accounting_modes m using(user_id) where m.mode='wallet'), 'savings', (select coalesce(sum(case when j.credit='wallet' then j.amount_kobo when j.debit='wallet' then -j.amount_kobo else 0 end),0)::text from public.wallet_candidate_journal j join public.wallet_accounting_modes m using(user_id) where m.mode='wallet'), 'reserved',(select coalesce(sum(p.amount::numeric+p.fee_budget),0)::text from public.wallet_payout_reservations p join public.wallet_accounting_modes m using(user_id) where m.mode='wallet' and p.state in ('reserved','submitting','pending','processing')), 'posted',(select count(*) from public.wallet_salary_funding f join public.wallet_accounting_modes m on m.user_id=f.customer where m.mode='wallet' and public.wallet_funding_is_posted(f.id)))::text"))
execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-f','supabase/tests/wallet_lifecycle_fixture.sql'],{stdio:'ignore'})
const allowed=new Set(['review_wallet_funding','prepare_reviewed_wallet_funding','wallet_funding_submission_snapshot','claim_reconciled_wallet_funding','confirm_wallet_funding','recover_and_post_wallet_credit','wallet_savings_allocation_snapshot','allocate_reconciled_wallet_savings'])
const db={
 async rpc(name,args){
  assert.ok(allowed.has(name))
  assert.ok(Object.keys(args).every(k=>/^[a-z_]+$/.test(k)))
  const inputs=Object.entries(args).map(([k,v])=>k+'=>'+literal(v)).join(',')
  try{
   const raw=roleSql('select coalesce(to_jsonb(public.'+name+'('+inputs+'))::text,\'null\')')
   return {data:JSON.parse(raw),error:null}
  }catch(e){throw Error('Fixture RPC failed: '+name,{cause:e})}
 },
 from(table){
  assert.equal(table,'wallet_salary_funding')
  return {select(columns){
   assert.equal(columns,'id,customer,wallet_id,wallet_reference,reference,amount,narration,state,provider_payment')
   return {eq(key,value){assert.equal(key,'id');assert.equal(value,requestId);return {async maybeSingle(){
    const raw=roleSql('select row_to_json(f)::text from (select '+columns+' from public.wallet_salary_funding where id='+literal(requestId)+') f')
    return {data:raw?JSON.parse(raw):null,error:null}
   }}}}
  }}
 }
}
const old={...process.env}
Object.assign(process.env,env)
try{
 // Real HTTP Request/Response handler with a simulated token verifier.
 const token=(a,s)=>'fixture.'+Buffer.from(JSON.stringify({sub:a,session_id:s})).toString('base64url')+'.fixture'
 const accepted=new Map([[token(other,otherSession),other],[token(actor,session),actor],[token(owner,session),owner],[token(actor,id(99)),actor]])
 const handler=createAdminHandler({
  env:()=>({...env,VITE_SUPABASE_URL:'https://fixture.invalid',SUPABASE_SECRET_KEY:'fixture'}),
  client:()=>({...db,auth:{async getUser(t){const a=accepted.get(t);return {data:{user:a?{id:a,email_confirmed_at:'verified'}:null},error:a?null:Error('invalid token')}}}}),
  async submitFunding(db,a,s,u,q,e){
   const port=reconciledFundingPort(db,a,s,u,q.id)
   return submitReconciledFunding({...port,async snapshot(){
    const snap=await port.snapshot()
    return snap&&snap.wallet_id===q.wallet&&snap.amount===q.amount&&snap.revision===q.revision&&snap.cycle===q.cycle?snap:null
   }},u,q.id,e,provider)
  },
  async checkPayin(){throw Error('Legacy provider action forbidden')},
  async syncAccount(){throw Error('Legacy sync forbidden')}
 })
 const admin=async(op,payload={},a=actor,s=session)=>{
  const response=await handler.fetch(new Request('https://fixture.invalid/api/admin',{method:'POST',
   headers:{Authorization:'Bearer '+token(a,s),'Content-Type':'application/json'},body:JSON.stringify({operation:op,target:owner,payload})}))
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  return {status:response.status,body:await response.json()}
 }
 assert.equal((await admin('wallet_review',{},owner,session)).status,403)
 assert.equal((await admin('wallet_review',{},actor,id(99))).status,403)
 const view=(await admin('wallet_review')).body
 assert.equal(view.state,'review_only')
 assert.equal(view.customer,owner)
 assert.equal(view.banks[0].suffix,'0091')
 assert.equal(view.funding_request,null)
 const draft={id:requestId,wallet,revision:view.review_revision,amount:100000}
 assert.equal((await admin('wallet_prepare',{...draft,revision:'0'.repeat(64)})).status,409)
 assert.equal((await admin('wallet_prepare',draft)).body.state,'ready')
 assert.equal((await admin('wallet_prepare',draft)).body.replay,true)
 assert.equal((await admin('wallet_prepare',{...draft,amount:100001})).status,409)
 assert.equal((await admin('wallet_review')).body.funding_request.state,'ready')
 let providerWrites=0
 const paid=new Date().toISOString()
 const receipt={payment,reference:'salary_credit_'+requestId,wallet:target.reference,amount_kobo:100000,paid}
 const movement={id:movementId,type:'Credit',reference:receipt.reference,amount:100000,fee:0,balanceAfter:100000,createdAt:paid}
 const provider={async verify(){return product},async balance(){return {available:0,inTransit:0}},async movements(){return []},async credit(key,t,r){
  assert.equal(key,env.HEPAID_SECRET_KEY);assert.deepEqual(t,target);assert.equal(r.reference,receipt.reference);assert.equal(r.amount,100000)
  providerWrites++
  throw Error('Simulated provider applied credit but response was lost')
 }}
 const confirmation={...draft,cycle:view.funding_cycle,confirm:true}
 assert.equal((await admin('wallet_submit',confirmation,other,otherSession)).status,409)
 assert.equal((await admin('wallet_submit',{...confirmation,amount:100001})).status,409)
 assert.equal(providerWrites,0)
 const sent=await admin('wallet_submit',confirmation)
 assert.equal(sent.status,202);assert.equal(sent.body.state,'unconfirmed')
 assert.equal((await admin('wallet_submit',confirmation)).status,409)
 assert.equal(providerWrites,1)
 assert.equal((await admin('wallet_review')).body.funding_request.state,'submitting')
 assert.equal(roleSql('select count(*) from public.wallet_candidate_journal where user_id='+literal(owner)),'0')
 const recovery={async verify(){return product},async recover(){return receipt},async movements(){return [movement]},match:matchDirectWalletCredit}
 const port=directRecoveryPort(db,requestId)
 assert.equal((await recoverClaimedFunding(port,env.HEPAID_SECRET_KEY,product,{...recovery,async movements(){return []}})).state,'reconciliation_required')
 assert.equal((await admin('wallet_review')).body.funding_request.posted,false)
 assert.equal((await recoverClaimedFunding(port,env.HEPAID_SECRET_KEY,product,recovery)).state,'posted')
 assert.equal((await recoverClaimedFunding(port,env.HEPAID_SECRET_KEY,product,recovery)).state,'posted')
 const depositNotice='deposit:wallet:'+payment
 assert.equal(roleSql('select count(*) from public.notifications where user_id='+literal(owner)+' and id='+literal(depositNotice)+' and email_state=\'queued\''),'1')
 assert.equal(roleSql('select count(*) from public.notifications where user_id='+literal(owner)),'1')
 sql('update public.profiles set split_emails=false where user_id='+literal(owner))
 const posted=(await admin('wallet_review')).body.funding_request
 assert.equal(posted.state,'confirmed');assert.equal(posted.posted,true)
 const reads={async verify(){return product},async balance(){return {available:100000,inTransit:0}},async movements(){return [movement]}}

 // Exercise manual execution inside a rolled-back transaction, preserving
 // the existing automatic lifecycle test. Exact same provider evidence.
 sql(`begin; set local role service_role; do $manual_test$ declare u uuid:='${owner}'; s jsonb; h jsonb;
 begin
 s:=public.wallet_manual_split_snapshot(u);
 if s->>'state' is distinct from 'ready' then raise exception 'Manual review unavailable'; end if;
 if public.wallet_manual_split_snapshot('${other}') is not null then raise exception 'Cross-owner manual snapshot'; end if;
 if public.execute_reconciled_wallet_manual(u,s||'{"revision":"stale"}',clock_timestamp(),100000,0,s->'movements')->>'state' is distinct from 'held' then raise exception 'Stale manual review accepted'; end if;
 if public.execute_reconciled_wallet_manual(u,s,clock_timestamp(),100000,0,'[]')->>'state' is distinct from 'held' then raise exception 'Missing evidence accepted'; end if;
 if public.execute_reconciled_wallet_manual(u,s,clock_timestamp(),100000,0,s->'movements')->>'state' is distinct from 'executed' then raise exception 'Manual allocation failed'; end if;
 if public.execute_reconciled_wallet_manual(u,s,clock_timestamp(),100000,0,s->'movements')->>'state' is distinct from 'held' then raise exception 'Duplicate manual allocation'; end if;
 h:=public.wallet_split_history(u);
 if jsonb_array_length(h)<>1 or h->0->>'intent' is distinct from 'manual' or h->0->'lines'->0->>'available' is distinct from h->0->>'net' or h->0->'lines'->0->>'state' is distinct from 'saved' then raise exception 'Manual history mismatch'; end if;
 if public.wallet_savings_worker_candidate(u)->>'state' is distinct from 'idle' then raise exception 'Automatic candidate remained eligible'; end if;
 end $manual_test$; rollback;`)
 const allocation=savingsAllocationPort(db,owner)
 assert.equal((await allocateVerifiedSavings(allocation,target,env,{...reads,async movements(){return []}})).state,'held')
 assert.equal(JSON.parse(roleSql('select public.wallet_savings_worker_candidate('+literal(owner)+')::text')).state,'eligible')
 let allocationAttempts=0
 const job={async recover(o){assert.equal(o,owner);return 'complete'},async allocate(o){
  assert.equal(o,owner);allocationAttempts++;return allocateVerifiedSavings(allocation,target,env,reads)
 }}
 assert.equal(await runRecoveryAndSavings(owner,false,job),'complete')
 assert.equal(await runRecoveryAndSavings(owner,true,{...job,async recover(){return 'held'}}),'held')
 assert.equal(allocationAttempts,0)
 assert.equal(await runRecoveryAndSavings(owner,true,job),'complete')
 assert.equal(allocationAttempts,1)
 assert.equal(JSON.parse(roleSql('select public.wallet_savings_worker_candidate('+literal(owner)+')::text')).state,'idle')
 assert.equal((await allocateVerifiedSavings(allocation,target,env,reads)).state,'already_allocated')
 const summary=JSON.parse(roleSql('select public.accounting_balance_summary('+literal(owner)+')::text'))
 assert.deepEqual({salary:summary.salary_kobo,savings:summary.savings_kobo,reserved:summary.reserved_kobo,spendable:summary.spendable_kobo},{salary:'75000',savings:'25000',reserved:'0',spendable:'75000'})
 assert.equal(roleSql('select count(*) from public.wallet_candidate_journal where user_id='+literal(owner)),'2')
 assert.equal(roleSql('select count(*) from public.wallet_split_runs where user_id='+literal(owner)),'1')
 assert.equal(roleSql('select count(*) from public.wallet_payout_reservations where user_id='+literal(owner)),'0')
 assert.equal(providerWrites,1)
 const analytics=JSON.parse(roleSql('select public.wallet_dashboard_analytics('+literal(owner)+')::text'))
 assert.equal(analytics.months.length,6)
 assert.deepEqual(analytics.months.at(-1),{cycle:analytics.cycle,payments:1,gross:'100000',net:'100000',saved:'25000',sent:'0',fees:'0',rules:1,settled:1,skipped:0})
 assert.equal(analytics.balances.spendable_kobo,'75000')
 const walletReport=JSON.parse(roleSql('select public.wallet_admin_overview('+literal(actor)+','+literal(session)+')::text'))
 assert.equal(walletReport.state,'available')
 assert.deepEqual([walletReport.owners,BigInt(walletReport.net_received),BigInt(walletReport.spendable),BigInt(walletReport.savings),BigInt(walletReport.reserved)],[baseline.owners+1,BigInt(baseline.net)+100000n,BigInt(baseline.salary)-BigInt(baseline.reserved)+75000n,BigInt(baseline.savings)+25000n,BigInt(baseline.reserved)])
 assert.equal(walletReport.funding.posted,baseline.posted+1)
 const reportRow=walletReport.recent_funding.find(r=>r.id===requestId)
 assert.ok(reportRow)
 assert.equal(reportRow.posted,true)
 assert.equal(reportRow.wallet_reference,undefined)
 assert.equal(JSON.parse(roleSql('select public.wallet_admin_overview('+literal(owner)+','+literal(session)+')::text')).state,'denied')
 assert.equal(JSON.parse(roleSql('select public.wallet_admin_overview('+literal(actor)+','+literal(otherSession)+')::text')).state,'denied')
 const doneNotice='done:wallet:'+payment
 assert.equal(roleSql('select count(*) from public.notifications where user_id='+literal(owner)+' and id='+literal(doneNotice)+' and email_state=\'suppressed\''),'1')
 assert.equal(roleSql('select count(*) from public.notifications where user_id='+literal(owner)),'2')
 assert.equal(sql("set role authenticated; select set_config('request.jwt.claim.sub',"+literal(other)+",false); select count(*) from public.notifications where user_id="+literal(owner)).split('\n').at(-1),'0')
 assert.equal(sql("set role authenticated; select set_config('request.jwt.claim.sub',"+literal(owner)+",false); select count(*) from public.notifications where user_id="+literal(owner)).split('\n').at(-1),'2')

 assert.equal(roleSql('select coalesce(public.wallet_dashboard_analytics('+literal(other)+')::text,\'null\')'),'null')
 // Isolated owner-only fixture exercises terminal settlement notifications.
 // Raw helpers remain revoked from service_role in the release audit.
 sql(`begin; do $notice_test$ declare u uuid:='${owner}'; p uuid:='${payment}';
 a uuid:='${id(81)}'; b uuid:='${id(82)}'; x uuid:='${id(83)}'; y uuid:='${id(84)}';
 px uuid:='${id(85)}'; py uuid:='${id(86)}'; ref text:='salary_wallet_'||u;
 begin
 insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_number,account_name)
 values(a,u,'beneficiary','Fixture A','Family','035','Fixture bank','0000000081','Fixture A'),
 (b,u,'beneficiary','Fixture B','Family','035','Fixture bank','0000000082','Fixture B');
 perform public.reserve_wallet_payout(x,p,u,a,1000,10,'synthetic-test-only');
 perform public.reserve_wallet_payout(y,p,u,b,1000,10,'synthetic-test-only');
 -- Synthetic state setup by fixture owner only; raw claim deliberately disabled.
 update public.wallet_payout_reservations set state='submitting',claimed_at=clock_timestamp() where id in (x,y);
 if public.settle_wallet_payout(x,px,'wallet_payout_'||x,ref,1000,10,'pending')<>'settled' then raise exception 'Pending fixture failed'; end if;
 if (select count(*) from public.notifications where user_id=u)<>2 then raise exception 'Unsettled transfer generated notice'; end if;
 if public.settle_wallet_payout(x,px,'wallet_payout_'||x,ref,1000,10,'succeeded')<>'settled' then raise exception 'Success fixture failed'; end if;
 perform public.settle_wallet_payout(x,px,'wallet_payout_'||x,ref,1000,10,'succeeded');
 if public.settle_wallet_payout(x,px,'wallet_payout_'||x,ref,1000,10,'reversed',0)<>'settled' then raise exception 'Reversal fixture failed'; end if;
 perform public.settle_wallet_payout(x,px,'wallet_payout_'||x,ref,1000,10,'reversed',0);
 if public.settle_wallet_payout(y,py,'wallet_payout_'||y,ref,1000,10,'failed')<>'settled' then raise exception 'Failure fixture failed'; end if;
 perform public.settle_wallet_payout(y,py,'wallet_payout_'||y,ref,1000,10,'failed');
 if (select count(*) from public.notifications where user_id=u)<>5 then raise exception 'Terminal notice duplication or loss'; end if;
 if (select count(*) from public.notifications where user_id=u and id in ('succeeded:wallet:'||x,'reversed:wallet:'||x,'failed:wallet:'||y) and email_state='queued')<>3 then raise exception 'Mandatory transfer notice suppressed'; end if;
 end $notice_test$; rollback;`)
 assert.equal(roleSql('select count(*) from public.notifications where user_id='+literal(owner)),'2')
 console.log('Integrated lifecycle passed: admin review, immutable preparation, single claim, ambiguous response, recovery, one savings allocation, exact balances')
}finally{
 for(const k of Object.keys(env)){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}
}
