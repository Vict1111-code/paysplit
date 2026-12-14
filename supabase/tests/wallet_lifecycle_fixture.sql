-- Isolated CI only; fresh wallet customer and two administrator identities.
begin;
insert into auth.users(id,email_confirmed_at) values
 ('af000000-0000-4000-8000-000000000001',now()),
 ('af000000-0000-4000-8000-000000000002',now()),
 ('af000000-0000-4000-8000-000000000003',now());
insert into auth.sessions(id,user_id) values
 ('af000000-0000-4000-8000-000000000004','af000000-0000-4000-8000-000000000002'),
 ('af000000-0000-4000-8000-000000000005','af000000-0000-4000-8000-000000000003');
insert into paysplit_private.administrators(user_id,first_name,last_name) values
 ('af000000-0000-4000-8000-000000000002','Synthetic','Admin'),
 ('af000000-0000-4000-8000-000000000003','Synthetic','Other');
insert into public.profiles(user_id,country,phone,expected_kobo)
 values('af000000-0000-4000-8000-000000000001','NG','+2348000000091',100000);
insert into public.onboarding(user_id,method,state,provider_ref)
 values('af000000-0000-4000-8000-000000000001','bvn','verified','lifecycle-fixture');
insert into public.destinations(id,user_id,kind,name,category)
 values('af000000-0000-4000-8000-000000000007','af000000-0000-4000-8000-000000000001','wallet','Lifecycle savings','Savings');
insert into public.split_rules(user_id,destination_id,name,priority,kind,amount,status)
 values('af000000-0000-4000-8000-000000000001','af000000-0000-4000-8000-000000000007','Lifecycle savings',1,'percentage',2500,'active');
set local role service_role;
select public.stage_salary_wallet('af000000-0000-4000-8000-000000000001','af000000-0000-4000-8000-000000000006',
 'salary_wallet_af000000-0000-4000-8000-000000000001','lifecycle-fixture',
 '[{"bank_code":"035","account_number":"0000000091","bank":"Fixture bank","account_name":"Fixture"}]');
reset role;
insert into public.wallet_accounting_modes(user_id,mode) values('af000000-0000-4000-8000-000000000001','frozen');
update public.wallet_accounting_modes set mode='wallet' where user_id='af000000-0000-4000-8000-000000000001';
commit;
