begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
insert into public.profiles(user_id,country,phone) values(auth.uid(),'NG','+2348000000000');
insert into public.onboarding(user_id,method,state,provider_ref,account_id,bank,account_name,account_number)
 values(auth.uid(),'nin','active','test-ref','account-fixture','Example','Sandbox','0000000000');
insert into public.destinations(name,category) values('Rent','Rent'),('Emergency','Emergency');
insert into public.destinations(kind,name,category,bank_code,bank,account_name,account_number)
 values('beneficiary','Family','Family','000','Example','Example','0000000000');
insert into public.split_rules(destination_id,name,priority,kind,amount,status)
 select id,name,case name when 'Rent' then 1 when 'Emergency' then 2 else 3 end,
 case when name='Family' then 'percentage' else 'fixed' end,
 case name when 'Rent' then 5000 when 'Emergency' then 6000 else 3000 end,'active'
 from public.destinations where user_id=auth.uid();
set local role authenticated;
do $$ begin
 if has_function_privilege(current_user,'public.receive_salary(uuid,uuid,text,bigint,timestamptz)','execute')
 then raise exception 'Client can forge deposits'; end if;
end $$;
set local role service_role;
do $$
declare p uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); op uuid; preview jsonb;
begin
 perform public.receive_salary(gen_random_uuid(),p,'account-fixture',10000,'2026-01-01T00:00Z');
 perform public.receive_salary(gen_random_uuid(),p,'account-fixture',10000,'2026-01-01T00:00Z');
 select id into strict op from public.allocations where credit_id=p and state='queued' and requested=3000;
 if (select count(*) from public.allocations where credit_id=p)<>3 or
   not exists(select from public.allocations where credit_id=p and state='skipped' and available=5000)
 then raise exception 'Incorrect split'; end if;
 begin
   insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('over-test',auth.uid(),'salary','clearing',2001);
   raise exception 'Spent reservation';
 exception when check_violation then null; end;
 update public.allocations set state='pending' where id=op;
 perform public.settle_payout(op,'succeeded');
 perform public.settle_payout(op,'succeeded');
 perform public.settle_payout(op,'reversed');
 if (select count(*) from public.journal where user_id=auth.uid())<>4 then raise exception 'Journal mismatch'; end if;
 perform public.receive_salary(gen_random_uuid(),gen_random_uuid(),'account-fixture',10000,'2026-01-03T00:00Z');
 if not exists(select from public.salary_credits where user_id=auth.uid() and execution='additional')
 then raise exception 'Month replay'; end if;
 update public.split_rules set status='paused' where user_id=auth.uid();
 perform public.receive_salary(gen_random_uuid(),second_id,'account-fixture',10000,'2026-01-31T23:30Z');
 update public.split_rules set status='active' where user_id=auth.uid();
 preview:=public.plan_credit(auth.uid(),second_id,'preview');
 begin
   perform public.plan_credit(auth.uid(),second_id,'manual','[]');
   raise exception 'Stale review accepted';
 exception when raise_exception then if sqlerrm<>'Review changed' then raise; end if; end;
 perform public.plan_credit(auth.uid(),second_id,'manual',preview);
 update public.allocations set state='pending' where credit_id=second_id and state='queued' returning id into op;
 perform public.settle_payout(op,'failed');
end $$;
set local role authenticated;
do $$ begin
 if (select remaining from public.salary_summary) is distinct from '20000' then raise exception 'Bad summary'; end if;
end $$;
select 'payment checks passed' as result;
rollback;
