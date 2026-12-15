begin;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
insert into public.profiles(user_id,country,phone) values('00000000-0000-4000-8000-000000000001','NG','+2348000000000');
set local role service_role;
insert into public.onboarding(user_id,provider_ref,state,method)
values ('00000000-0000-4000-8000-000000000001','test-only','started','nin');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$
begin
  update public.profiles set payday=31 where user_id=auth.uid();
  if not found then raise exception 'payday update denied'; end if;
  if (select count(user_id) from public.onboarding where state='started') <> 1 then raise exception 'owner denied'; end if;
  begin
    update public.profiles set payday=32;
    raise exception 'invalid date accepted';
  exception when check_violation then null; end;
  begin
    perform session_code from public.onboarding;
    raise exception 'session code exposed';
  exception when insufficient_privilege then null; end;
  begin
    update public.onboarding set state='verified';
    raise exception 'self approval allowed';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$
begin
  if exists(select account_number from public.onboarding) then raise exception 'cross-user read'; end if;
end $$;
select 'passed' as result;
rollback;
