begin;
insert into auth.users(id) values ('d1000000-0000-4000-8000-000000000001');
insert into public.profiles(user_id,country,phone) values ('d1000000-0000-4000-8000-000000000001','NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref) values ('d1000000-0000-4000-8000-000000000001','bvn','verified','gate-fixture');
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_name,account_number) values
 ('d1000000-0000-4000-8000-000000000004','d1000000-0000-4000-8000-000000000001','beneficiary','Fixture A','Family','035','Fixture bank','Fixture A','0000000002'),
 ('d1000000-0000-4000-8000-000000000005','d1000000-0000-4000-8000-000000000001','beneficiary','Fixture B','Family','035','Fixture bank','Fixture B','0000000003');
set local role service_role;
do $$
declare u uuid:='d1000000-0000-4000-8000-000000000001'; w uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); m uuid:=gen_random_uuid();
 d uuid:='d1000000-0000-4000-8000-000000000004'; d2 uuid:='d1000000-0000-4000-8000-000000000005';
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); ref text:='salary_wallet_'||u;
 at_time timestamptz:='2026-12-14T10:00:00Z'; snap jsonb; newer jsonb;
begin
 perform public.stage_salary_wallet(u,w,ref,'gate-fixture','[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 perform public.recover_and_post_bank_topup(p,m,'gate-fixture-1',u,w,ref,10000,0,'Organization',10000,at_time,at_time);
 perform public.reserve_wallet_payout(op,p,u,d,5000,100,'fixture');
 snap:=public.wallet_dispatch_snapshot(u);
 if snap->>'blocked'<>'false' or snap->>'salary'<>'10000' or jsonb_array_length(snap->'movements')<>1 then raise exception 'Unexpected snapshot'; end if;
 if public.claim_reconciled_wallet_payout(op,snap,clock_timestamp()-interval '31 seconds',10000,0,snap->'movements') is not null
 or public.claim_reconciled_wallet_payout(op,snap,clock_timestamp(),9999,0,snap->'movements') is not null
 or public.claim_reconciled_wallet_payout(op,snap,clock_timestamp(),10000,1,snap->'movements') is not null
 or public.claim_reconciled_wallet_payout(op,snap,clock_timestamp(),10000,0,'[]') is not null
 then raise exception 'Invalid observation claimed'; end if;
 perform public.reserve_wallet_payout(op2,p,u,d2,3000,100,'fixture');
 if public.claim_reconciled_wallet_payout(op,snap,clock_timestamp(),10000,0,snap->'movements') is not null
 then raise exception 'Stale snapshot claimed'; end if;
 newer:=public.wallet_dispatch_snapshot(u);
 if public.claim_reconciled_wallet_payout(op,newer,clock_timestamp(),10000,0,newer->'movements') is null
 then raise exception 'Valid claim denied'; end if;
 if public.claim_reconciled_wallet_payout(op,newer,clock_timestamp(),10000,0,newer->'movements') is not null
 then raise exception 'Duplicate claim'; end if;
 newer:=public.wallet_dispatch_snapshot(u);
 if newer->>'blocked'<>'true' or public.claim_reconciled_wallet_payout(op2,newer,clock_timestamp(),10000,0,newer->'movements') is not null
 then raise exception 'Second in-flight payout claimed'; end if;
 if (select count(*) from public.wallet_candidate_journal)<>1 then raise exception 'Claim posted expense'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('service_role','public.claim_wallet_payout(uuid)','EXECUTE')
 or has_function_privilege('anon','public.wallet_dispatch_snapshot(uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.claim_reconciled_wallet_payout(uuid,jsonb,timestamptz,bigint,bigint,jsonb)','EXECUTE')
 then raise exception 'Unsafe claim privileges'; end if;
end $$;
select 'wallet dispatch gate checks passed' as result;
rollback;
