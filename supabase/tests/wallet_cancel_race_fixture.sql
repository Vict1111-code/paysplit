-- Isolated CI only; fresh wallet customer and two administrator identities.
begin;
insert into auth.users(id,email_confirmed_at) values
 ('a9000000-0000-4000-8000-000000000001',now()),
 ('a9000000-0000-4000-8000-000000000002',now()),
 ('a9000000-0000-4000-8000-000000000003',now());
insert into auth.sessions(id,user_id) values
 ('a9000000-0000-4000-8000-000000000004','a9000000-0000-4000-8000-000000000002'),
 ('a9000000-0000-4000-8000-000000000005','a9000000-0000-4000-8000-000000000003');
insert into paysplit_private.administrators(user_id,first_name,last_name) values
 ('a9000000-0000-4000-8000-000000000002','Synthetic','Admin'),
 ('a9000000-0000-4000-8000-000000000003','Synthetic','Other');
insert into public.profiles(user_id,country,phone,expected_kobo)
 values('a9000000-0000-4000-8000-000000000001','NG','+2348000000092',100000);
insert into public.onboarding(user_id,method,state,provider_ref)
 values('a9000000-0000-4000-8000-000000000001','bvn','verified','cancellation-race-fixture');
insert into public.destinations(id,user_id,kind,name,category)
 values('a9000000-0000-4000-8000-000000000007','a9000000-0000-4000-8000-000000000001','wallet','Lifecycle savings','Savings');
insert into public.split_rules(user_id,destination_id,name,priority,kind,amount,status)
 values('a9000000-0000-4000-8000-000000000001','a9000000-0000-4000-8000-000000000007','Lifecycle savings',1,'percentage',2500,'active');
set local role service_role;
select public.stage_salary_wallet('a9000000-0000-4000-8000-000000000001','a9000000-0000-4000-8000-000000000006',
 'salary_wallet_a9000000-0000-4000-8000-000000000001','cancellation-race-fixture',
 '[{"bank_code":"035","account_number":"0000000092","bank":"Fixture bank","account_name":"Fixture"}]');
reset role;
insert into public.wallet_accounting_modes(user_id,mode) values('a9000000-0000-4000-8000-000000000001','frozen');
update public.wallet_accounting_modes set mode='wallet' where user_id='a9000000-0000-4000-8000-000000000001';
commit;
