begin;
insert into auth.users(id) values ('70000000-0000-4000-8000-000000000001');
insert into public.profiles(user_id,country,phone,expected_kobo)
 values ('70000000-0000-4000-8000-000000000001','NG','+2348000000000',10000);
insert into public.onboarding(user_id,method,state,provider_ref)
 values ('70000000-0000-4000-8000-000000000001','bvn','verified','split-fixture-kyc');
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_name,account_number) values
 ('70000000-0000-4000-8000-000000000004','70000000-0000-4000-8000-000000000001','wallet','Savings','Savings',null,null,null,null),
 ('70000000-0000-4000-8000-000000000005','70000000-0000-4000-8000-000000000001','beneficiary','Fixture B','Family','035','Fixture bank','Fixture B','0000000003'),
 ('70000000-0000-4000-8000-000000000006','70000000-0000-4000-8000-000000000001','wallet','Emergency','Emergency',null,null,null,null),
 ('70000000-0000-4000-8000-000000000007','70000000-0000-4000-8000-000000000001','wallet','Residual','Other',null,null,null,null);
insert into public.split_rules(user_id,destination_id,name,priority,kind,amount,status) values
 ('70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000004','Savings',1,'percentage',4000,'active'),
 ('70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000005','Fixture B',2,'fixed',3000,'active'),
 ('70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000006','Emergency',3,'fixed',2500,'active'),
 ('70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000007','Residual',4,'fixed',500,'active');
set local role service_role;
do $$
declare u uuid:='70000000-0000-4000-8000-000000000001'; w uuid:='70000000-0000-4000-8000-000000000002';
 p uuid:='70000000-0000-4000-8000-000000000003'; p2 uuid:=gen_random_uuid(); p3 uuid:=gen_random_uuid();
 d uuid:='70000000-0000-4000-8000-000000000005'; ref text:='salary_wallet_'||u;
 quotes jsonb:=jsonb_build_object(d::text,jsonb_build_object('amount',3000,'fee',300,'policy','synthetic-ci'));
 plan jsonb; result jsonb; balance numeric;
begin
 perform public.stage_salary_wallet(u,w,ref,'split-fixture-kyc',
 '[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 perform public.capture_bank_wallet_credit(gen_random_uuid(),p,u,w,ref,10000,200,'Recipient','2026-12-14T10:00:00Z');
 perform public.post_wallet_bank_credit(p);
 begin
  perform public.execute_wallet_split(u,p,'automatic','{}');
  raise exception 'unknown fee accepted';
 exception when check_violation then null; end;
 if exists(select from public.wallet_split_runs) or exists(select from public.wallet_payout_reservations) then raise exception 'partial execution'; end if;
 plan:=public.plan_wallet_credit(u,p,quotes);
 if plan->>'remaining'<>'0' or plan->'lines'->0->>'requested'<>'4000'
 or plan->'lines'->0->>'available' is distinct from plan->>'net'
 or (plan->'lines'->3->>'available')::numeric is distinct from (plan->>'remaining')::numeric
 or plan->'lines'->2->>'state'<>'wallet' or plan->'lines'->3->>'state'<>'skipped'
 then raise exception 'unexpected initial plan'; end if;
 result:=public.execute_wallet_split(u,p,'automatic',quotes);
 if result->>'state'<>'executed' then raise exception 'execution missing'; end if;
 if public.execute_wallet_split(u,p,'automatic',quotes)->>'state'<>'already_executed'
 then raise exception 'replay failed'; end if;
 select sum(case when credit='salary' then amount_kobo else -amount_kobo end) into balance
 from public.wallet_candidate_journal where payment_id=p;
 if balance<>3300 or (select count(*) from public.wallet_payout_reservations where payment_id=p)<>1
 or (select count(*) from public.wallet_candidate_journal where payment_id=p and credit='wallet')<>2
 then raise exception 'allocation ledger mismatch'; end if;
 perform public.capture_bank_wallet_credit(gen_random_uuid(),p2,u,w,ref,10000,0,'Organization','2026-12-15T10:00:00Z');
 perform public.post_wallet_bank_credit(p2);
 if public.execute_wallet_split(u,p2,'automatic',quotes)->>'state'<>'additional'
 then raise exception 'second automatic split'; end if;
 plan:=public.plan_wallet_credit(u,p2,quotes);
 begin
  perform public.execute_wallet_split(u,p2,'manual',quotes,'{}');
  raise exception 'stale manual review accepted';
 exception when check_violation then null; end;
 if public.execute_wallet_split(u,p2,'manual',quotes,plan)->>'state'<>'executed'
 then raise exception 'manual execution missing'; end if;
 perform public.capture_bank_wallet_credit(gen_random_uuid(),p3,u,w,ref,10000,0,'Organization','2027-01-03T10:00:00Z');
 perform public.post_wallet_bank_credit(p3);
 perform public.capture_bank_wallet_credit(gen_random_uuid(),gen_random_uuid(),u,w,ref,10000,0,'Organization','2027-01-01T10:00:00Z');
 if public.execute_wallet_split(u,p3,'automatic',quotes)->>'state'<>'earlier_credit_exists'
 then raise exception 'out-of-order automatic split'; end if;
 if exists(select from public.journal where user_id=u) or exists(select from public.allocations where user_id=u)
 then raise exception 'legacy dispatch touched'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.execute_wallet_split(uuid,uuid,text,jsonb,jsonb)','EXECUTE') or has_table_privilege('authenticated','public.wallet_split_runs','SELECT') then raise exception 'public orchestration exposed'; end if;
end $$;
select 'wallet split orchestration checks passed' as result;
rollback;
