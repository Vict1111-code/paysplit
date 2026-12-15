-- Committed synthetic fixture for independent CI sessions. Isolated DB only.
begin;
insert into auth.users(id,email_confirmed_at) values ('ae000000-0000-4000-8000-000000000001',now());
insert into public.profiles(user_id,country,phone,expected_kobo)
 values('ae000000-0000-4000-8000-000000000001','NG','+2348000000000',10000);
insert into public.onboarding(user_id,method,state,provider_ref)
 values('ae000000-0000-4000-8000-000000000001','bvn','verified','concurrency-fixture');
insert into public.destinations(id,user_id,kind,name,category)
 values('ae000000-0000-4000-8000-000000000003','ae000000-0000-4000-8000-000000000001','wallet','Concurrent savings','Savings');
insert into public.split_rules(user_id,destination_id,name,priority,kind,amount,status)
 values('ae000000-0000-4000-8000-000000000001','ae000000-0000-4000-8000-000000000003','Concurrent savings',1,'fixed',2000,'active');
set local role service_role;
select public.stage_salary_wallet('ae000000-0000-4000-8000-000000000001','ae000000-0000-4000-8000-000000000002',
 'salary_wallet_ae000000-0000-4000-8000-000000000001','concurrency-fixture',
 '[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
reset role;
insert into public.wallet_accounting_modes(user_id,mode) values('ae000000-0000-4000-8000-000000000001','frozen');
update public.wallet_accounting_modes set mode='wallet' where user_id='ae000000-0000-4000-8000-000000000001';
set local role service_role;
select public.recover_and_post_bank_topup('ae000000-0000-4000-8000-000000000004','ae000000-0000-4000-8000-000000000005',
 'concurrency-fixture-credit','ae000000-0000-4000-8000-000000000001','ae000000-0000-4000-8000-000000000002',
 'salary_wallet_ae000000-0000-4000-8000-000000000001',10000,0,'Organization',10000,clock_timestamp(),clock_timestamp());
commit;
