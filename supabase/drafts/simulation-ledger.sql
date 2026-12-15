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
-- No browser table access. Owner-scoped projections are returned by service-only RPCs.
-- Retain immutable destination snapshots even if a destination is later removed.
create function paysplit_private.simulation_session(actor uuid, session_key uuid, admin_required boolean)
returns boolean language sql volatile set search_path='' as $$
 select exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id
 where u.id=actor and s.id=session_key and u.email_confirmed_at is not null
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 and (s.not_after is null or s.not_after>now())
 and (exists(select 1 from paysplit_private.administrators a where a.user_id=u.id))=admin_required);
$$;
create function paysplit_private.simulation_eligible(owner_id uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from auth.users u join public.profiles p on p.user_id=u.id
 join public.salary_wallet_registry w on w.user_id=u.id
 join public.wallet_onboarding_intents i on i.user_id=u.id and i.completed_at is not null
 join public.wallet_accounting_modes m on m.user_id=u.id and m.mode='wallet'
 where u.id=owner_id and u.email_confirmed_at is not null and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now())
 and not exists(select from paysplit_private.administrators a where a.user_id=u.id));
$$;
create function paysplit_private.simulation_plan(owner_id uuid, payment_id uuid)
returns jsonb language plpgsql set search_path='' as $$
declare c public.simulation_credits; day_of_month integer; due date; original bigint; left_kobo bigint;
 requested bigint; posted bigint; outcome text; lines jsonb:='[]'; rule record; snapshot jsonb;
begin
 select * into c from public.simulation_credits where id=payment_id and user_id=owner_id;
 if not found then return '{"state":"held"}'; end if;
 if exists(select from public.simulation_runs where credit_id=payment_id) then return '{"state":"already-executed"}'; end if;
 select payday into day_of_month from public.profiles where user_id=owner_id;
 if day_of_month is null then return '{"state":"no-payday"}'; end if;
 due:=least((c.cycle||'-01')::date + (day_of_month-1), ((c.cycle||'-01')::date+interval '1 month - 1 day')::date);
 original:=c.amount_kobo; left_kobo:=original;
 -- One coherent rule snapshot, deterministic order. Same integer-kobo policy as shared/allocate.ts.
 for rule in select r.destination_id,r.priority,r.kind,r.amount,r.created_at,d.kind as destination_kind,d.name
 from public.split_rules r join public.destinations d on d.id=r.destination_id and d.user_id=r.user_id
 where r.user_id=owner_id and r.status='active' order by r.priority,r.created_at,r.destination_id
 loop
  requested:=case when rule.kind='fixed' then rule.amount else floor(original::numeric*rule.amount/10000)::bigint end;
  outcome:=case when requested=0 then 'below-minimum' when requested>left_kobo then 'insufficient' else 'planned' end;
  posted:=case when outcome='planned' then requested else 0 end;
  lines:=lines||jsonb_build_array(jsonb_build_object('destination_id',rule.destination_id,'destination_name',rule.name,
   'destination_kind',rule.destination_kind,'priority',rule.priority,'rule_kind',rule.kind,'rule_amount',rule.amount,
   'requested_kobo',requested,'amount_kobo',posted,'available_kobo',left_kobo,'status',outcome));
  left_kobo:=left_kobo-posted;
 end loop;
 if jsonb_array_length(lines)=0 then return '{"state":"no-rules"}'; end if;
 if left_kobo=original then return jsonb_build_object('state','no-allocation','lines',lines); end if;
 snapshot:=jsonb_build_object('state','ready','credit_id',c.id,'amount_kobo',original,'remaining_kobo',left_kobo,
  'due_date',due,'lines',lines);
 return snapshot||jsonb_build_object('revision',md5(snapshot::text));
