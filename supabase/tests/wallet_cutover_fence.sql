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
select 'wallet cutover fence checks passed' as result;
rollback;
