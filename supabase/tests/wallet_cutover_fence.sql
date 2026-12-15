begin;
insert into auth.users(id) values ('e1000000-0000-4000-8000-000000000001'),('e1000000-0000-4000-8000-000000000002'),('e1000000-0000-4000-8000-000000000003');
insert into public.profiles(user_id,country,phone) values
 ('e1000000-0000-4000-8000-000000000001','NG','+2348000000000'),
 ('e1000000-0000-4000-8000-000000000002','NG','+2348000000001'),
 ('e1000000-0000-4000-8000-000000000003','NG','+2348000000002');
insert into public.onboarding(user_id,method,state,provider_ref,account_id,account_number,bank,account_name) values
 ('e1000000-0000-4000-8000-000000000001','bvn','verified','fence-fresh',null,null,null,null),
 ('e1000000-0000-4000-8000-000000000002','bvn','verified','fence-legacy',null,null,null,null),
 ('e1000000-0000-4000-8000-000000000003','bvn','active','fence-active','legacy-fixture-account','0000000003','Fixture','Fixture');
set local role service_role;
do $$
declare u uuid:='e1000000-0000-4000-8000-000000000001'; l uuid:='e1000000-0000-4000-8000-000000000002';
 w uuid:='e1000000-0000-4000-8000-000000000004'; p uuid:=gen_random_uuid(); ref text:='salary_wallet_'||u;
begin
 perform public.stage_salary_wallet(u,w,ref,'fence-fresh','[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('legacy-fixture',l,'clearing','salary',10000);
 if public.accounting_balance_summary(l)->>'salary_kobo'<>'10000' then raise exception 'Legacy read broken'; end if;
 begin
  perform public.recover_and_post_bank_topup(p,gen_random_uuid(),'fence-early',u,w,ref,10000,0,'Organization',10000,now(),now());
  raise exception 'Wallet credit accepted in legacy mode';
 exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
 begin
  insert into public.wallet_accounting_modes(user_id,mode) values('e1000000-0000-4000-8000-000000000002','frozen');
  raise exception 'Nonempty ledger frozen';
 exception when check_violation then null; end;
 begin
  insert into public.wallet_accounting_modes(user_id,mode) values('e1000000-0000-4000-8000-000000000001','wallet');
  raise exception 'Freeze bypass';
 exception when check_violation then null; end;
end $$;
insert into public.wallet_accounting_modes(user_id,mode) values
 ('e1000000-0000-4000-8000-000000000001','frozen'),('e1000000-0000-4000-8000-000000000003','frozen');
do $$ begin
 begin
  update public.wallet_accounting_modes set mode='wallet' where user_id='e1000000-0000-4000-8000-000000000003';
  raise exception 'Active legacy account activated';
 exception when check_violation then null; end;
end $$;
set local role service_role;
do $$
declare u uuid:='e1000000-0000-4000-8000-000000000001'; w uuid:='e1000000-0000-4000-8000-000000000004'; ref text:='salary_wallet_'||u;
begin
 if public.accounting_balance_summary(u)->>'state'<>'unavailable' then raise exception 'Frozen projection available'; end if;
 begin
  insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('frozen-legacy',u,'clearing','salary',1000);
  raise exception 'Frozen legacy write accepted';
 exception when check_violation then null; end;
 begin
  perform public.recover_and_post_bank_topup(gen_random_uuid(),gen_random_uuid(),'fence-frozen',u,w,ref,1000,0,'Organization',1000,now(),now());
  raise exception 'Frozen wallet write accepted';
 exception when check_violation then null; end;
end $$;
reset role;
update public.wallet_accounting_modes set mode='wallet' where user_id='e1000000-0000-4000-8000-000000000001';
set local role service_role;
do $$
declare u uuid:='e1000000-0000-4000-8000-000000000001'; w uuid:='e1000000-0000-4000-8000-000000000004'; ref text:='salary_wallet_'||u;
 p uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); summary jsonb;
