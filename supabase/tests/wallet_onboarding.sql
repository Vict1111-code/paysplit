-- Isolated synthetic fresh enrollment, no provider network.
begin;
insert into auth.users(id,email_confirmed_at) values('b5100000-0000-4000-8000-000000000001',now()),('b5100000-0000-4000-8000-000000000002',now());
insert into public.profiles(user_id,country,phone) values('b5100000-0000-4000-8000-000000000001','NG','+2348000000951'),('b5100000-0000-4000-8000-000000000002','NG','+2348000000952');
insert into public.onboarding(user_id,method,state,provider_ref) values('b5100000-0000-4000-8000-000000000002','bvn','verified','old-fixture');
set local role service_role;
do $$
declare u uuid:='b5100000-0000-4000-8000-000000000001'; v uuid:='b5100000-0000-4000-8000-000000000002'; w uuid:='b5100000-0000-4000-8000-000000000003'; b jsonb:='[{"bank_code":"035","account_number":"0000000951","bank":"Fixture","account_name":"Fixture"}]';
begin
 if public.begin_wallet_onboarding(v) then raise exception 'Legacy attempt enrolled'; end if;
 if not public.begin_wallet_onboarding(u) then raise exception 'Fresh enrollment claim failed'; end if;
 if public.wallet_accounting_mode(u)<>'frozen' then raise exception 'Fresh enrollment mode failed'; end if;
 if public.claim_wallet_onboarding(u,'fresh-fixture','bvn')<>'held' then raise exception 'Unverified claim'; end if;
 insert into public.onboarding(user_id,method,state,provider_ref) values(u,'bvn','verified','fresh-fixture');
 if public.claim_wallet_onboarding(u,'fresh-fixture','bvn')<>'claimed' then raise exception 'Claim failed'; end if;
 if public.claim_wallet_onboarding(u,'fresh-fixture','bvn')<>'recover' or public.claim_wallet_onboarding(u,'wrong','bvn')<>'held' then raise exception 'Unsafe repeat'; end if;
 if not public.complete_wallet_onboarding(u,'fresh-fixture','bvn',w,b) then raise exception 'Activation failed'; end if;
 if public.wallet_accounting_mode(u)<>'wallet' then raise exception 'Activation mode failed'; end if;
 if not public.complete_wallet_onboarding(u,'fresh-fixture','bvn',w,b) then raise exception 'Replay failed'; end if;
 if public.claim_wallet_onboarding(u,'fresh-fixture','bvn')<>'held' then raise exception 'Completed claim repeated'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.begin_wallet_onboarding(uuid)','EXECUTE') or has_table_privilege('service_role','public.wallet_onboarding_intents','INSERT') then raise exception 'Enrollment bypass'; end if;
end $$;
rollback;
