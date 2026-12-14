begin;
insert into auth.users(id,email_confirmed_at) values
 ('30000000-0000-4000-8000-000000000001',now()),
 ('30000000-0000-4000-8000-000000000002',now());
insert into auth.sessions(id,user_id) values('30000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000001');
insert into paysplit_private.administrators(user_id,first_name,last_name)
 values('30000000-0000-4000-8000-000000000001','Synthetic','Operator');
insert into public.profiles(user_id,country,phone)
 values('30000000-0000-4000-8000-000000000002','NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref)
 values('30000000-0000-4000-8000-000000000002','bvn','verified','test-kyc');
set local role service_role;
do $$
declare a uuid:='30000000-0000-4000-8000-000000000001';
 u uuid:='30000000-0000-4000-8000-000000000002';
 s uuid:='30000000-0000-4000-8000-000000000003';
 w uuid:='30000000-0000-4000-8000-000000000004';
 req uuid:='30000000-0000-4000-8000-000000000005';
 p uuid:='30000000-0000-4000-8000-000000000006';
 rev text; c jsonb; paid timestamptz:=now();
begin
 perform public.stage_salary_wallet(u,w,'salary_wallet_'||u,'test-kyc',
 '[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 rev:=public.admin_console(a,s,'customer',u)->>'revision';
 begin
  perform public.prepare_wallet_funding(u,s,u,req,w,rev,10000);
  raise exception 'nonadmin prepared funding';
 exception when check_violation then null; end;
 begin
  perform public.prepare_wallet_funding(a,s,u,req,w,'stale',10000);
  raise exception 'stale review accepted';
 exception when check_violation then null; end;
 if public.prepare_wallet_funding(a,s,u,req,w,rev,10000)<>req then raise exception 'prepare failed'; end if;
 if public.prepare_wallet_funding(a,s,u,req,w,rev,10000)<>req then raise exception 'idempotent prepare failed'; end if;
 begin
  perform public.prepare_wallet_funding(a,s,u,req,w,rev,10001);
  raise exception 'mutable amount';
 exception when check_violation then null; end;
 begin
  perform public.prepare_wallet_funding(a,s,u,gen_random_uuid(),w,rev,10000);
  raise exception 'duplicate customer request';
 exception when unique_violation then null; end;
 if public.claim_wallet_funding(a,gen_random_uuid(),req) is not null then raise exception 'invalid session claimed'; end if;
 begin
  perform public.confirm_wallet_funding(req,p,'salary_credit_'||req,'salary_wallet_'||u,10000,paid);
  raise exception 'confirmed without claim';
 exception when check_violation then null; end;
 c:=public.claim_wallet_funding(a,s,req);
 if c->>'reference' is distinct from 'salary_credit_'||req then raise exception 'missing claim'; end if;
 if public.claim_wallet_funding(a,s,req) is not null then raise exception 'double claim'; end if;
 begin
  perform public.confirm_wallet_funding(req,p,'salary_credit_'||req,'salary_wallet_'||u,9999,paid);
  raise exception 'wrong amount confirmed';
 exception when check_violation then null; end;
 if (select state from public.wallet_salary_funding where id=req)<>'submitting' then raise exception 'ambiguous request changed'; end if;
 perform public.confirm_wallet_funding(req,p,'salary_credit_'||req,'salary_wallet_'||u,10000,paid);
 perform public.confirm_wallet_funding(req,p,'salary_credit_'||req,'salary_wallet_'||u,10000,paid);
 if (select state from public.wallet_salary_funding where id=req)<>'confirmed' then raise exception 'confirmation not stored'; end if;
 if exists(select from public.salary_credits where user_id=u) or exists(select from public.journal where user_id=u)
 then raise exception 'premature financial posting'; end if;
 begin
  update public.wallet_salary_funding set amount=10001 where id=req;
  raise exception 'amount updated';
 exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
do $$ begin
 if has_table_privilege('authenticated','public.wallet_salary_funding','SELECT') or
 has_function_privilege('authenticated','public.claim_wallet_funding(uuid,uuid,uuid)','EXECUTE') or
 has_function_privilege('anon','public.confirm_wallet_funding(uuid,uuid,text,text,bigint,timestamptz)','EXECUTE')
 then raise exception 'public funding access'; end if;
end $$;
reset role;
select 'wallet funding checks passed' as result;
rollback;
