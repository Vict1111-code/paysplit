-- CI-only: recovery of an existing claimed direct wallet funding request.
create table public.wallet_direct_credit_evidence (
 payment_id uuid primary key references public.wallet_credit_inbox(payment_id),
 movement_id uuid not null unique,
 request_id uuid not null unique references public.wallet_salary_funding(id),
 reference text not null unique,
 net_kobo bigint not null check(net_kobo between 1 and 999999999999),
 verified_at timestamptz not null default clock_timestamp()
);
alter table public.wallet_direct_credit_evidence enable row level security;
revoke all on public.wallet_direct_credit_evidence from public,anon,authenticated,service_role;
grant select,insert on public.wallet_direct_credit_evidence to service_role;

-- Trusted server only, after exact provider GET and matching wallet statement.
-- Confirmation, evidence, inbox and journal commit together or not at all.
create function public.recover_and_post_wallet_credit(request_id uuid,provider_id uuid,
 provider_reference text,provider_wallet text,amount_kobo bigint,paid timestamptz,
 statement_movement uuid,statement_reference text,statement_amount bigint,statement_fee bigint)
returns uuid language plpgsql security invoker set search_path='' as $$
declare f public.wallet_salary_funding; w public.salary_wallet_registry;
 e public.wallet_direct_credit_evidence; p public.wallet_posted_credits;
begin
 select * into strict f from public.wallet_salary_funding where id=request_id;
 perform pg_advisory_xact_lock(hashtextextended(f.customer::text,0));
 select * into strict f from public.wallet_salary_funding where id=request_id for update;
 select * into strict w from public.salary_wallet_registry where user_id=f.customer;
 if f.state not in ('submitting','confirmed') or f.claimed_at is null
 or f.wallet_id is distinct from w.wallet_id or f.wallet_reference is distinct from w.wallet_reference
 or f.reference is distinct from provider_reference or f.wallet_reference is distinct from provider_wallet
 or f.amount is distinct from amount_kobo or provider_id is null or paid is null
 or statement_movement is null or statement_reference is distinct from provider_reference
 or statement_amount is distinct from amount_kobo or statement_fee is distinct from 0::bigint
 then raise exception 'Unmatched direct credit evidence' using errcode='23514'; end if;
 perform public.confirm_wallet_funding(request_id,provider_id,provider_reference,provider_wallet,amount_kobo,paid);
 perform public.capture_admin_wallet_credit(request_id);
 insert into public.wallet_direct_credit_evidence(payment_id,movement_id,request_id,reference,net_kobo)
 values(provider_id,statement_movement,request_id,provider_reference,amount_kobo)
 on conflict(payment_id) do nothing;
 select * into strict e from public.wallet_direct_credit_evidence where payment_id=provider_id;
 if e.movement_id<>statement_movement or e.request_id<>request_id
 or e.reference<>provider_reference or e.net_kobo<>amount_kobo
 then raise exception 'Conflicting movement replay' using errcode='23514'; end if;
 insert into public.wallet_posted_credits(payment_id,user_id,net_kobo) values(provider_id,f.customer,amount_kobo)
 on conflict(payment_id) do nothing returning * into p;
 if not found then
  select * into strict p from public.wallet_posted_credits where payment_id=provider_id;
  if p.user_id<>f.customer or p.net_kobo<>amount_kobo
   or not exists(select from public.wallet_candidate_journal j where j.reference='deposit:'||provider_id
    and j.payment_id=provider_id and j.user_id=f.customer and j.debit='clearing' and j.credit='salary' and j.amount_kobo=amount_kobo)
  then raise exception 'Conflicting direct credit posting' using errcode='23514'; end if;
  return provider_id;
 end if;
 insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,amount_kobo)
 values('deposit:'||provider_id,provider_id,f.customer,'clearing','salary',amount_kobo);
 return provider_id;
end $$;
revoke all on function public.recover_and_post_wallet_credit(uuid,uuid,text,text,bigint,timestamptz,uuid,text,bigint,bigint)
 from public,anon,authenticated,service_role;
grant execute on function public.recover_and_post_wallet_credit(uuid,uuid,text,text,bigint,timestamptz,uuid,text,bigint,bigint) to service_role;