begin
 perform public.recover_and_post_bank_topup(p,m,'fence-allowed',u,w,ref,10000,200,'Recipient',9800,now(),now());
 summary:=public.accounting_balance_summary(u);
 if summary->>'mode'<>'wallet' or summary->>'salary_kobo'<>'9800' or summary->>'spendable_kobo'<>'9800'
 then raise exception 'Wrong authoritative projection'; end if;
 begin
  insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('wallet-legacy',u,'clearing','salary',1000);
  raise exception 'Legacy write accepted after cutover';
 exception when check_violation then null; end;
 begin
  update public.onboarding set state='active',account_id='stale-legacy',account_number='0000000009',bank='Fixture',account_name='Fixture' where user_id=u;
  raise exception 'Stale legacy attachment accepted';
 exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
 begin
  delete from public.wallet_accounting_modes where user_id='e1000000-0000-4000-8000-000000000001';
  raise exception 'Mode removal accepted';
 exception when check_violation then null; end;
 if has_table_privilege('service_role','public.wallet_accounting_modes','INSERT')
 or has_table_privilege('service_role','public.wallet_accounting_modes','UPDATE')
 or has_function_privilege('authenticated','public.accounting_balance_summary(uuid)','EXECUTE')
 then raise exception 'Untrusted mode or summary access'; end if;
end $$;

-- Wallet review is not a funding grant; verify admin, mode and masked output.
insert into auth.users(id,email_confirmed_at) values
 ('e1000000-0000-4000-8000-000000000010',now());
update auth.users set email_confirmed_at=now() where id='e1000000-0000-4000-8000-000000000001';
insert into auth.sessions(id,user_id) values
 ('e1000000-0000-4000-8000-000000000011','e1000000-0000-4000-8000-000000000010');
insert into paysplit_private.administrators(user_id,first_name,last_name) values
 ('e1000000-0000-4000-8000-000000000010','Synthetic','Reviewer');
set local role service_role;
do $$
declare a uuid:='e1000000-0000-4000-8000-000000000010';
 s uuid:='e1000000-0000-4000-8000-000000000011';
 u uuid:='e1000000-0000-4000-8000-000000000001';
 r jsonb; prior jsonb;
begin
 if public.review_wallet_funding(u,s,u)->>'state' is distinct from 'denied'
 or public.review_wallet_funding(a,gen_random_uuid(),u)->>'state' is distinct from 'denied'
 then raise exception 'Unauthorized wallet review'; end if;
 if public.review_wallet_funding(a,s,'e1000000-0000-4000-8000-000000000002')->>'state' is distinct from 'held'
 or public.review_wallet_funding(a,s,'e1000000-0000-4000-8000-000000000003')->>'state' is distinct from 'held'
 then raise exception 'Nonwallet review available'; end if;
 r:=public.review_wallet_funding(a,s,u);
 if r->>'state' is distinct from 'review_only' or r->>'funding_enabled' is distinct from 'false'
 or r->>'wallet_id' is distinct from 'e1000000-0000-4000-8000-000000000004'
 or r->'banks' is distinct from '[{"bank":"Fixture bank","bank_code":"035","suffix":"0001"}]'::jsonb
 or length(coalesce(r->>'review_revision',''))<>64
 then raise exception 'Invalid review projection'; end if;
 prior:=public.review_wallet_funding(a,s,u);
 if r is distinct from prior or exists(select from public.wallet_salary_funding where customer=u)
 then raise exception 'Review changed or created funding'; end if;
end $$;
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='e1000000-0000-4000-8000-000000000001';
set local role service_role;
do $$ begin
 if public.review_wallet_funding('e1000000-0000-4000-8000-000000000010',
 'e1000000-0000-4000-8000-000000000011','e1000000-0000-4000-8000-000000000001')->>'state' is distinct from 'held'
 then raise exception 'Banned customer review available'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.review_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.review_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 then raise exception 'Public review access'; end if;
end $$;


-- Review-bound preparation: no unreviewed provider claim can execute.
update auth.users set banned_until=null where id='e1000000-0000-4000-8000-000000000001';
set local role service_role;
do $$
declare a uuid:='e1000000-0000-4000-8000-000000000010';
 s uuid:='e1000000-0000-4000-8000-000000000011';
 u uuid:='e1000000-0000-4000-8000-000000000001';
 w uuid:='e1000000-0000-4000-8000-000000000004';
 req uuid:=gen_random_uuid(); revision text; changed text; r jsonb;
