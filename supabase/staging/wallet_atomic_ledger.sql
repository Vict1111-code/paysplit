-- CI-only candidate; never enable alongside legacy dispatch without cutover.
create table public.wallet_posted_credits (
 payment_id uuid primary key references public.wallet_credit_inbox(payment_id),
 user_id uuid not null references public.salary_wallet_registry(user_id),
 net_kobo bigint not null check(net_kobo between 0 and 999999999999),
 posted_at timestamptz not null default clock_timestamp(),
 unique(payment_id,user_id)
);
create table public.wallet_payout_reservations (
 id uuid primary key,
 payment_id uuid not null,
 user_id uuid not null,
 destination_id uuid not null,
 wallet_reference text not null check(wallet_reference='salary_wallet_'||user_id::text),
 reference text generated always as ('wallet_payout_'||id::text) stored unique,
 bank_code text not null,
 account_number text not null check(account_number ~ '^[0-9]{10}$'),
 account_name text not null,
 amount bigint not null check(amount between 100 and 10000000000),
 fee_budget bigint not null check(fee_budget between 0 and 999999999999),
 fee_policy_ref text not null check(length(btrim(fee_policy_ref)) between 1 and 200),
 state text not null default 'reserved' check(state in ('reserved','submitting','pending','processing','succeeded','failed','reversed')),
 provider_payment uuid unique,
 actual_fee bigint check(actual_fee between 0 and fee_budget),
 retained_fee bigint check(retained_fee in (0,actual_fee)),
 claimed_at timestamptz,
 unique(payment_id,destination_id),
 foreign key(payment_id,user_id) references public.wallet_posted_credits(payment_id,user_id),
 foreign key(user_id,destination_id) references public.destinations(user_id,id),
 check((state='reserved' and claimed_at is null and provider_payment is null and actual_fee is null and retained_fee is null)
 or (state='submitting' and claimed_at is not null and provider_payment is null and actual_fee is null and retained_fee is null)
 or (state in ('pending','processing','succeeded','failed') and claimed_at is not null and provider_payment is not null and actual_fee is not null and retained_fee is null)
 or (state='reversed' and claimed_at is not null and provider_payment is not null and actual_fee is not null and retained_fee is not null))
);
create table public.wallet_candidate_journal (
 reference text primary key,
 payment_id uuid not null,
 user_id uuid not null,
 debit text not null check(debit in ('salary','clearing','fee','wallet')),
 credit text not null check(credit in ('salary','clearing','fee','wallet')),
 wallet_id uuid,
 amount_kobo bigint not null check(amount_kobo between 1 and 999999999999),
 posted_at timestamptz not null default clock_timestamp(),
 foreign key(payment_id,user_id) references public.wallet_posted_credits(payment_id,user_id),
 foreign key(user_id,wallet_id) references public.destinations(user_id,id),
 check((wallet_id is not null)=('wallet' in (debit,credit))),
 check(debit<>credit and 'salary' in (debit,credit))
);
alter table public.wallet_posted_credits enable row level security;
alter table public.wallet_payout_reservations enable row level security;
alter table public.wallet_candidate_journal enable row level security;
revoke all on public.wallet_posted_credits,public.wallet_payout_reservations,public.wallet_candidate_journal from public,anon,authenticated,service_role;
grant select,insert on public.wallet_posted_credits,public.wallet_payout_reservations,public.wallet_candidate_journal to service_role;
grant update(state,provider_payment,actual_fee,retained_fee,claimed_at) on public.wallet_payout_reservations to service_role;

