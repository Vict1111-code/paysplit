-- Staged only. Lease fences scheduled worker completion, not external writes.
create table public.wallet_recovery_queue(
 user_id uuid primary key references public.salary_wallet_registry(user_id),
 next_at timestamptz not null default clock_timestamp(),
 lease_token uuid,
 lease_until timestamptz,
 last_result text check(last_result in ('complete','held','error')),
 last_completed_at timestamptz,
 check((lease_token is null)=(lease_until is null))
);
alter table public.wallet_recovery_queue enable row level security;
revoke all on public.wallet_recovery_queue from public,anon,authenticated,service_role;
grant select,insert on public.wallet_recovery_queue to service_role;
grant update(next_at,lease_token,lease_until,last_result,last_completed_at) on public.wallet_recovery_queue to service_role;
create function public.claim_wallet_recovery_owner()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare q public.wallet_recovery_queue;
begin
 insert into public.wallet_recovery_queue(user_id)
 select w.user_id from public.salary_wallet_registry w join public.wallet_accounting_modes m on m.user_id=w.user_id
 where m.mode='wallet' on conflict(user_id) do nothing;
 select r.* into q from public.wallet_recovery_queue r join public.wallet_accounting_modes m on m.user_id=r.user_id
 where m.mode='wallet' and r.next_at<=clock_timestamp()
 and (r.lease_until is null or r.lease_until<=clock_timestamp())
 order by r.next_at,r.user_id limit 1 for update of r skip locked;
 if not found then return null; end if;
 update public.wallet_recovery_queue set lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '10 minutes'
 where user_id=q.user_id returning * into q;
 return jsonb_build_object('owner',q.user_id,'token',q.lease_token);
end $$;
create function public.finish_wallet_recovery_owner(owner_id uuid,token uuid,outcome text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if token is null or outcome is null or outcome not in ('complete','held','error') then return false; end if;
 update public.wallet_recovery_queue set lease_token=null,lease_until=null,last_result=outcome,
 last_completed_at=clock_timestamp(),next_at=clock_timestamp()+interval '15 minutes'
 where user_id=owner_id and lease_token=token and lease_until>clock_timestamp();
 return found;
end $$;
revoke all on function public.claim_wallet_recovery_owner(),public.finish_wallet_recovery_owner(uuid,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.claim_wallet_recovery_owner(),public.finish_wallet_recovery_owner(uuid,uuid,text) to service_role;
