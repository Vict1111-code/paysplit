alter table public.profiles add column expected_kobo bigint
  check (expected_kobo between 1 and 999999999999);
grant update(expected_kobo) on public.profiles to authenticated;

create table public.destinations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(user_id),
  kind text not null default 'wallet' check(kind in ('wallet','beneficiary')),
  name text not null check(length(btrim(name)) between 1 and 64),
  category text not null,
  note text not null default '' check(length(note)<=160),
  target_kobo bigint check(target_kobo between 1 and 999999999999),
  bank_code text, bank text, account_number text, account_name text,
  created_at timestamptz not null default clock_timestamp(),
  unique(user_id,id),
  unique(user_id,bank_code,account_number),
  check ((kind='wallet' and category in ('Savings','Emergency','Rent','Bills','Education','Travel','Investment','Other')
    and bank_code is null and bank is null and account_number is null and account_name is null)
    or (kind='beneficiary' and category in ('Family','Personal','Rent','Utilities','Education','Bills','Other')
    and target_kobo is null and bank_code is not null and bank is not null
    and account_number is not null and account_number ~ '^[0-9]{10}$' and account_name is not null))
);
create unique index wallet_name on public.destinations(user_id,lower(btrim(name))) where kind='wallet';
alter table public.destinations enable row level security;
revoke all on public.destinations from public,anon,authenticated;
grant select, delete, insert(name,category,note,target_kobo), update(name,category,note,target_kobo)
  on public.destinations to authenticated;
grant select,insert on public.destinations to service_role;
create policy own_destinations on public.destinations for all to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create table public.split_rules (
  destination_id uuid primary key,
  user_id uuid not null default auth.uid(),
  name text not null check(length(btrim(name)) between 1 and 64),
  priority smallint not null check(priority between 1 and 10),
  kind text not null check(kind in ('fixed','percentage')),
  amount bigint not null check(amount between 1 and 999999999999 and (kind='fixed' or amount<=10000)),
  status text not null check(status in ('draft','active','paused')),
  created_at timestamptz not null default clock_timestamp(),
  foreign key(user_id,destination_id) references public.destinations(user_id,id)
);
create index rules_by_customer on public.split_rules(user_id,priority,created_at);
alter table public.split_rules enable row level security;
revoke all on public.split_rules from public,anon,authenticated;
grant select,delete,insert(destination_id,name,priority,kind,amount,status),
  update(name,priority,kind,amount,status) on public.split_rules to authenticated;
create policy own_rules on public.split_rules for all to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

-- Serialize changes for one customer. The validation query runs after acquiring the lock.
create function public.check_salary_plan() returns trigger language plpgsql
set search_path = '' as $$
declare salary bigint; rates numeric; planned numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  select expected_kobo into salary from public.profiles where user_id=new.user_id;
  select coalesce(sum(amount) filter(where kind='percentage'),0),
    coalesce(sum(case when kind='fixed' then amount else floor(salary::numeric*amount/10000) end),0)
    into rates,planned from public.split_rules where user_id=new.user_id and status='active';
  if rates>10000 or planned>salary then
    raise exception 'Plan exceeds salary' using errcode='23514';
  end if;
  return new;
end $$;
create trigger check_plan after insert or update on public.split_rules
  for each row execute function public.check_salary_plan();
create trigger check_income after update of expected_kobo on public.profiles
  for each row execute function public.check_salary_plan();

-- Each immutable posted transfer represents one equal NGN debit and credit.
create table public.journal (
  reference text primary key check(length(btrim(reference)) between 1 and 160),
  user_id uuid not null references public.profiles(user_id),
  debit text not null check(debit in ('salary','wallet','clearing')),
  credit text not null check(credit in ('salary','wallet','clearing')),
  wallet_id uuid,
  amount_kobo bigint not null check(amount_kobo between 1 and 999999999999),
  posted_at timestamptz not null default clock_timestamp(),
  foreign key(user_id,wallet_id) references public.destinations(user_id,id),
  check(debit<>credit and 'salary' in (debit,credit)),
  check((wallet_id is not null)=('wallet' in (debit,credit)))
);
create index journal_by_owner on public.journal(user_id,wallet_id,posted_at);
alter table public.journal enable row level security;
revoke all on public.journal from public,anon,authenticated,service_role;
grant select on public.journal to authenticated;
grant select,insert on public.journal to service_role;
create policy own_journal on public.journal for select to authenticated using(user_id=(select auth.uid()));
create function public.validate_posting() returns trigger language plpgsql
set search_path = '' as $$
declare available numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if new.wallet_id is not null and not exists(
    select from public.destinations where id=new.wallet_id and user_id=new.user_id and kind='wallet'
  ) then raise exception 'Invalid wallet' using errcode='23514'; end if;
  if new.debit <> 'clearing' then
    select coalesce(sum(case when credit=new.debit then amount_kobo else -amount_kobo end),0)
      into available from public.journal where user_id=new.user_id
      and (new.debit='salary' or wallet_id=new.wallet_id);
    if available < new.amount_kobo then raise exception 'Insufficient balance' using errcode='23514'; end if;
  end if;
  return new;
end $$;
create trigger validate_posting before insert on public.journal
  for each row execute function public.validate_posting();
create view public.wallet_balances with (security_invoker=true) as
 select wallet_id, sum(case when credit='wallet' then amount_kobo else -amount_kobo end)::text as balance
 from public.journal where wallet_id is not null group by wallet_id;
grant select on public.wallet_balances to authenticated;
