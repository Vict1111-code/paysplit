begin;
insert into auth.users (id) values
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
insert into public.profiles(user_id,country,phone) values(auth.uid(),'NG','+2348000000000');
insert into public.profiles(user_id,country,phone) values(auth.uid(),'NG','+2348000000001')
on conflict(user_id) do update set user_id=excluded.user_id, country=excluded.country, phone=excluded.phone;
do $$
begin
  if (select count(*) from public.profiles where phone='+2348000000001') <> 1 then raise exception 'owner upsert failed'; end if;
  begin
    update public.profiles set phone='123';
    raise exception 'invalid phone accepted';
  exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$
begin
  if exists(select from public.profiles) then raise exception 'cross-user read'; end if;
  update public.profiles set phone='+2348000000002';
  if found then raise exception 'cross-user write'; end if;
  begin
    insert into public.profiles(user_id,country,phone) values('00000000-0000-4000-8000-000000000001','NG','+2348000000002');
    raise exception 'cross-user insert';
  exception when insufficient_privilege then null; end;
end $$;
insert into public.profiles(user_id,country,phone) values(auth.uid(),'NG','+2348000000002');
set local role anon;
do $$
begin
  begin
    perform 1 from public.profiles;
    raise exception 'anonymous read';
  exception when insufficient_privilege then null; end;
end $$;
select 'profile tests passed' as result;
rollback;
