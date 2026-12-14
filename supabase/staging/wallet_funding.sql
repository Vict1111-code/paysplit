-- Isolated CI candidate; do not deploy or connect routes until cutover.
create table public.wallet_salary_funding (
 id uuid primary key,
 actor uuid not null references auth.users(id),
 customer uuid not null references public.salary_wallet_registry(user_id),
 wallet_id uuid not null,
 wallet_reference text not null,
 review_revision text not null,
 reference text generated always as ('salary_credit_'||id::text) stored unique,
 amount bigint not null check(amount between 1 and 999999999999),
 narration text not null default 'PaySplit sandbox salary funding' check(narration='PaySplit sandbox salary funding'),
 state text not null default 'ready' check(state in ('ready','submitting','confirmed','cancelled')),
 provider_payment uuid unique,
 provider_paid_at timestamptz,
 funding_cycle date not null default (date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date),
 created_at timestamptz not null default clock_timestamp(),
 check(extract(day from funding_cycle)=1),
 claimed_at timestamptz,
 cancelled_at timestamptz,
 cancelled_by uuid references auth.users(id),
 cancellation_reason text check(cancellation_reason in ('stale_review','admin_withdrawal')),
 check((state='cancelled' and cancelled_at is not null and cancelled_by is not null and cancellation_reason is not null)
 or (state<>'cancelled' and cancelled_at is null and cancelled_by is null and cancellation_reason is null)),
 check((state in ('ready','cancelled') and claimed_at is null and provider_payment is null and provider_paid_at is null)
 or (state='submitting' and claimed_at is not null and provider_payment is null and provider_paid_at is null)
 or (state='confirmed' and claimed_at is not null and provider_payment is not null and provider_paid_at is not null))
);
-- One noncancelled request per Lagos month, plus one live claim across months.
create unique index wallet_funding_cycle on public.wallet_salary_funding(customer,funding_cycle) where state<>'cancelled';
create unique index wallet_funding_unresolved on public.wallet_salary_funding(customer) where state in ('ready','submitting');
alter table public.wallet_salary_funding enable row level security;
revoke all on public.wallet_salary_funding from public,anon,authenticated,service_role;
grant select,insert on public.wallet_salary_funding to service_role;
grant update(state,claimed_at,provider_payment,provider_paid_at) on public.wallet_salary_funding to service_role;

-- Reuse the existing verified admin-session authorization RPC; this does NOT use its legacy submit path.
create function public.prepare_wallet_funding(actor_id uuid,session_key uuid,owner_id uuid,
 request_id uuid,reviewed_wallet uuid,reviewed_revision text,amount_kobo bigint)
returns uuid language plpgsql security invoker set search_path='' as $$
declare review jsonb; wallet public.salary_wallet_registry; prior public.wallet_salary_funding;
begin
 review:=public.admin_console(actor_id,session_key,'customer',owner_id);
 if review->>'denied'='true' or review->'profile'->>'state' not in ('verified','active')
    or review->'profile'->>'state' is null or review->>'revision' is distinct from reviewed_revision
 then raise exception 'Admin review required' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into strict wallet from public.salary_wallet_registry where user_id=owner_id;
 if wallet.wallet_id is distinct from reviewed_wallet then raise exception 'Wallet review changed' using errcode='23514'; end if;
 if exists(select from public.admin_payins where customer=owner_id and state<>'failed')
 or exists(select from public.salary_credits where user_id=owner_id)
 or exists(select from public.journal where user_id=owner_id)
 then raise exception 'Legacy reconciliation required' using errcode='23514'; end if;
 select * into prior from public.wallet_salary_funding where id=request_id;
 if found then
   if prior.actor=actor_id and prior.customer=owner_id and prior.amount=amount_kobo
      and prior.wallet_id=reviewed_wallet and prior.review_revision=reviewed_revision then return prior.id; end if;
   raise exception 'Conflicting funding request' using errcode='23514';
 end if;
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount)
 values(request_id,actor_id,owner_id,wallet.wallet_id,wallet.wallet_reference,reviewed_revision,amount_kobo);
 return request_id;
end $$;

-- Atomic single-claim gate. There is intentionally no reset/retry transition.
create function public.claim_wallet_funding(actor_id uuid,session_key uuid,request_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare row_data public.wallet_salary_funding; review jsonb;
begin
 select * into row_data from public.wallet_salary_funding where id=request_id and actor=actor_id;
 if not found then return null; end if;
 review:=public.admin_console(actor_id,session_key,'customer',row_data.customer);
 if review->>'denied'='true' or review->>'revision' is distinct from row_data.review_revision
 or coalesce(review->'profile'->>'state','') not in ('verified','active')
 then return null; end if;
 if exists(select from public.admin_payins where customer=row_data.customer and state<>'failed')
 or exists(select from public.salary_credits where user_id=row_data.customer)
 or exists(select from public.journal where user_id=row_data.customer)
 then return null; end if;
 update public.wallet_salary_funding set state='submitting',claimed_at=clock_timestamp()
 where id=request_id and actor=actor_id and state='ready' returning * into row_data;
 if not found then return null; end if;
 return jsonb_build_object('id',row_data.id,'customer',row_data.customer,'wallet_id',row_data.wallet_id,
 'wallet_reference',row_data.wallet_reference,'reference',row_data.reference,'amount',row_data.amount,'narration',row_data.narration);
end $$;

-- Trusted server only, after strict provider adapter validation; no local salary credit here.
create function public.confirm_wallet_funding(request_id uuid,payment_id uuid,payment_reference text,
 payment_wallet text,amount_kobo bigint,paid_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare r public.wallet_salary_funding;
begin
 select * into strict r from public.wallet_salary_funding where id=request_id for update;
 if payment_id is null or paid_at is null or r.reference is distinct from payment_reference
 or r.wallet_reference is distinct from payment_wallet or r.amount is distinct from amount_kobo
 then raise exception 'Unmatched provider receipt' using errcode='23514'; end if;
 if r.state='confirmed' and r.provider_payment=payment_id and r.provider_paid_at=paid_at then return; end if;
 if r.state<>'submitting' then raise exception 'Invalid confirmation transition' using errcode='23514'; end if;
 update public.wallet_salary_funding set state='confirmed',provider_payment=payment_id,provider_paid_at=paid_at where id=request_id;
end $$;
revoke all on function public.prepare_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint),
 public.claim_wallet_funding(uuid,uuid,uuid),public.confirm_wallet_funding(uuid,uuid,text,text,bigint,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function public.prepare_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint),
 public.claim_wallet_funding(uuid,uuid,uuid),public.confirm_wallet_funding(uuid,uuid,text,text,bigint,timestamptz)
 to service_role;
