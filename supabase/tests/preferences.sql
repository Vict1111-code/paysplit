begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
set local role authenticated;
insert into public.profiles(user_id,phone,country,split_emails) values(auth.uid(),'+2348000000000','NG',false)
on conflict(user_id) do update set split_emails=excluded.split_emails;
set local role service_role;
insert into public.notifications(id,user_id,message) values
 ('plan:sample',auth.uid(),'Summary'), ('failed:sample',auth.uid(),'Service alert');
do $$ begin
 if (select email_state from public.notifications where id='plan:sample') is distinct from 'suppressed'
 or (select email_state from public.notifications where id='failed:sample') is distinct from 'queued'
 then raise exception 'Incorrect notification routing'; end if;
end $$;
select 'preferences passed' as result;
rollback;
