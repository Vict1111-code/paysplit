-- Test-only auth primitives for isolated PostgreSQL CI. Never deploy to Supabase.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key, email text, raw_user_meta_data jsonb,
  created_at timestamptz default now(), email_confirmed_at timestamptz,
  banned_until timestamptz, deleted_at timestamptz
);
create table auth.sessions (id uuid primary key, user_id uuid references auth.users(id), not_after timestamptz);
create function auth.uid() returns uuid language sql stable set search_path='' as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;
-- Supabase's service role can read auth records; application public-table permissions are set by migrations.
grant select on auth.users,auth.sessions to service_role;