-- Bank evidence already includes provider-confirmed fee payer and net. Direct
-- admin credits require independent statement evidence before posting.
create function public.post_wallet_bank_credit(payment uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare e public.wallet_credit_inbox; p public.wallet_posted_credits;
begin
 select * into strict e from public.wallet_credit_inbox where payment_id=payment;
 perform pg_advisory_xact_lock(hashtextextended(e.user_id::text,0));
 if e.source<>'bank' or e.net_kobo is null then raise exception 'Verified net required' using errcode='23514'; end if;
 if not exists(select from public.salary_wallet_registry w where w.user_id=e.user_id and w.wallet_id=e.wallet_id and w.wallet_reference=e.wallet_reference)
 then raise exception 'Wallet ownership mismatch' using errcode='23514'; end if;
 insert into public.wallet_posted_credits(payment_id,user_id,net_kobo) values(payment,e.user_id,e.net_kobo)
 on conflict(payment_id) do nothing returning * into p;
 if not found then
  select * into strict p from public.wallet_posted_credits where payment_id=payment;
  if p.user_id<>e.user_id or p.net_kobo<>e.net_kobo then raise exception 'Conflicting posting' using errcode='23514'; end if;
  return payment;
 end if;
 insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,amount_kobo)
 values('deposit:'||payment,payment,e.user_id,'clearing','salary',e.gross_kobo);
 if e.gross_kobo>e.net_kobo then
  insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,amount_kobo)
  values('deposit-fee:'||payment,payment,e.user_id,'salary','fee',e.gross_kobo-e.net_kobo);
 end if;
 return payment;
end $$;

-- Owner advisory lock serializes reservations and settlement. Fee policy ref
-- is audit provenance only, not proof of an authoritative provider quote.
create function public.reserve_wallet_payout(operation uuid,payment uuid,owner_id uuid,destination uuid,
 principal bigint,fee_limit bigint,policy_ref text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare p public.wallet_posted_credits; w public.salary_wallet_registry; d public.destinations;
 prior public.wallet_payout_reservations; spendable numeric;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into strict p from public.wallet_posted_credits where payment_id=payment and user_id=owner_id;
 select * into strict w from public.salary_wallet_registry where user_id=owner_id;
 select * into strict d from public.destinations where id=destination and user_id=owner_id and kind='beneficiary';
 if principal is null or principal not between 100 and 10000000000 or fee_limit is null or fee_limit not between 0 and 999999999999
 or policy_ref is null or length(btrim(policy_ref)) not between 1 and 200 then raise exception 'Invalid reservation' using errcode='23514'; end if;
 select * into prior from public.wallet_payout_reservations where id=operation;
 if found then
  if prior.payment_id=payment and prior.user_id=owner_id and prior.destination_id=destination and prior.amount=principal
  and prior.fee_budget=fee_limit and prior.fee_policy_ref=policy_ref and prior.wallet_reference=w.wallet_reference
  and prior.bank_code=d.bank_code and prior.account_number=d.account_number and prior.account_name=d.account_name
  then return prior.id; end if;
  raise exception 'Conflicting reservation' using errcode='23514';
 end if;
 select coalesce(sum(case when credit='salary' then amount_kobo else -amount_kobo end),0)
 into spendable from public.wallet_candidate_journal where payment_id=payment and user_id=owner_id;
 spendable:=spendable-(select coalesce(sum(amount::numeric+fee_budget),0) from public.wallet_payout_reservations
 where payment_id=payment and state in ('reserved','submitting','pending','processing'));
 if spendable<principal::numeric+fee_limit then raise exception 'Insufficient spendable funds' using errcode='23514'; end if;
 insert into public.wallet_payout_reservations(id,payment_id,user_id,destination_id,wallet_reference,bank_code,account_number,account_name,amount,fee_budget,fee_policy_ref)
 values(operation,payment,owner_id,destination,w.wallet_reference,d.bank_code,d.account_number,d.account_name,principal,fee_limit,policy_ref);
 return operation;
end $$;

create function public.claim_wallet_payout(operation uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.wallet_payout_reservations;
begin
 select * into strict r from public.wallet_payout_reservations where id=operation;
 perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,0));
 update public.wallet_payout_reservations set state='submitting',claimed_at=clock_timestamp()
 where id=operation and state='reserved' returning * into r;
 if not found then return null; end if;
 return to_jsonb(r);