end $$;
create function paysplit_private.simulation_execute(owner_id uuid,payment_id uuid,trigger_name text,reviewed text)
returns jsonb language plpgsql set search_path='' as $$
declare p jsonb; line jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if not paysplit_private.simulation_eligible(owner_id) then return '{"state":"held"}'; end if;
 p:=paysplit_private.simulation_plan(owner_id,payment_id);
 if p->>'state'<>'ready' then return p; end if;
 if trigger_name='scheduled' then
  if (now() at time zone 'Africa/Lagos')::date<(p->>'due_date')::date then return '{"state":"not-due"}'; end if;
 elsif trigger_name='manual' then
  if reviewed is distinct from p->>'revision' then return '{"state":"review-changed"}'; end if;
 else return '{"state":"held"}'; end if;
 insert into public.simulation_runs(credit_id,user_id,trigger_kind,remaining_kobo)
 values(payment_id,owner_id,trigger_name,(p->>'remaining_kobo')::bigint);
 for line in select value from jsonb_array_elements(p->'lines') loop
  insert into public.simulation_allocations(credit_id,user_id,destination_id,destination_name,destination_kind,requested_kobo,amount_kobo,status)
  values(payment_id,owner_id,(line->>'destination_id')::uuid,line->>'destination_name',line->>'destination_kind',
   (line->>'requested_kobo')::bigint,(line->>'amount_kobo')::bigint,line->>'status');
 end loop;
 return jsonb_build_object('state','executed','credit_id',payment_id);
end $$;
create function paysplit_private.simulation_summary(owner_id uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('state','ready','mode','simulation',
 'received_kobo',coalesce((select sum(amount_kobo) from public.simulation_credits where user_id=owner_id),0)::text,
 'available_kobo',(coalesce((select sum(amount_kobo) from public.simulation_credits where user_id=owner_id),0)
 -coalesce((select sum(amount_kobo) from public.simulation_allocations where user_id=owner_id),0))::text,
 'savings_kobo',coalesce((select sum(amount_kobo) from public.simulation_allocations where user_id=owner_id and destination_kind='wallet'),0)::text,
 'beneficiary_kobo',coalesce((select sum(amount_kobo) from public.simulation_allocations where user_id=owner_id and destination_kind='beneficiary'),0)::text,
 'truncated',(select count(*)>200 from public.simulation_credits where user_id=owner_id),
 'credits',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'amount_kobo',c.amount_kobo,'credited_at',c.credited_at,
 'cycle',c.cycle,'run',case when s.credit_id is null then null else jsonb_build_object('trigger_kind',s.trigger_kind,'executed_at',s.executed_at,'remaining_kobo',s.remaining_kobo) end,
 'allocations',coalesce((select jsonb_agg(jsonb_build_object('destination_id',a.destination_id,'destination_name',a.destination_name,
 'destination_kind',a.destination_kind,'requested_kobo',a.requested_kobo,'amount_kobo',a.amount_kobo,'status',a.status) order by a.destination_id)
 from public.simulation_allocations a where a.user_id=owner_id and a.credit_id=c.id),'[]'))
 order by c.credited_at desc,c.id) from (select * from public.simulation_credits where user_id=owner_id order by credited_at desc,id limit 200) c
 left join public.simulation_runs s on s.credit_id=c.id and s.user_id=c.user_id),'[]'),
 'destinations',coalesce((select jsonb_agg(x order by x.destination_id) from
 (select destination_id,max(destination_name) as destination_name,destination_kind,sum(amount_kobo)::text as amount_kobo
 from public.simulation_allocations where user_id=owner_id group by destination_id,destination_kind) x),'[]'));