begin
 revision:=public.review_wallet_funding(a,s,u)->>'review_revision';
 if public.prepare_reviewed_wallet_funding(u,s,u,req,w,revision,10000)->>'state' is distinct from 'denied'
 or public.prepare_reviewed_wallet_funding(a,s,u,req,gen_random_uuid(),revision,10000)->>'state' is distinct from 'review_changed'
 then raise exception 'Unauthorized or wrong wallet prepared'; end if;
 insert into public.destinations(user_id,kind,name,category) values(u,'wallet','Review fixture','Savings');
 changed:=public.review_wallet_funding(a,s,u)->>'review_revision';
 if changed is null or changed=revision or
 public.prepare_reviewed_wallet_funding(a,s,u,req,w,revision,10000)->>'state' is distinct from 'review_changed'
 then raise exception 'Stale revision accepted'; end if;
 r:=public.prepare_reviewed_wallet_funding(a,s,u,req,w,changed,10000);
 if r->>'state' is distinct from 'ready' or r->>'replay' is distinct from 'false' then
  raise exception 'Preparation failed'; end if;
 r:=public.prepare_reviewed_wallet_funding(a,s,u,req,w,changed,10000);
 if r->>'state' is distinct from 'ready' or r->>'replay' is distinct from 'true' then
  raise exception 'Idempotent preparation failed'; end if;
 if public.prepare_reviewed_wallet_funding(a,s,u,req,w,changed,10001)->>'state' is distinct from 'conflict'
 or public.prepare_reviewed_wallet_funding(a,s,u,gen_random_uuid(),w,changed,10000)->>'state' is distinct from 'held'
 then raise exception 'Mutable or duplicate funding'; end if;
 if not exists(select from public.wallet_salary_funding f where f.id=req and f.amount=10000
 and f.review_revision=changed and f.state='ready' and f.claimed_at is null and f.provider_payment is null)
 then raise exception 'Wrong persisted request'; end if;
 if exists(select from public.wallet_credit_inbox c where c.user_id=u and c.source='admin')
 then raise exception 'Premature admin credit'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.prepare_reviewed_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint)','EXECUTE')
 or has_function_privilege('service_role','public.prepare_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint)','EXECUTE')
 or has_function_privilege('service_role','public.claim_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or has_table_privilege('service_role','public.wallet_salary_funding','INSERT')
 then raise exception 'Unreviewed funding bypass'; end if;
end $$;


-- The prepared request exists, but only a fresh matching review can claim it.
set local role service_role;
do $$
declare a uuid:='e1000000-0000-4000-8000-000000000010';
 s uuid:='e1000000-0000-4000-8000-000000000011';
 u uuid:='e1000000-0000-4000-8000-000000000001';
 req uuid; c jsonb; p uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); paid timestamptz:=clock_timestamp();