end $$;

-- All observations are supplied by trusted server after strict provider parsing.
-- Conflicts hold the reservation; no automatic retry/reset or invented failure.
create function public.settle_wallet_payout(operation uuid,provider_id uuid,provider_reference text,
 source_wallet text,principal bigint,fee bigint,outcome text,reversal_fee_retained bigint default null)
returns text language plpgsql security invoker set search_path='' as $$
declare r public.wallet_payout_reservations; old_principal bigint:=0; old_fee bigint:=0; new_principal bigint:=0; new_fee bigint:=0;
begin
 select * into strict r from public.wallet_payout_reservations where id=operation;
 perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,0));
 select * into strict r from public.wallet_payout_reservations where id=operation for update;
 if provider_id is null or r.reference is distinct from provider_reference or r.wallet_reference is distinct from source_wallet
 or r.amount is distinct from principal or fee is null or fee<0 or outcome is null
 or outcome not in ('pending','processing','succeeded','failed','reversed')
 then raise exception 'Unmatched payout evidence' using errcode='23514'; end if;
 if r.state='reserved' then return 'hold_unclaimed'; end if;
 if fee>r.fee_budget then return 'hold_fee_overrun'; end if;
 if r.provider_payment is not null and (r.provider_payment<>provider_id or r.actual_fee<>fee) then return 'hold_conflict'; end if;
 if r.state in ('failed','reversed') and r.state<>outcome then return 'hold_transition'; end if;
 if r.state='succeeded' and outcome not in ('succeeded','reversed') then return 'hold_transition'; end if;
 if r.state='processing' and outcome='pending' then return 'hold_transition'; end if;
 if outcome='reversed' and (reversal_fee_retained is null or reversal_fee_retained not in (0,fee)) then return 'hold_reversal_fee'; end if;
 if outcome<>'reversed' and reversal_fee_retained is not null then return 'hold_conflict'; end if;
 if r.state='reversed' and r.retained_fee is distinct from reversal_fee_retained then return 'hold_conflict'; end if;
 if r.state='succeeded' then old_principal:=r.amount; old_fee:=r.actual_fee;
 elsif r.state='reversed' then old_fee:=r.retained_fee; end if;
 if outcome='succeeded' then new_principal:=r.amount; new_fee:=fee;
 elsif outcome='reversed' then new_fee:=reversal_fee_retained; end if;
 if new_principal>old_principal then
  insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,amount_kobo)
  values('payout:'||operation,r.payment_id,r.user_id,'salary','clearing',new_principal-old_principal);
 elsif new_principal<old_principal then
  insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,amount_kobo)
  values('payout-return:'||operation,r.payment_id,r.user_id,'clearing','salary',old_principal-new_principal);
 end if;
 if new_fee>old_fee then
  insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,amount_kobo)
  values('payout-fee:'||operation,r.payment_id,r.user_id,'salary','fee',new_fee-old_fee);
 elsif new_fee<old_fee then
  insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,amount_kobo)
  values('payout-fee-return:'||operation,r.payment_id,r.user_id,'fee','salary',old_fee-new_fee);
 end if;
 update public.wallet_payout_reservations set state=outcome,provider_payment=provider_id,actual_fee=fee,
 retained_fee=case when outcome='reversed' then reversal_fee_retained else null end where id=operation;
 return 'settled';
end $$;
revoke all on function public.post_wallet_bank_credit(uuid),
 public.reserve_wallet_payout(uuid,uuid,uuid,uuid,bigint,bigint,text),public.claim_wallet_payout(uuid),
 public.settle_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.post_wallet_bank_credit(uuid),
 public.reserve_wallet_payout(uuid,uuid,uuid,uuid,bigint,bigint,text),public.claim_wallet_payout(uuid),
 public.settle_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,bigint) to service_role;