$$;
-- RPCs are callable only by the trusted server. Explicit actor/session checks
-- are mandatory; neither browser metadata nor an arbitrary owner ID is authority.
create function public.simulation_admin(actor_id uuid,session_key uuid,owner_id uuid,operation text,request_id uuid default null,amount_kobo bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.simulation_credits; stamped timestamptz;
begin
 if not paysplit_private.simulation_session(actor_id,session_key,true) then return '{"state":"denied"}'; end if;
 perform 1 from paysplit_private.administrators where user_id=actor_id for share;
 if not found or not paysplit_private.simulation_session(actor_id,session_key,true) then return '{"state":"denied"}'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if not paysplit_private.simulation_eligible(owner_id) then return '{"state":"held"}'; end if;
 if operation='summary' then return paysplit_private.simulation_summary(owner_id); end if;
 if operation is distinct from 'credit' or request_id is null or amount_kobo is null or amount_kobo not between 1 and 999999999999 then return '{"state":"invalid"}'; end if;
 stamped:=clock_timestamp();
 insert into public.simulation_credits(id,user_id,actor_id,amount_kobo,credited_at,cycle)
 values(request_id,owner_id,actor_id,simulation_admin.amount_kobo,stamped,to_char(stamped at time zone 'Africa/Lagos','YYYY-MM')) on conflict(id) do nothing;
 if not found then
  select * into old from public.simulation_credits where id=request_id;
  if old.user_id is distinct from owner_id or old.actor_id is distinct from actor_id or old.amount_kobo is distinct from simulation_admin.amount_kobo then return '{"state":"conflict"}'; end if;
  return jsonb_build_object('state','credited','id',request_id,'replay',true);
 end if;
 insert into paysplit_private.audit(actor,action,subject) values(actor_id,'simulation_credit',owner_id);
 return jsonb_build_object('state','credited','id',request_id,'replay',false);
end $$;
create function public.simulation_customer(actor_id uuid,session_key uuid,operation text,payment_id uuid default null,reviewed text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not paysplit_private.simulation_session(actor_id,session_key,false) then return '{"state":"denied"}'; end if;
 if not paysplit_private.simulation_eligible(actor_id) then return '{"state":"held"}'; end if;
 if operation='summary' then return paysplit_private.simulation_summary(actor_id); end if;
 if payment_id is null then return '{"state":"invalid"}'; end if;
 if operation='review' then return paysplit_private.simulation_plan(actor_id,payment_id); end if;
 if operation='run' then return paysplit_private.simulation_execute(actor_id,payment_id,'manual',reviewed); end if;
 return '{"state":"invalid"}';
end $$;
create function public.simulation_due_batch()
returns jsonb language plpgsql security definer set search_path='' as $$
declare c record; result jsonb; executed integer:=0; attempted integer:=0;
begin
 -- Bounded batch; exclude credits without a currently allocatable plan so
 -- an unconfigured customer cannot permanently starve later credits.
 for c in select x.id,x.user_id from public.simulation_credits x join public.profiles p on p.user_id=x.user_id
 where not exists(select from public.simulation_runs s where s.credit_id=x.id)
 and p.payday is not null and paysplit_private.simulation_eligible(x.user_id)
 and (now() at time zone 'Africa/Lagos')::date >= least((x.cycle||'-01')::date+(p.payday-1),((x.cycle||'-01')::date+interval '1 month - 1 day')::date)
 and paysplit_private.simulation_plan(x.user_id,x.id)->>'state'='ready'
 order by x.user_id,x.credited_at,x.id limit 50
 loop
  result:=paysplit_private.simulation_execute(c.user_id,c.id,'scheduled',null);
  attempted:=attempted+1;
  if result->>'state'='executed' then executed:=executed+1; end if;
 end loop;
 return jsonb_build_object('state','complete','attempted',attempted,'executed',executed);
end $$;
revoke all on function paysplit_private.simulation_session(uuid,uuid,boolean),paysplit_private.simulation_eligible(uuid),
 paysplit_private.simulation_plan(uuid,uuid),paysplit_private.simulation_execute(uuid,uuid,text,text),paysplit_private.simulation_summary(uuid) from public,anon,authenticated,service_role;
revoke all on function public.simulation_admin(uuid,uuid,uuid,text,uuid,bigint),
 public.simulation_customer(uuid,uuid,text,uuid,text),public.simulation_due_batch() from public,anon,authenticated,service_role;
grant execute on function public.simulation_admin(uuid,uuid,uuid,text,uuid,bigint),
 public.simulation_customer(uuid,uuid,text,uuid,text),public.simulation_due_batch() to service_role;
