begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
insert into public.profiles(user_id,country,phone) values
 ('10000000-0000-4000-8000-000000000001','NG','+2348000000001'),
 ('10000000-0000-4000-8000-000000000002','NG','+2348000000002'),
 ('10000000-0000-4000-8000-000000000003','NG','+2348000000003');
insert into public.onboarding(user_id,method,state,provider_ref) values
 ('10000000-0000-4000-8000-000000000001','bvn','verified','fixture-kyc-1'),
 ('10000000-0000-4000-8000-000000000002','bvn','verified','fixture-kyc-2'),
 ('10000000-0000-4000-8000-000000000003','nin','started','fixture-kyc-3');
set local role service_role;
do $$
declare u uuid:='10000000-0000-4000-8000-000000000001';
 u2 uuid:='10000000-0000-4000-8000-000000000002';
 u3 uuid:='10000000-0000-4000-8000-000000000003';
 w uuid:='20000000-0000-4000-8000-000000000001';
 w2 uuid:='20000000-0000-4000-8000-000000000002';
 banks jsonb:='[{"bank_code":"035","account_number":"0000000001","bank":"Synthetic bank","account_name":"Fixture customer"}]';
begin
 perform public.stage_salary_wallet(u,w,'salary_wallet_'||u,'fixture-kyc-1',banks);
 perform public.stage_salary_wallet(u,w,'salary_wallet_'||u,'fixture-kyc-1',banks);
 if (select count(*) from public.salary_wallet_registry)<>1 or
    (select count(*) from public.salary_wallet_bank_accounts)<>1 then raise exception 'duplicate staging'; end if;
 if (select state from public.onboarding where user_id=u)<>'verified' then raise exception 'activated during staging'; end if;
 begin
  perform public.stage_salary_wallet(u,w2,'salary_wallet_'||u,'fixture-kyc-1',banks);
  raise exception 'conflicting provider ID accepted';
 exception when check_violation then null; end;
 begin
  perform public.stage_salary_wallet(u2,w,'salary_wallet_'||u2,'fixture-kyc-2',banks);
  raise exception 'cross-owner wallet reuse';
 exception when unique_violation then null; end;
 begin
  perform public.stage_salary_wallet(u2,w2,'salary_wallet_'||u2,'fixture-kyc-2',banks);
  raise exception 'cross-owner bank reuse';
 exception when unique_violation then null; end;
 if exists(select from public.salary_wallet_registry where user_id=u2) then raise exception 'partial registry write'; end if;
 begin
  perform public.stage_salary_wallet(u2,w2,'salary_wallet_'||u2,'wrong-kyc',banks);
  raise exception 'mismatched verification';
 exception when check_violation then null; end;
 begin
  perform public.stage_salary_wallet(u3,w2,'salary_wallet_'||u3,'fixture-kyc-3',banks);
  raise exception 'unverified user';
 exception when check_violation then null; end;
 insert into public.journal(reference,user_id,debit,credit,amount_kobo)
  values('registry-fixture',u2,'clearing','salary',100);
 begin
  perform public.stage_salary_wallet(u2,w2,'salary_wallet_'||u2,'fixture-kyc-2',banks);
  raise exception 'legacy funds ignored';
 exception when check_violation then null; end;
 begin
  update public.salary_wallet_registry set wallet_id=w2 where user_id=u;
  raise exception 'registry mutated';
 exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$ begin
 begin
  perform count(*) from public.salary_wallet_registry;
  raise exception 'registry exposed';
 exception when insufficient_privilege then null; end;
 begin
  perform count(*) from public.salary_wallet_bank_accounts;
  raise exception 'bank registry exposed';
 exception when insufficient_privilege then null; end;
 begin
  perform public.stage_salary_wallet(auth.uid(),'20000000-0000-4000-8000-000000000003','salary_wallet_'||auth.uid(),'fixture-kyc-1','[]');
  raise exception 'public staging allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin
  perform count(*) from public.salary_wallet_registry;
  raise exception 'anonymous registry access';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'wallet registry checks passed' as result;
rollback;
