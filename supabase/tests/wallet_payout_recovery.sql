begin;
insert into auth.users(id) values ('b1000000-0000-4000-8000-000000000001');
insert into public.profiles(user_id,country,phone) values ('b1000000-0000-4000-8000-000000000001','NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref) values ('b1000000-0000-4000-8000-000000000001','bvn','verified','payout-recovery-fixture');
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_name,account_number) values
 ('b1000000-0000-4000-8000-000000000004','b1000000-0000-4000-8000-000000000001','beneficiary','Fixture A','Family','035','Fixture bank','Fixture A','0000000002'),
 ('b1000000-0000-4000-8000-000000000005','b1000000-0000-4000-8000-000000000001','beneficiary','Fixture B','Family','035','Fixture bank','Fixture B','0000000003');
set local role service_role;
do $$
declare u uuid:='b1000000-0000-4000-8000-000000000001'; w uuid:='b1000000-0000-4000-8000-000000000002';
 p uuid:='b1000000-0000-4000-8000-000000000003'; d uuid:='b1000000-0000-4000-8000-000000000004';
 d2 uuid:='b1000000-0000-4000-8000-000000000005'; op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid();
 tr uuid:=gen_random_uuid(); tr2 uuid:=gen_random_uuid(); dm uuid:=gen_random_uuid(); rm uuid:=gen_random_uuid();
 dm2 uuid:=gen_random_uuid(); rm2 uuid:=gen_random_uuid(); ref text:='salary_wallet_'||u; bal numeric;
begin
 perform public.stage_salary_wallet(u,w,ref,'payout-recovery-fixture','[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 perform public.capture_bank_wallet_credit(gen_random_uuid(),p,u,w,ref,10000,0,'Organization','2026-12-14T10:00:00Z');
 perform public.post_wallet_bank_credit(p);
 perform public.reserve_wallet_payout(op,p,u,d,5000,200,'fixture');
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'succeeded',dm,null,null)<>'hold_unclaimed' then raise exception 'unclaimed settled'; end if;
 perform public.claim_wallet_payout(op);
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'failed',dm,null,null)<>'hold_evidence' then raise exception 'missing refund accepted'; end if;
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,201,'succeeded',dm,null,null)<>'hold_fee_overrun' then raise exception 'fee overrun accepted'; end if;
 if exists(select from public.wallet_payout_movement_evidence) then raise exception 'partial evidence'; end if;
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'pending',dm,null,null)<>'settled' then raise exception 'pending not recovered'; end if;
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'succeeded',dm,null,null)<>'settled' then raise exception 'success not recovered'; end if;
 perform public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'succeeded',dm,null,null);
 if (select count(*) from public.wallet_candidate_journal)<>3 then raise exception 'duplicate success'; end if;
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'reversed',dm,rm,0)<>'hold_evidence' then raise exception 'fee refund invented'; end if;
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'reversed',dm,rm,100)<>'settled' then raise exception 'reversal not recovered'; end if;
 perform public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,5000,100,'reversed',dm,rm,100);
 select sum(case when credit='salary' then amount_kobo else -amount_kobo end) into bal from public.wallet_candidate_journal;
 if bal<>9900 or (select count(*) from public.wallet_payout_movement_evidence)<>2 then raise exception 'reversal balance mismatch'; end if;
 perform public.reserve_wallet_payout(op2,p,u,d2,3000,100,'fixture');
 perform public.claim_wallet_payout(op2);
 if public.recover_wallet_payout(op2,tr2,'wallet_payout_'||op2,ref,3000,100,'failed',dm,rm2,null)<>'hold_evidence' then raise exception 'movement reuse accepted'; end if;
 if public.recover_wallet_payout(op2,tr2,'wallet_payout_'||op2,ref,3000,100,'failed',dm2,rm2,null)<>'settled' then raise exception 'failure not recovered'; end if;
 if (select count(*) from public.wallet_candidate_journal)<>4 or (select count(*) from public.wallet_payout_movement_evidence)<>4 then raise exception 'failure posting mismatch'; end if;
 if exists(select from public.journal where user_id=u) then raise exception 'legacy ledger touched'; end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('authenticated','public.wallet_payout_movement_evidence','SELECT') or
 has_function_privilege('anon','public.recover_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,uuid,uuid,bigint)','EXECUTE')
 then raise exception 'public payout recovery exposed'; end if;
end $$;
select 'wallet payout recovery checks passed' as result;
rollback;
