begin;
insert into auth.users(id) values ('a1000000-0000-4000-8000-000000000001');
insert into public.profiles(user_id,country,phone) values ('a1000000-0000-4000-8000-000000000001','NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref) values ('a1000000-0000-4000-8000-000000000001','bvn','verified','bank-recovery-fixture');
set local role service_role;
do $$
declare u uuid:='a1000000-0000-4000-8000-000000000001'; w uuid:='a1000000-0000-4000-8000-000000000002';
 p uuid:='a1000000-0000-4000-8000-000000000003'; m uuid:='a1000000-0000-4000-8000-000000000004';
 ev uuid:='a1000000-0000-4000-8000-000000000005'; p2 uuid:=gen_random_uuid(); m2 uuid:=gen_random_uuid();
 ref text:='salary_wallet_'||u; paid timestamptz:='2026-12-14T10:00:00Z'; moved timestamptz:='2026-12-14T10:00:01Z';
begin
 perform public.stage_salary_wallet(u,w,ref,'bank-recovery-fixture','[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 perform public.recover_and_post_bank_topup(p,m,'va-fixture-1',u,w,ref,10000,200,'Recipient',9800,paid,moved);
 perform public.recover_and_post_bank_topup(p,m,'va-fixture-1',u,w,ref,10000,200,'Recipient',9800,paid,moved);
 if exists(select from public.wallet_credit_event_ids) then raise exception 'Synthetic event created'; end if;
 perform public.capture_bank_wallet_credit(ev,p,u,w,ref,10000,200,'Recipient',paid);
 perform public.post_wallet_bank_credit(p);
 if (select count(*) from public.wallet_candidate_journal where payment_id=p)<>2 or
 (select count(*) from public.wallet_credit_event_ids where payment_id=p)<>1 or
 (select net_kobo from public.wallet_posted_credits where payment_id=p)<>9800 then raise exception 'Recovery first duplicated'; end if;
 perform public.capture_bank_wallet_credit(gen_random_uuid(),p2,u,w,ref,20000,300,'Organization',paid);
 perform public.post_wallet_bank_credit(p2);
 perform public.recover_and_post_bank_topup(p2,m2,'va-fixture-2',u,w,ref,20000,300,'Organization',20000,paid,moved);
 if (select count(*) from public.wallet_candidate_journal where payment_id=p2)<>1 then raise exception 'Webhook first duplicated'; end if;
 begin
  perform public.recover_and_post_bank_topup(p,gen_random_uuid(),'va-fixture-1',u,w,ref,10000,200,'Recipient',9800,paid,moved);
  raise exception 'Conflicting movement accepted';
 exception when check_violation then null; end;
 begin
  perform public.recover_and_post_bank_topup(gen_random_uuid(),m,'va-fixture-3',u,w,ref,10000,200,'Recipient',9800,paid,moved);
  raise exception 'Reused movement accepted';
 exception when unique_violation then null; end;
 begin
  perform public.recover_and_post_bank_topup(gen_random_uuid(),gen_random_uuid(),'va-fixture-4',u,w,ref,10000,200,'Recipient',10000,paid,moved);
  raise exception 'Wrong net accepted';
 exception when check_violation then null; end;
 if (select count(*) from public.wallet_credit_inbox)<>2 or (select count(*) from public.wallet_posted_credits)<>2
 or (select count(*) from public.wallet_bank_recovery_evidence)<>2
 or exists(select from public.journal where user_id=u) or exists(select from public.wallet_payout_reservations where user_id=u)
 then raise exception 'Partial or premature posting'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.recover_and_post_bank_topup(uuid,uuid,text,uuid,uuid,text,bigint,bigint,text,bigint,timestamptz,timestamptz)','EXECUTE')
 or has_table_privilege('anon','public.wallet_bank_recovery_evidence','SELECT')
 then raise exception 'Public recovery access'; end if;
end $$;
select 'wallet bank recovery checks passed' as result;
rollback;
