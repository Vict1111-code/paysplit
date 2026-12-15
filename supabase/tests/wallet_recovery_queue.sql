begin;
insert into auth.users(id) values ('a9000000-0000-4000-8000-000000000001'),('a9000000-0000-4000-8000-000000000002');
insert into public.profiles(user_id,country,phone) values
 ('a9000000-0000-4000-8000-000000000001','NG','+2348000000000'),('a9000000-0000-4000-8000-000000000002','NG','+2348000000001');
insert into public.onboarding(user_id,method,state,provider_ref) values
 ('a9000000-0000-4000-8000-000000000001','bvn','verified','worker-fixture-1'),('a9000000-0000-4000-8000-000000000002','bvn','verified','worker-fixture-2');
set local role service_role;
do $$ declare u uuid:='a9000000-0000-4000-8000-000000000001'; v uuid:='a9000000-0000-4000-8000-000000000002';
begin
 perform public.stage_salary_wallet(u,gen_random_uuid(),'salary_wallet_'||u,'worker-fixture-1','[{"bank_code":"035","account_number":"0000000001","bank":"Fixture","account_name":"Fixture"}]');
 perform public.stage_salary_wallet(v,gen_random_uuid(),'salary_wallet_'||v,'worker-fixture-2','[{"bank_code":"035","account_number":"0000000002","bank":"Fixture","account_name":"Fixture"}]');
 if public.claim_wallet_recovery_owner() is not null then raise exception 'Legacy owner selected'; end if;
 if public.wallet_recovery_health()->>'owners' is distinct from '0' then raise exception 'Legacy included in health'; end if;
end $$;
reset role;
insert into public.wallet_accounting_modes(user_id,mode) values
 ('a9000000-0000-4000-8000-000000000001','frozen'),('a9000000-0000-4000-8000-000000000002','frozen');
update public.wallet_accounting_modes set mode='wallet' where user_id='a9000000-0000-4000-8000-000000000001';
set local role service_role;
do $$ declare u uuid:='a9000000-0000-4000-8000-000000000001'; c jsonb; t uuid; c2 jsonb;
begin
 if public.wallet_recovery_health()->>'unqueued' is distinct from '1' or public.wallet_recovery_health()->>'due' is distinct from '1' then raise exception 'Unqueued owner missing from health'; end if;
 c:=public.claim_wallet_recovery_owner(); t:=(c->>'token')::uuid;
 if c->>'owner' is distinct from u::text or t is null then raise exception 'Wallet owner not selected'; end if;
 if public.claim_wallet_recovery_owner() is not null then raise exception 'Duplicate lease or frozen owner selected'; end if;
 if public.wallet_recovery_health()->>'leased' is distinct from '1' then raise exception 'Active lease not counted'; end if;
 if public.finish_wallet_recovery_owner(u,gen_random_uuid(),'complete') then raise exception 'Wrong token accepted'; end if;
 update public.wallet_recovery_queue set lease_until=clock_timestamp()-interval '1 second' where user_id=u;
 if public.finish_wallet_recovery_owner(u,t,'complete') then raise exception 'Expired token accepted'; end if;
 if public.wallet_recovery_health()->>'expired' is distinct from '1' then raise exception 'Expired lease not counted'; end if;
 c2:=public.claim_wallet_recovery_owner();
 if c2->>'owner' is distinct from u::text or c2->>'token' is null or c2->>'token'=t::text then raise exception 'Lease not renewed'; end if;
 if public.finish_wallet_recovery_owner(u,t,'complete') then raise exception 'Stale worker completed'; end if;
 if not public.finish_wallet_recovery_owner(u,(c2->>'token')::uuid,'held') then raise exception 'Valid finish failed'; end if;
 if public.claim_wallet_recovery_owner() is not null then raise exception 'Due time ignored'; end if;
 if public.wallet_recovery_health()->>'last_held' is distinct from '1' or public.wallet_recovery_health()->>'due' is distinct from '0' then raise exception 'Held result health mismatch'; end if;
 if not exists(select from public.wallet_recovery_queue where user_id=u and last_result='held' and lease_token is null) then raise exception 'Outcome not recorded'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.wallet_recovery_health()','EXECUTE') or has_function_privilege('authenticated','public.wallet_recovery_health()','EXECUTE')
 or has_function_privilege('authenticated','public.claim_wallet_recovery_owner()','EXECUTE')
 or has_table_privilege('anon','public.wallet_recovery_queue','SELECT') then raise exception 'Worker queue exposed'; end if;
end $$;
select 'wallet recovery worker lease checks passed' as result;
rollback;
