begin;
insert into auth.users(id) values ('60000000-0000-4000-8000-000000000001');
insert into public.profiles(user_id,country,phone) values ('60000000-0000-4000-8000-000000000001','NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref) values ('60000000-0000-4000-8000-000000000001','bvn','verified','ledger-fixture-kyc');
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_name,account_number) values
 ('60000000-0000-4000-8000-000000000004','60000000-0000-4000-8000-000000000001','beneficiary','Fixture A','Family','035','Fixture bank','Fixture A','0000000002'),
 ('60000000-0000-4000-8000-000000000005','60000000-0000-4000-8000-000000000001','beneficiary','Fixture B','Family','035','Fixture bank','Fixture B','0000000003');
set local role service_role;
do $$
declare u uuid:='60000000-0000-4000-8000-000000000001'; w uuid:='60000000-0000-4000-8000-000000000002';
 p uuid:='60000000-0000-4000-8000-000000000003'; d uuid:='60000000-0000-4000-8000-000000000004';
 d2 uuid:='60000000-0000-4000-8000-000000000005'; op uuid:='60000000-0000-4000-8000-000000000006';
 transfer_id uuid:='60000000-0000-4000-8000-000000000007'; op2 uuid:='60000000-0000-4000-8000-000000000008';
 ref text:='salary_wallet_'||u; balance numeric;
begin
 perform public.stage_salary_wallet(u,w,ref,'ledger-fixture-kyc',
 '[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 perform public.capture_bank_wallet_credit(gen_random_uuid(),p,u,w,ref,10000,200,'Recipient','2026-12-14T10:00:00Z');
 perform public.post_wallet_bank_credit(p);
 perform public.post_wallet_bank_credit(p);
 if (select count(*) from public.wallet_candidate_journal)<>2 then raise exception 'duplicate deposit'; end if;
 perform public.reserve_wallet_payout(op,p,u,d,6000,300,'fixture-policy');
 perform public.reserve_wallet_payout(op,p,u,d,6000,300,'fixture-policy');
 begin
  perform public.reserve_wallet_payout(op2,p,u,d2,3500,100,'fixture-policy');
  raise exception 'overspend accepted';
 exception when check_violation then null; end;
 if public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,200,'succeeded')<>'hold_unclaimed'
 then raise exception 'unclaimed settlement'; end if;
 if public.claim_wallet_payout(op) is null or public.claim_wallet_payout(op) is not null then raise exception 'claim invariant'; end if;
 if public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,301,'succeeded')<>'hold_fee_overrun'
 then raise exception 'fee overrun'; end if;
 perform public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,200,'pending');
 perform public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,200,'succeeded');
 perform public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,200,'succeeded');
 select sum(case when credit='salary' then amount_kobo else -amount_kobo end) into balance from public.wallet_candidate_journal;
 if balance<>3600 or (select count(*) from public.wallet_candidate_journal)<>4 then raise exception 'success balance mismatch'; end if;
 if public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,200,'reversed')<>'hold_reversal_fee'
 then raise exception 'unverified reversal accepted'; end if;
 perform public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,200,'reversed',0);
 perform public.settle_wallet_payout(op,transfer_id,'wallet_payout_'||op,ref,6000,200,'reversed',0);
 select sum(case when credit='salary' then amount_kobo else -amount_kobo end) into balance from public.wallet_candidate_journal;
 if balance<>9800 or (select count(*) from public.wallet_candidate_journal)<>6 then raise exception 'reversal balance mismatch'; end if;
 perform public.reserve_wallet_payout(op2,p,u,d2,3500,100,'fixture-policy');
 perform public.claim_wallet_payout(op2);
 perform public.settle_wallet_payout(op2,gen_random_uuid(),'wallet_payout_'||op2,ref,3500,100,'failed');
 if (select count(*) from public.wallet_candidate_journal)<>6 then raise exception 'failed payout posted expense'; end if;
 if exists(select from public.journal where user_id=u) or exists(select from public.allocations where user_id=u)
 then raise exception 'legacy ledger or dispatcher touched'; end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('authenticated','public.wallet_candidate_journal','SELECT') or
 has_function_privilege('authenticated','public.reserve_wallet_payout(uuid,uuid,uuid,uuid,bigint,bigint,text)','EXECUTE') or
 has_function_privilege('anon','public.settle_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,bigint)','EXECUTE')
 then raise exception 'public accounting access'; end if;
end $$;
select 'wallet atomic ledger checks passed' as result;
rollback;
