begin;
insert into auth.users(id) values ('40000000-0000-4000-8000-000000000001'),('40000000-0000-4000-8000-000000000002');
insert into public.profiles(user_id,country,phone) values ('40000000-0000-4000-8000-000000000001','NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref) values ('40000000-0000-4000-8000-000000000001','bvn','verified','credit-fixture-kyc');
set local role service_role;
do $$
declare u uuid:='40000000-0000-4000-8000-000000000001'; a uuid:='40000000-0000-4000-8000-000000000002';
 w uuid:='40000000-0000-4000-8000-000000000003'; r uuid:='40000000-0000-4000-8000-000000000004';
 p uuid:='40000000-0000-4000-8000-000000000005'; b uuid:='40000000-0000-4000-8000-000000000006';
 e uuid:='40000000-0000-4000-8000-000000000007'; e2 uuid:='40000000-0000-4000-8000-000000000008';
 ref text:='salary_wallet_'||u; paid timestamptz:='2026-12-14T10:00:00Z';
begin
 perform public.stage_salary_wallet(u,w,ref,'credit-fixture-kyc',
 '[{"bank_code":"035","account_number":"0000000001","bank":"Test bank","account_name":"Fixture"}]');
 -- Synthetic, disposable SQL fixture for the trusted funding state machine.
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount)
 values(r,a,u,w,ref,'fixture',10000);
 begin
  perform public.capture_admin_wallet_credit(r);
  raise exception 'unconfirmed funding captured';
 exception when check_violation then null; end;
 update public.wallet_salary_funding set state='submitting',claimed_at=now() where id=r;
 perform public.confirm_wallet_funding(r,p,'salary_credit_'||r,ref,10000,paid);
 perform public.capture_admin_wallet_credit(r);
 perform public.capture_admin_wallet_credit(r);
 if (select count(*) from public.wallet_credit_inbox)<>1 or
 (select net_kobo from public.wallet_credit_inbox where payment_id=p) is not null
 then raise exception 'admin evidence incorrectly posted or assumed net'; end if;
 perform public.capture_bank_wallet_credit(e,b,u,w,ref,20000,200,'Recipient',paid);
 perform public.capture_bank_wallet_credit(e,b,u,w,ref,20000,200,'Recipient',paid);
 perform public.capture_bank_wallet_credit(e2,b,u,w,ref,20000,200,'Recipient',paid);
 if (select net_kobo from public.wallet_credit_inbox where payment_id=b)<>19800
 or (select count(*) from public.wallet_credit_event_ids)<>2 then raise exception 'net or dedup incorrect'; end if;
 begin
  perform public.capture_bank_wallet_credit(e,gen_random_uuid(),u,w,ref,20000,200,'Recipient',paid);
  raise exception 'reused event accepted';
 exception when check_violation then null; end;
 begin
  perform public.capture_bank_wallet_credit(gen_random_uuid(),b,u,w,ref,20001,200,'Recipient',paid);
  raise exception 'conflicting payment accepted';
 exception when check_violation then null; end;
 begin
  perform public.capture_bank_wallet_credit(gen_random_uuid(),p,u,w,ref,10000,0,'Organization',paid);
  raise exception 'cross-source duplicate accepted';
 exception when check_violation then null; end;
 begin
  perform public.capture_bank_wallet_credit(gen_random_uuid(),gen_random_uuid(),u,gen_random_uuid(),ref,10000,0,'Organization',paid);
  raise exception 'wrong wallet accepted';
 exception when check_violation then null; end;
 if (select count(*) from public.wallet_credit_inbox)<>2 then raise exception 'partial insert retained'; end if;
 if exists(select from public.salary_credits where user_id=u) or exists(select from public.journal where user_id=u)
 or exists(select from public.allocations where user_id=u) then raise exception 'premature financial posting'; end if;
end $$;
set local role authenticated;
do $$ begin
 if has_table_privilege('authenticated','public.wallet_credit_inbox','SELECT')
 or has_function_privilege('authenticated','public.capture_admin_wallet_credit(uuid)','EXECUTE')
 or has_function_privilege('anon','public.capture_bank_wallet_credit(uuid,uuid,uuid,uuid,text,bigint,bigint,text,timestamptz)','EXECUTE')
 then raise exception 'public evidence access'; end if;
end $$;
reset role;
select 'wallet credit inbox checks passed' as result;
rollback;
