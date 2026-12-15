begin;
do $$
declare a uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 req uuid:=gen_random_uuid(); details jsonb; input jsonb;
begin
 insert into auth.users(id,email_confirmed_at,raw_user_meta_data)
 values(a,now(),'{}'),(u,now(),'{"admin":true}');
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sid,a,now(),now());
 insert into paysplit_private.administrators(user_id,first_name,last_name) values(a,'Sample','Admin');
 if has_function_privilege('authenticated','public.admin_console(uuid,uuid,text,uuid,jsonb)','execute')
 or has_table_privilege('authenticated','public.admin_payins','SELECT') then raise exception 'Exposed data'; end if;
 if public.admin_console(u,sid,'overview')->>'denied' is distinct from 'true' then raise exception 'user escalated'; end if;
 if public.admin_console(a,gen_random_uuid(),'overview')->>'denied' is distinct from 'true' then raise exception 'stale session'; end if;
 insert into public.profiles(user_id,phone,country) values(u,'+2348000000000','NG');
 if (public.admin_console(a,sid,'customer',u)->'profile'->'expected_kobo') is distinct from 'null'::jsonb then raise exception 'Unset salary must be null'; end if;
 update public.profiles set expected_kobo=25000000 where user_id=u;
 if (public.admin_console(a,sid,'customer',u)->'profile'->>'expected_kobo') is distinct from '25000000' then raise exception 'Missing expected salary in customer details'; end if;
 if not exists(select from jsonb_array_elements(public.admin_console(a,sid,'overview')->'customers') c where c->>'id'=u::text and c->>'expected_kobo'='25000000') then raise exception 'Missing expected salary in customer directory'; end if;
 if has_schema_privilege('authenticated','paysplit_private','USAGE') or has_table_privilege('authenticated','paysplit_private.customers','SELECT') or has_table_privilege('anon','paysplit_private.customers','SELECT') then raise exception 'Private salary view exposed'; end if;
 details:=public.admin_console(a,sid,'customer',u);
 input:=jsonb_build_object('id',req,'amount',10000,'revision',details->>'revision');
 if public.admin_console(a,sid,'submit',u,input)->>'blocked' is distinct from 'true' then raise exception 'ineligible'; end if;
 insert into public.onboarding(user_id,method,state,provider_ref,account_id,bank_code,account_number,bank,account_name)
 values(u,'nin','active',gen_random_uuid()::text,gen_random_uuid()::text,'000','0123456789','Example','Test');
 if public.admin_console(a,sid,'submit',u,input)->>'blocked' is distinct from 'true' then raise exception 'stale review'; end if;
 details:=public.admin_console(a,sid,'customer',u);
 if details::text like '%0123456789%' or details::text like '%2348000000000%' then raise exception 'unmasked'; end if;
 input:=input||jsonb_build_object('revision',details->>'revision');
 if public.admin_console(a,sid,'submit',u,input)->>'id' is distinct from req::text then raise exception 'missing request'; end if;
 if public.admin_console(a,sid,'submit',u,input)->>'blocked' is distinct from 'true' then raise exception 'duplicate'; end if;
 if exists(select from public.salary_credits where user_id=u) then raise exception 'unconfirmed credit'; end if;
 if public.admin_console(a,sid,'overview')::text like '%0123456789%' then raise exception 'account exposed'; end if;
 perform public.admin_console(a,sid,'settings',null,'{"first":"Updated","last":"Admin","phone":"+2348000000000"}');
 if not exists(select from paysplit_private.audit where actor=a and action='settings') then raise exception 'audit missing'; end if;
end $$;
select 'admin checks passed' as result;
rollback;