begin
 select id into strict req from public.wallet_salary_funding where customer=u;
 if public.claim_reviewed_wallet_funding(u,s,req) is not null
 or public.claim_reviewed_wallet_funding(a,gen_random_uuid(),req) is not null
 then raise exception 'Unauthorized claim'; end if;
 -- Roll back a changed revision after checking that the claim is held.
 begin
  insert into public.destinations(user_id,kind,name,category) values(u,'wallet','Stale fixture','Savings');
  if public.claim_reviewed_wallet_funding(a,s,req) is not null then raise exception 'Stale claim accepted'; end if;
  raise exception 'rollback fixture' using errcode='P0002';
 exception when no_data_found then null; end;
 if (select state from public.wallet_salary_funding where id=req)<>'ready' then raise exception 'Premature claim'; end if;
 -- Cancel a never-claimed request, preserve history, and require a new ID.
 if public.cancel_reviewed_wallet_funding(u,s,u,req,'admin_withdrawal')->>'state' is distinct from 'denied'
 or public.cancel_reviewed_wallet_funding(a,gen_random_uuid(),u,req,'admin_withdrawal')->>'state' is distinct from 'denied'
 then raise exception 'Unauthorized cancellation'; end if;
 if public.cancel_reviewed_wallet_funding(a,s,u,req,'stale_review')->>'state' is distinct from 'cancelled'
 or public.claim_reviewed_wallet_funding(a,s,req) is not null
 then raise exception 'Cancelled request remained claimable'; end if;
 if public.cancel_reviewed_wallet_funding(a,s,u,req,'stale_review')->>'replay' is distinct from 'true'
 or public.cancel_reviewed_wallet_funding(a,s,u,req,'admin_withdrawal')->>'state' is distinct from 'conflict'
 then raise exception 'Cancellation replay mismatch'; end if;
 if not exists(select from public.wallet_salary_funding f where f.id=req and f.state='cancelled' and f.cancelled_by=a
 and f.cancelled_at is not null and f.cancellation_reason='stale_review' and f.claimed_at is null)
 then raise exception 'Cancellation history lost'; end if;
 if public.review_wallet_funding(a,s,u)->'funding_request' is distinct from 'null'::jsonb
 then raise exception 'Cancelled request blocks review'; end if;
 c:=public.review_wallet_funding(a,s,u);
 if public.prepare_reviewed_wallet_funding(a,s,u,req,(c->>'wallet_id')::uuid,c->>'review_revision',10000)->>'state' is distinct from 'cancelled'
 then raise exception 'Cancelled ID reused'; end if;
 req:=gen_random_uuid();
 if public.prepare_reviewed_wallet_funding(a,s,u,req,(c->>'wallet_id')::uuid,c->>'review_revision',10000)->>'state' is distinct from 'ready'
 then raise exception 'Replacement preparation blocked'; end if;
 c:=public.claim_reviewed_wallet_funding(a,s,req);
 if c->>'id' is distinct from req::text or c->>'customer' is distinct from u::text
 or c->>'amount' is distinct from '10000' or c->>'reference' is distinct from 'salary_credit_'||req::text
 then raise exception 'Wrong claim'; end if;
 if public.claim_reviewed_wallet_funding(a,s,req) is not null then raise exception 'Double claim'; end if;
 if public.cancel_reviewed_wallet_funding(a,s,u,req,'admin_withdrawal')->>'state' is distinct from 'held' then raise exception 'Claimed request cancelled'; end if;
 begin
  update public.wallet_salary_funding set state='ready',claimed_at=null where id=req;
  raise exception 'Direct state reset accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.confirm_wallet_funding(req,p,'salary_credit_'||req,'salary_wallet_'||u,9999,paid);
  raise exception 'Wrong receipt accepted';
 exception when check_violation then null; end;
 if (select state from public.wallet_salary_funding where id=req)<>'submitting' then raise exception 'Ambiguity released'; end if;
 perform public.confirm_wallet_funding(req,p,'salary_credit_'||req,'salary_wallet_'||u,10000,paid);
 if public.cancel_reviewed_wallet_funding(a,s,u,req,'admin_withdrawal')->>'state' is distinct from 'held' then raise exception 'Confirmed request cancelled'; end if;
 if exists(select from public.wallet_credit_inbox where funding_request=req) then raise exception 'Receipt prematurely posted'; end if;
 if public.recover_and_post_wallet_credit(req,p,'salary_credit_'||req,'salary_wallet_'||u,10000,paid,m,'salary_credit_'||req,10000,0) is distinct from p then
  raise exception 'Recovery path broken'; end if;
 if public.recover_and_post_wallet_credit(req,p,'salary_credit_'||req,'salary_wallet_'||u,10000,paid,m,'salary_credit_'||req,10000,0) is distinct from p then
  raise exception 'Recovery replay broken'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.claim_reviewed_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.claim_reviewed_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or has_column_privilege('service_role','public.wallet_salary_funding','state','UPDATE')
 then raise exception 'Claim bypass privilege'; end if;
end $$;


-- Synthetic reconciled automatic allocation; both credits are already posted.
-- Active rules require a valid expected salary in the existing plan constraint.
update public.profiles set expected_kobo=10000 where user_id='e1000000-0000-4000-8000-000000000001';
insert into public.split_rules(user_id,destination_id,name,priority,kind,amount,status)
 select d.user_id,d.id,'Savings fixture',1,'fixed',2000,'active' from public.destinations d
 where d.user_id='e1000000-0000-4000-8000-000000000001' and d.name='Review fixture';
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_name,account_number)
 values('e1000000-0000-4000-8000-000000000099','e1000000-0000-4000-8000-000000000001',
 'beneficiary','Held beneficiary','Family','035','Fixture','Fixture','0000000099');
insert into public.split_rules(user_id,destination_id,name,priority,kind,amount,status)
 values('e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000099','Held beneficiary',2,'fixed',1000,'active');
