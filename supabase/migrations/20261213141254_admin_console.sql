-- Administration is opt-in, never derived from customer metadata.
create schema if not exists paysplit_private;
revoke all on schema paysplit_private from public, anon, authenticated;
create table paysplit_private.administrators(
 user_id uuid primary key references auth.users(id) on delete cascade,
 first_name text not null check(length(btrim(first_name)) between 1 and 64),
 last_name text not null check(length(btrim(last_name)) between 1 and 64),
 phone text check(phone ~ '^[+]234[789][0-9]{9}$')
);
create table paysplit_private.audit(
 id bigint generated always as identity primary key,
 actor uuid not null, action text not null, subject uuid, logged_at timestamptz not null default clock_timestamp()
);
alter table public.onboarding add column bank_code text;
create table public.admin_payins(
 id uuid primary key, actor uuid not null, customer uuid not null references public.profiles(user_id),
 amount bigint not null check(amount between 1 and 999999999999),
 created_at timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','succeeded','failed','reversed')),
 account_id text not null, bank_code text not null, account_number text not null, account_name text not null
);
create unique index admin_pending on public.admin_payins(customer) where state='pending';
alter table public.admin_payins enable row level security;
revoke all on public.admin_payins from public,anon,authenticated,service_role;
grant select,update(state) on public.admin_payins to service_role;

create view paysplit_private.customers as
 select u.id,u.email,coalesce(nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',
 u.raw_user_meta_data->>'last_name')),''),u.email) as name,u.created_at,
 coalesce(o.state,'unverified') as state,o.method,o.bank,right(o.account_number,4) as suffix,
 coalesce(o.state='active' and o.bank_code is not null and u.email_confirmed_at is not null
 and p.user_id is not null and (u.banned_until is null or u.banned_until<=now()),false) as eligible,
 p.payday,right(p.phone,4) as phone_suffix
 from auth.users u left join public.profiles p on p.user_id=u.id
 left join public.onboarding o on o.user_id=u.id
 where u.deleted_at is null and not exists(select from paysplit_private.administrators a where a.user_id=u.id);

create function public.admin_console(actor_id uuid,session_key uuid,operation text,
 target uuid default null, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare admin paysplit_private.administrators; customer paysplit_private.customers;
 details jsonb; rules jsonb; revision text; account public.onboarding; request_id uuid;
begin
 select a.* into admin from paysplit_private.administrators a
 join auth.users u on u.id=a.user_id join auth.sessions s on s.user_id=u.id
 where a.user_id=actor_id and s.id=session_key and u.email_confirmed_at is not null
 and (s.not_after is null or s.not_after>now()) and (u.banned_until is null or u.banned_until<=now())
 and u.deleted_at is null for share of a;
 if not found then
   insert into paysplit_private.audit(actor,action) values(actor_id,'denied');
   return jsonb_build_object('denied',true);
 end if;
 if operation not in ('overview','customer','submit','settings','password_change','audit','reconcile') then
   raise exception 'Invalid action'; end if;
 insert into paysplit_private.audit(actor,action,subject) values(actor_id,operation,target);
 if operation='settings' then
   update paysplit_private.administrators set first_name=btrim(payload->>'first'),
     last_name=btrim(payload->>'last'),phone=payload->>'phone'
     where user_id=actor_id returning * into admin;
   return to_jsonb(admin);
 elsif operation='password_change' then return '{"ok":true}';
 elsif operation='audit' then
   return coalesce((select jsonb_agg(x) from (select * from paysplit_private.audit
     order by id desc limit 100) x),'[]');
 elsif operation='reconcile' then
   return jsonb_build_object('ok',exists(select from public.admin_payins where id=target));
 elsif operation='overview' then
   return jsonb_build_object('admin',to_jsonb(admin),
    'customers',coalesce((select jsonb_agg(c order by c.created_at desc) from paysplit_private.customers c),'[]'),
    'credits',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'user_id',s.user_id,
     'amount',s.amount,'paid_at',s.paid_at,'execution',s.execution,'lines',
       coalesce((select jsonb_agg(jsonb_build_object('label',l.label,'requested',l.requested,
       'available',l.available,'state',l.state,'priority',l.priority,'id',l.id,'kind',l.kind) order by l.created_at)
       from public.allocations l where l.credit_id=s.id),'[]')) order by s.paid_at desc)
       from public.salary_credits s),'[]'),
    'runs',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'actor',r.actor,'customer',r.customer,
     'amount',r.amount,'state',r.state,'created_at',r.created_at) order by r.created_at desc)
       from public.admin_payins r),'[]'));
 end if;

 perform pg_advisory_xact_lock(hashtextextended(target::text,0));
 select * into strict customer from paysplit_private.customers where id=target;
 select * into account from public.onboarding where user_id=target for share;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.destination_id,'name',r.name,'kind',r.kind,
   'amount',r.amount,'priority',r.priority,'status',r.status,'destination',d.name,'suffix',right(d.account_number,4))
   order by r.priority,r.created_at,r.destination_id),'[]') into rules
   from public.split_rules r join public.destinations d on d.id=r.destination_id where r.user_id=target;
 revision:=md5(jsonb_build_array(account.account_id,account.bank_code,account.account_number,rules)::text);
 if operation='submit' then
   if not customer.eligible or account.state is distinct from 'active'
      or revision is distinct from payload->>'revision' then return '{"blocked":true}'; end if;
   request_id:=(payload->>'id')::uuid;
   insert into public.admin_payins(id,actor,customer,amount,account_id,bank_code,account_number,account_name)
     values(request_id,actor_id,target,(payload->>'amount')::bigint,account.account_id,account.bank_code,
       account.account_number,account.account_name) on conflict do nothing;
   if not found then return '{"blocked":true}'; end if;
   return jsonb_build_object('id',request_id);
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'category',d.category,'kind',d.kind,
   'bank',d.bank,'suffix',right(d.account_number,4),'balance',coalesce(b.balance,'0'),
   'target',d.target_kobo) order by d.created_at),'[]') into details
   from public.destinations d left join public.wallet_balances b on b.wallet_id=d.id where d.user_id=target;
 return jsonb_build_object('profile',to_jsonb(customer),'destinations',details,'rules',rules,'revision',revision);
end $$;
revoke all on function public.admin_console(uuid,uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.admin_console(uuid,uuid,text,uuid,jsonb) to service_role;
