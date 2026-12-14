-- Candidate schema: CI only until the wallet funding and payout cutover is reviewed.
-- No change to legacy onboarding, financial tables, or routing.
create table public.salary_wallet_registry (
  user_id uuid primary key references public.onboarding(user_id) on delete restrict,
  wallet_id uuid not null unique,
  wallet_reference text not null unique,
  kyc_reference text not null,
  staged_at timestamptz not null default now(),
  check(wallet_reference = 'salary_wallet_' || user_id::text),
  check(length(btrim(kyc_reference)) between 1 and 200)
);
create table public.salary_wallet_bank_accounts (
  user_id uuid not null references public.salary_wallet_registry(user_id) on delete restrict,
  bank_code text not null check(length(btrim(bank_code)) between 1 and 32),
  account_number text not null check(account_number ~ '^[0-9]{10}$'),
  bank text not null check(length(btrim(bank)) between 1 and 200),
  account_name text not null check(length(btrim(account_name)) between 1 and 200),
  primary key(bank_code,account_number),
  unique(user_id,bank_code,account_number)
);
alter table public.salary_wallet_registry enable row level security;
alter table public.salary_wallet_bank_accounts enable row level security;
revoke all on public.salary_wallet_registry,public.salary_wallet_bank_accounts from public,anon,authenticated,service_role;
grant select,insert on public.salary_wallet_registry,public.salary_wallet_bank_accounts to service_role;
-- Only trusted server code may call after verifying the provider account and
-- the authoritative KYC result. This is not an activation or a credit.
create function public.stage_salary_wallet(owner_id uuid, provider_wallet uuid,
  reference text, verified_reference text, banks jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare owner_row public.onboarding; prior public.salary_wallet_registry;
  normalized jsonb; existing_banks jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
  select * into strict owner_row from public.onboarding where user_id=owner_id;
  if owner_row.state not in ('verified','active') or
     owner_row.provider_ref is distinct from verified_reference or
     reference is distinct from 'salary_wallet_'||owner_id::text
  then raise exception 'Verified owner required' using errcode='23514'; end if;
  if banks is null or jsonb_typeof(banks)<>'array' then
    raise exception 'Invalid bank accounts' using errcode='23514';
  end if;
  if jsonb_array_length(banks) not between 1 and 10 then
    raise exception 'Invalid bank account count' using errcode='23514';
  end if;
  select jsonb_agg(to_jsonb(b) order by b.bank_code,b.account_number)
    into normalized from jsonb_to_recordset(banks) as b(bank_code text,account_number text,bank text,account_name text);
  -- A local eligibility screen, NOT proof of an empty provider account.
  if exists(select from public.salary_credits where user_id=owner_id)
    or exists(select from public.journal where user_id=owner_id)
    or exists(select from public.allocations where user_id=owner_id)
    or exists(select from public.admin_payins where customer=owner_id and state<>'failed')
  then raise exception 'Legacy financial reconciliation required' using errcode='23514'; end if;
  select * into prior from public.salary_wallet_registry where user_id=owner_id;
  if found then
    select jsonb_agg(jsonb_build_object('bank_code',b.bank_code,'account_number',b.account_number,
      'bank',b.bank,'account_name',b.account_name) order by b.bank_code,b.account_number)
      into existing_banks from public.salary_wallet_bank_accounts b where b.user_id=owner_id;
    if prior.wallet_id=provider_wallet and prior.wallet_reference=reference and
       prior.kyc_reference=verified_reference and existing_banks=normalized then return; end if;
    raise exception 'Conflicting wallet staging record' using errcode='23514';
  end if;
  insert into public.salary_wallet_registry(user_id,wallet_id,wallet_reference,kyc_reference)
    values(owner_id,provider_wallet,reference,verified_reference);
  insert into public.salary_wallet_bank_accounts(user_id,bank_code,account_number,bank,account_name)
    select owner_id,b.bank_code,b.account_number,b.bank,b.account_name
    from jsonb_to_recordset(normalized) as b(bank_code text,account_number text,bank text,account_name text);
end $$;
revoke all on function public.stage_salary_wallet(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.stage_salary_wallet(uuid,uuid,text,text,jsonb) to service_role;
