begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
insert into public.profiles(user_id,country,phone) values(auth.uid(),'NG','+2348000000000');
insert into public.destinations(name,category,target_kobo) values('School','Education',5000),('Rent','Rent',null);
insert into public.split_rules(destination_id,name,priority,kind,amount,status)
 select id,name,2,'fixed',100,'draft' from public.destinations where name='Rent';
do $$ begin
 begin
  update public.split_rules set status='active' where name='Rent';
  raise exception 'activated without salary estimate';
 exception when check_violation then null; end;
end $$;
delete from public.split_rules where name='Rent';
update public.profiles set expected_kobo=10000;
insert into public.split_rules(destination_id,name,priority,kind,amount,status)
 select id,name,1,'percentage',6000,'active' from public.destinations where name='School';
do $$
begin
  begin
    insert into public.split_rules(destination_id,name,priority,kind,amount,status)
      select id,name,2,'fixed',4001,'active' from public.destinations where name='Rent';
    raise exception 'over-allocation';
  exception when check_violation then null; end;
  begin
    delete from public.destinations where name='School';
    raise exception 'deleted linked wallet';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.destinations(kind,name,category) values('beneficiary','Fake','Rent');
    raise exception 'bypassed resolution';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('invalid',auth.uid(),'clearing','salary',100);
    raise exception 'user posted funds';
  exception when insufficient_privilege then null; end;
end $$;
do $$ begin
 begin
  update public.profiles set expected_kobo=null;
  raise exception 'removed required salary estimate';
 exception when check_violation then null; end;
end $$;
set local role service_role;
insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('deposit-test',auth.uid(),'clearing','salary',100);
insert into public.journal(reference,user_id,debit,credit,amount_kobo,wallet_id)
 select 'move-test',user_id,'salary','wallet',70,id from public.destinations where name='School' and user_id=auth.uid();
do $$
begin
  begin
    insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('deposit-test',auth.uid(),'clearing','salary',100);
    raise exception 'duplicate deposit';
  exception when unique_violation then null; end;
  begin
    insert into public.journal(reference,user_id,debit,credit,amount_kobo) values('overdraft-test',auth.uid(),'salary','clearing',31);
    raise exception 'overdraft';
  exception when check_violation then null; end;
end $$;
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_number,account_name)
 values('00000000-0000-4000-8000-000000000010',auth.uid(),'beneficiary','Synthetic','Family','035','Test','0000000001','Synthetic');
insert into public.salary_credits(id,event_id,user_id,amount,paid_at,cycle,execution)
 values('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012',auth.uid(),100,now(),'2026-12-01','automatic'),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000014',auth.uid(),100,now(),'2026-12-01','additional');
insert into public.allocations(user_id,credit_id,destination_id,label,kind,priority,requested,available,state)
 values(auth.uid(),'00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000010','Synthetic','beneficiary',1,42,100,'succeeded'),
 (auth.uid(),'00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000010','Synthetic','beneficiary',1,15,100,'reversed');
set local role authenticated;
do $$ begin
 if (select total_sent from public.beneficiary_totals) is distinct from '42' then raise exception 'incorrect beneficiary total'; end if;
 if (select balance from public.wallet_balances) is distinct from '70' then raise exception 'incorrect balance'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
insert into public.profiles(user_id,country,phone) values(auth.uid(),'NG','+2348000000001');
do $$ begin
 if exists(select from public.destinations) or exists(select from public.split_rules)
 or exists(select from public.wallet_balances) or exists(select from public.journal) or exists(select from public.beneficiary_totals)
 then raise exception 'cross-user access'; end if;
end $$;
select 'financial checks passed' as result;
rollback;
