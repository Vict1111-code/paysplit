begin;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  country text not null check (country = 'NG'),
  phone text not null check (phone ~ '^[+]234[789][0-9]{9}$'),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, insert (user_id, country, phone), update (country, phone, user_id)
  on public.profiles to authenticated;

create policy read_own_profile on public.profiles for select
  to authenticated using ((select auth.uid()) = user_id);
create policy create_own_profile on public.profiles for insert
  to authenticated with check ((select auth.uid()) = user_id);
create policy edit_own_profile on public.profiles for update
  to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
