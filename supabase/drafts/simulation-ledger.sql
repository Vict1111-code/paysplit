-- Draft: validate in disposable PostgreSQL before generating a migration.
-- No provider calls or writes to public.journal.
create table public.simulation_credits (
 id uuid primary key,
 user_id uuid not null references public.profiles(user_id),
 actor_id uuid not null references auth.users(id),
 amount_kobo bigint not null check(amount_kobo between 1 and 999999999999),
 credited_at timestamptz not null default clock_timestamp(),
 cycle text not null check(cycle ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'),
 unique(user_id,id),
 check(cycle=to_char(credited_at at time zone 'Africa/Lagos','YYYY-MM'))
);
create table public.simulation_runs (
 credit_id uuid primary key,
 user_id uuid not null,
 trigger_kind text not null check(trigger_kind in ('manual','scheduled')),
 executed_at timestamptz not null default clock_timestamp(),
 remaining_kobo bigint not null check(remaining_kobo between 0 and 999999999999),
 foreign key(user_id,credit_id) references public.simulation_credits(user_id,id),
 unique(user_id,credit_id)
);
create table public.simulation_allocations (
 credit_id uuid not null,
 user_id uuid not null,
 destination_id uuid not null,
 destination_name text not null,
 destination_kind text not null check(destination_kind in ('wallet','beneficiary')),
 requested_kobo bigint not null check(requested_kobo between 0 and 999999999999),
 amount_kobo bigint not null check(amount_kobo between 0 and requested_kobo),
 status text not null check(status in ('planned','insufficient','below-minimum')),
 primary key(credit_id,destination_id),
 foreign key(user_id,credit_id) references public.simulation_runs(user_id,credit_id),
 check((status='planned' and amount_kobo=requested_kobo and amount_kobo>0)
 or (status='insufficient' and amount_kobo=0 and requested_kobo>0)
 or (status='below-minimum' and amount_kobo=0 and requested_kobo=0))
);
create index simulation_credits_owner on public.simulation_credits(user_id,credited_at);
create index simulation_allocations_owner on public.simulation_allocations(user_id,destination_id);
alter table public.simulation_credits enable row level security;
alter table public.simulation_runs enable row level security;
alter table public.simulation_allocations enable row level security;
revoke all on public.simulation_credits,public.simulation_runs,public.simulation_allocations from public,anon,authenticated,service_role;
grant select on public.simulation_credits,public.simulation_runs,public.simulation_allocations to authenticated,service_role;
create policy simulation_credit_owner on public.simulation_credits for select to authenticated using(user_id=(select auth.uid()));
create policy simulation_run_owner on public.simulation_runs for select to authenticated using(user_id=(select auth.uid()));
create policy simulation_allocation_owner on public.simulation_allocations for select to authenticated using(user_id=(select auth.uid()));
-- Writes intentionally disabled until transactional RPCs enforce current
-- admin/customer sessions, destination ownership, amount conservation,
-- idempotent requests and atomic claim + posting.
