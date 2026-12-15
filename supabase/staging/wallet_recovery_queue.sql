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

-- Select the oldest unresolved request, not the oldest historical receipt.
-- Fully posted historical funding must not starve recovery of new months.
create function public.next_wallet_funding_recovery(owner_id uuid)
returns uuid language sql stable security invoker set search_path='' as $$
 select f.id from public.wallet_salary_funding f
 where f.customer=owner_id and f.state in ('submitting','confirmed')
 and not public.wallet_funding_is_posted(f.id)
 and public.wallet_accounting_mode(owner_id)='wallet'
 order by f.created_at,f.id limit 1
$$;
-- Cheap advisory eligibility check, not financial authorization. The
-- allocation RPC independently verifies the authoritative locked snapshot.
create function public.wallet_savings_worker_candidate(owner_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare current_cycle date; first_payment uuid; w public.salary_wallet_registry;
begin
 if owner_id is null or public.wallet_accounting_mode(owner_id)<>'wallet' then
  return jsonb_build_object('state','held'); end if;
 select * into w from public.salary_wallet_registry where user_id=owner_id;
 if not found then return jsonb_build_object('state','held'); end if;
 current_cycle:=date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date;
 if exists(select from public.wallet_split_runs r where r.user_id=owner_id and r.cycle=current_cycle)
 then return jsonb_build_object('state','idle'); end if;
 select c.payment_id into first_payment from public.wallet_credit_inbox c where c.user_id=owner_id
 and date_trunc('month',c.paid_at at time zone 'Africa/Lagos')::date=current_cycle
 order by c.paid_at,c.payment_id limit 1;
 if first_payment is null then return jsonb_build_object('state','idle'); end if;
 if not exists(select from public.wallet_posted_credits p where p.payment_id=first_payment and p.user_id=owner_id)
 then return jsonb_build_object('state','held'); end if;
 if not exists(select from public.split_rules r where r.user_id=owner_id and r.status='active')
 then return jsonb_build_object('state','idle'); end if;
 if exists(select from public.split_rules r left join public.destinations d on d.user_id=r.user_id and d.id=r.destination_id
 where r.user_id=owner_id and r.status='active' and d.kind is distinct from 'wallet')
 then return jsonb_build_object('state','beneficiary_held'); end if;
 return jsonb_build_object('state','eligible','owner',owner_id,'wallet_id',w.wallet_id,'wallet_reference',w.wallet_reference);
end $$;
revoke all on function public.next_wallet_funding_recovery(uuid),public.wallet_savings_worker_candidate(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.next_wallet_funding_recovery(uuid),public.wallet_savings_worker_candidate(uuid) to service_role;

-- Service-only aggregate health. No account IDs, tokens, amounts or references.
create function public.wallet_recovery_health()
returns jsonb language sql volatile security invoker set search_path='' as $$
 with instant as materialized (select clock_timestamp() as ts), q as (
  select r.user_id,r.next_at,r.lease_until,r.last_result
  from public.wallet_accounting_modes m join public.salary_wallet_registry w on w.user_id=m.user_id
  left join public.wallet_recovery_queue r on r.user_id=m.user_id
  where m.mode='wallet'
 )
 select jsonb_build_object(
 'owners',count(*),
 'unqueued',count(*) filter(where user_id is null),
 'due',count(*) filter(where user_id is null or (next_at<=ts and (lease_until is null or lease_until<=ts))),
 'leased',count(*) filter(where lease_until>ts),
 'expired',count(*) filter(where lease_until<=ts),
 'last_held',count(*) filter(where last_result='held'),
 'last_error',count(*) filter(where last_result='error'),
 'oldest_due_seconds',coalesce(greatest(0,max(extract(epoch from ts-next_at)) filter(where next_at<=ts and (lease_until is null or lease_until<=ts))),0)::bigint
 ) from q cross join instant
$$;
revoke all on function public.wallet_recovery_health() from public,anon,authenticated,service_role;
grant execute on function public.wallet_recovery_health() to service_role;
