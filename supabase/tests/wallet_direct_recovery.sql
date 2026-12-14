begin;
insert into auth.users(id) values ('90000000-0000-4000-8000-000000000001'),('90000000-0000-4000-8000-000000000002');
insert into public.profiles(user_id,country,phone) values ('90000000-0000-4000-8000-000000000001','NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref) values ('90000000-0000-4000-8000-000000000001','bvn','verified','recovery-fixture');
set local role service_role;
do $$
declare u uuid:='90000000-0000-4000-8000-000000000001'; a uuid:='90000000-0000-4000-8000-000000000002';
 w uuid:='90000000-0000-4000-8000-000000000003'; r uuid:='90000000-0000-4000-8000-000000000004';
 p uuid:='90000000-0000-4000-8000-000000000005'; m uuid:='90000000-0000-4000-8000-000000000006';
 ref text:='salary_wallet_'||u; cr text:='salary_credit_'||r; paid timestamptz:='2026-12-14T10:00:00Z';
begin
 perform public.stage_salary_wallet(u,w,ref,'recovery-fixture',
 '[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount)
 values(r,a,u,w,ref,'fixture',10000);
 begin
  perform public.recover_and_post_wallet_credit(r,p,cr,ref,10000,paid,m,cr,10000,0);
  raise exception 'unclaimed request accepted';
 exception when check_violation then null; end;
 update public.wallet_salary_funding set state='submitting',claimed_at=now() where id=r;
 begin
  perform public.recover_and_post_wallet_credit(r,p,cr,ref,10000,paid,m,cr,9999,0);
  raise exception 'mismatched movement accepted';
 exception when check_violation then null; end;
 if (select state from public.wallet_salary_funding where id=r)<>'submitting' or exists(select from public.wallet_credit_inbox)
 then raise exception 'partial confirmation'; end if;
 perform public.recover_and_post_wallet_credit(r,p,cr,ref,10000,paid,m,cr,10000,0);
 perform public.recover_and_post_wallet_credit(r,p,cr,ref,10000,paid,m,cr,10000,0);
 if (select state from public.wallet_salary_funding where id=r)<>'confirmed'
 or (select count(*) from public.wallet_direct_credit_evidence)<>1
 or (select net_kobo from public.wallet_posted_credits where payment_id=p)<>10000
 or (select count(*) from public.wallet_candidate_journal where payment_id=p)<>1
 or not exists(select from public.wallet_candidate_journal where payment_id=p and debit='clearing' and credit='salary' and amount_kobo=10000)
 then raise exception 'recovered credit not posted exactly once'; end if;
 begin
  perform public.recover_and_post_wallet_credit(r,p,cr,ref,10000,paid,gen_random_uuid(),cr,10000,0);
  raise exception 'conflicting movement accepted';
 exception when check_violation then null; end;
 begin
  perform public.recover_and_post_wallet_credit(r,p,cr,ref,10000,paid,m,cr,10000,1);
  raise exception 'nonzero direct fee accepted';
 exception when check_violation then null; end;
 if exists(select from public.journal where user_id=u) or exists(select from public.allocations where user_id=u)
 or exists(select from public.wallet_payout_reservations where user_id=u)
 then raise exception 'premature dispatch or legacy posting'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.recover_and_post_wallet_credit(uuid,uuid,text,text,bigint,timestamptz,uuid,text,bigint,bigint)','EXECUTE')
 or has_table_privilege('authenticated','public.wallet_direct_credit_evidence','SELECT')
 then raise exception 'public recovery exposed'; end if;
end $$;
select 'wallet direct recovery checks passed' as result;
rollback;
