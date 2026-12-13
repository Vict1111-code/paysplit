alter table public.profiles add column payday smallint check (payday between 1 and 31);
grant update (payday) on public.profiles to authenticated;

create table public.onboarding (
  user_id uuid primary key references auth.users(id) on delete cascade,
  method text not null check (method in ('bvn','nin')),
  state text not null check (state in ('started','pending','failed','verified','active')),
  provider_ref text not null unique,
  session_code text,
  updated_at timestamptz not null default now(),
  account_id text unique,
  account_number text check (account_number ~ '^[0-9]{10}$'),
  bank text,
  account_name text,
  constraint active_details check (
    (state = 'active' and account_id is not null and account_number is not null
      and bank is not null and account_name is not null)
    or (state <> 'active' and account_id is null and account_number is null
      and bank is null and account_name is null)
  )
);
alter table public.onboarding enable row level security;
revoke all on public.onboarding from public, anon, authenticated;
grant select (user_id,method,state,account_number,bank,account_name) on public.onboarding to authenticated;
grant select,insert,update on public.onboarding to service_role;
grant select on public.profiles to service_role;
create policy own_onboarding on public.onboarding for select to authenticated
  using ((select auth.uid()) = user_id);