set local role service_role;
do $$
declare u uuid:='e1000000-0000-4000-8000-000000000001'; snap jsonb;
begin
 snap:=public.wallet_savings_allocation_snapshot(u);
 if snap->>'blocked' is distinct from 'false' then raise exception 'Reconciled fixture blocked'; end if;
 if public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp(),19800,0,snap->'movements')->>'state'
 is distinct from 'beneficiary_held' then raise exception 'Beneficiary rule not held'; end if;
 if exists(select from public.wallet_split_runs where user_id=u) then raise exception 'Held plan posted'; end if;
end $$;
reset role;
update public.split_rules set status='paused' where destination_id='e1000000-0000-4000-8000-000000000099';
set local role service_role;
do $$
declare u uuid:='e1000000-0000-4000-8000-000000000001'; snap jsonb; p uuid; result jsonb;
begin
 snap:=public.wallet_savings_allocation_snapshot(u);
 p:=(snap->>'first_payment')::uuid;
 if p is null then raise exception 'Missing earliest current month credit'; end if;
 if p is distinct from (select c.payment_id from public.wallet_credit_inbox c where c.user_id=u order by c.paid_at,c.payment_id limit 1)
 then raise exception 'Wrong earliest credit'; end if;
 if public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp()-interval '31 seconds',19800,0,snap->'movements')->>'state' is distinct from 'held'
 or public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp(),19799,0,snap->'movements')->>'state' is distinct from 'held'
 or public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp(),19800,1,snap->'movements')->>'state' is distinct from 'held'
 or public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp(),19800,0,'[]')->>'state' is distinct from 'held'
 or public.allocate_reconciled_wallet_savings(u,snap||'{"active_rules":[]}',clock_timestamp(),19800,0,snap->'movements')->>'state' is distinct from 'held'
 then raise exception 'Unreconciled allocation accepted'; end if;
 result:=public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp(),19800,0,snap->'movements');
 if result->>'state' is distinct from 'executed' or result->>'payment' is distinct from p::text then raise exception 'Savings allocation failed'; end if;
 if (select coalesce(sum(amount_kobo),0) from public.wallet_candidate_journal where user_id=u and payment_id=p and credit='wallet')<>2000
 or exists(select from public.wallet_payout_reservations where user_id=u)
 or (select count(*) from public.wallet_split_runs where user_id=u)<>1
 then raise exception 'Unexpected allocations'; end if;
 if public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp(),19800,0,snap->'movements')->>'state' is distinct from 'held'
 then raise exception 'Stale ledger snapshot accepted'; end if;
 snap:=public.wallet_savings_allocation_snapshot(u);
 if public.allocate_reconciled_wallet_savings(u,snap,clock_timestamp(),19800,0,snap->'movements')->>'state' is distinct from 'already_allocated'
 then raise exception 'Monthly replay not held'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.allocate_reconciled_wallet_savings(uuid,jsonb,timestamptz,bigint,bigint,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.wallet_savings_allocation_snapshot(uuid)','EXECUTE')
 or has_function_privilege('service_role','public.execute_wallet_split(uuid,uuid,text,jsonb,jsonb)','EXECUTE')
 or has_table_privilege('service_role','public.wallet_split_runs','INSERT')
 then raise exception 'Unsafe savings execution permissions'; end if;
end $$;


-- Administrator view shows prepared/confirmed/posted states without bank secrets.
set local role service_role;
do $$
declare a uuid:='e1000000-0000-4000-8000-000000000010';
 s uuid:='e1000000-0000-4000-8000-000000000011';
 u uuid:='e1000000-0000-4000-8000-000000000001'; r jsonb;
begin
 r:=public.review_wallet_funding(a,s,u);
 if r->>'state' is distinct from 'review_only'
 or r->'funding_request'->>'state' is distinct from 'confirmed'
 or r->'funding_request'->>'posted' is distinct from 'true'
 or r->'funding_request'->>'amount' is distinct from '10000'
 or jsonb_array_length(r->'rules')<>1
 or r->'rules'->0->>'destination_kind' is distinct from 'wallet'
 or r->'rules'->0 ? 'account_number' or r->'banks'->0 ? 'account_number'
 then raise exception 'Unsafe or incomplete admin wallet projection'; end if;
end $$;
reset role;

select 'wallet cutover fence checks passed' as result;
rollback;
