create table public.salary_credits (
 id uuid primary key,
 event_id uuid not null unique,
 user_id uuid not null references public.profiles(user_id),
 amount bigint not null check(amount between 1 and 999999999999),
 paid_at timestamptz not null,
 cycle date not null,
 execution text not null check(execution in ('available','automatic','manual','additional')),
 unique(user_id,id)
);
create unique index one_salary_cycle on public.salary_credits(user_id,cycle) where execution <> 'additional';
create table public.allocations (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null,
 credit_id uuid not null,
 destination_id uuid not null,
 label text not null,
 kind text not null check(kind in ('wallet','beneficiary')),
 priority smallint not null,
 requested bigint not null check(requested>=0),
 available bigint not null check(available>=0),
 state text not null check(state in ('skipped','queued','pending','succeeded','failed','reversed')),
 created_at timestamptz not null default clock_timestamp(),
 checked_at timestamptz,
 unique(credit_id,destination_id),
 foreign key(user_id,credit_id) references public.salary_credits(user_id,id),
 foreign key(user_id,destination_id) references public.destinations(user_id,id)
);
create index allocation_owner on public.allocations(user_id,created_at);
create table public.notifications (
 id text primary key,
 user_id uuid not null references public.profiles(user_id),
 message text not null,
 created_at timestamptz not null default clock_timestamp(),
 email_state text not null default 'queued' check(email_state in ('queued','sending','sent','failed'))
);
create index notification_owner on public.notifications(user_id,created_at);
alter table public.salary_credits enable row level security;
alter table public.allocations enable row level security;
alter table public.notifications enable row level security;
revoke all on public.salary_credits,public.allocations,public.notifications from public,anon,authenticated,service_role;
grant select on public.salary_credits,public.allocations,public.notifications to authenticated;
grant select,insert,update on public.salary_credits,public.allocations,public.notifications to service_role;
grant select on public.split_rules to service_role;
create policy own_salary on public.salary_credits for select to authenticated using(user_id=(select auth.uid()));
create policy own_allocations on public.allocations for select to authenticated using(user_id=(select auth.uid()));
create policy own_notifications on public.notifications for select to authenticated using(user_id=(select auth.uid()));

-- A reservation reduces spendable salary until the provider confirms the outcome.
create or replace function public.validate_posting() returns trigger language plpgsql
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
    if new.debit='salary' then
      available := available - (select coalesce(sum(requested),0) from public.allocations
        where user_id=new.user_id and state in ('queued','pending'));
    end if;
    if available < new.amount_kobo then raise exception 'Insufficient balance' using errcode='23514'; end if;
  end if;
  return new;
end $$;

create function public.plan_credit(owner_id uuid, payment uuid, intent text, reviewed jsonb default null)
returns jsonb language plpgsql set search_path='' as $$
declare c public.salary_credits; remaining bigint; item record; wanted bigint;
 plan jsonb := '[]'; line jsonb; allocation uuid; outcome text;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into strict c from public.salary_credits where id=payment and user_id=owner_id for update;
 if intent not in ('automatic','manual','preview') or c.execution <> 'available' then
   raise exception 'Credit already processed'; end if;
 if not exists(select from public.onboarding where user_id=owner_id and state='active' for share)
   then raise exception 'Verification required'; end if;
 remaining := c.amount;
 for item in select r.*,d.kind as destination_kind,d.name as label
   from public.split_rules r join public.destinations d on d.id=r.destination_id
   where r.user_id=owner_id and r.status='active'
   order by r.priority,r.created_at,r.destination_id for share of r,d
 loop
   wanted := case when item.kind='fixed' then item.amount else floor(c.amount::numeric*item.amount/10000)::bigint end;
   outcome := case when wanted=0 or wanted>remaining then 'skipped'
     when item.destination_kind='wallet' then 'succeeded' else 'queued' end;
   plan := plan || jsonb_build_object('destination',item.destination_id,'label',item.label,
     'kind',item.destination_kind,'priority',item.priority,'requested',wanted,'available',remaining,
     'state',outcome,'method',item.kind,'value',item.amount);
   if outcome<>'skipped' then remaining:=remaining-wanted; end if;
 end loop;
 if intent='preview' or plan='[]'::jsonb then return plan; end if;
 if intent='manual' and plan is distinct from reviewed then raise exception 'Review changed'; end if;
 update public.salary_credits set execution=intent where id=payment;
 for line in select value from jsonb_array_elements(plan) loop
   insert into public.allocations(user_id,credit_id,destination_id,label,kind,priority,requested,available,state)
   values(owner_id,payment,(line->>'destination')::uuid,line->>'label',line->>'kind',
     (line->>'priority')::smallint,(line->>'requested')::bigint,(line->>'available')::bigint,line->>'state')
   returning id into allocation;
   if line->>'state'='succeeded' then
     insert into public.journal(reference,user_id,debit,credit,wallet_id,amount_kobo)
     values('wallet:'||allocation,owner_id,'salary','wallet',(line->>'destination')::uuid,(line->>'requested')::bigint);
   end if;
 end loop;
 insert into public.notifications(id,user_id,message) values('plan:'||payment,owner_id,
   case when exists(select from public.allocations where credit_id=payment and state='queued')
   then 'Salary split started. Bank transfers are awaiting confirmation.'
   else 'Salary split processed. Review the allocation results.' end);
 return plan;
end $$;

create function public.receive_salary(event uuid,payment uuid,account text,amount_kobo bigint,paid timestamptz)
returns uuid language plpgsql set search_path='' as $$
declare customer uuid; period date; action text;
begin
 select user_id into strict customer from public.onboarding where account_id=account and state='active';
 perform pg_advisory_xact_lock(hashtextextended(customer::text,0));
 period:=date_trunc('month',paid at time zone 'Africa/Lagos')::date;
 if exists(select from public.salary_credits where id=payment or event_id=event) then
   if not exists(select from public.salary_credits where id=payment and user_id=customer and amount=amount_kobo)
   then raise exception 'Conflicting event'; end if;
   return payment;
 end if;
 action:=case when exists(select from public.salary_credits where cycle=period and user_id=customer)
   then 'additional' else 'available' end;
 insert into public.salary_credits values(payment,event,customer,amount_kobo,paid,period,action);
 insert into public.journal(reference,user_id,debit,credit,amount_kobo)
 values('deposit:'||payment,customer,'clearing','salary',amount_kobo);
 insert into public.notifications(id,user_id,message) values('deposit:'||payment,customer,
   case when action='additional' then 'Additional deposit received. No second monthly split was run.'
   else 'A salary deposit was confirmed.' end);
 if action='available' then perform public.plan_credit(customer,payment,'automatic'); end if;
 return payment;
end $$;

create function public.settle_payout(operation uuid,outcome text)
returns void language plpgsql set search_path='' as $$
declare a public.allocations; customer uuid;
begin
 select user_id into strict customer from public.allocations where id=operation;
 perform pg_advisory_xact_lock(hashtextextended(customer::text,0));
 select * into strict a from public.allocations where id=operation for update;
 if a.kind<>'beneficiary' or outcome not in ('succeeded','failed','reversed') then
   raise exception 'Invalid outcome'; end if;
 if a.state=outcome or a.state='reversed' then return; end if;
 if a.state<>'pending' and not (a.state='succeeded' and outcome='reversed')
   then raise exception 'Reconcile unexpected transition'; end if;
 update public.allocations set state=outcome,checked_at=now() where id=operation;
 if outcome='succeeded' or (outcome='reversed' and a.state='pending') then
   insert into public.journal(reference,user_id,debit,credit,amount_kobo)
   values('payout:'||operation,customer,'salary','clearing',a.requested);
 end if;
 if outcome='reversed' then
   insert into public.journal(reference,user_id,debit,credit,amount_kobo)
   values('return:'||operation,customer,'clearing','salary',a.requested);
 end if;
 insert into public.notifications(id,user_id,message)
 values(outcome||':'||operation,customer,'A beneficiary transfer was marked '||outcome||'.');
 if not exists(select from public.allocations where credit_id=a.credit_id and state in ('queued','pending')) then
   insert into public.notifications(id,user_id,message)
   values('done:'||a.credit_id,customer,'Salary split processed. Review the allocation results.') on conflict do nothing;
 end if;
end $$;

revoke all on function public.receive_salary(uuid,uuid,text,bigint,timestamptz),
 public.plan_credit(uuid,uuid,text,jsonb), public.settle_payout(uuid,text) from public,anon,authenticated;
grant execute on function public.receive_salary(uuid,uuid,text,bigint,timestamptz),
 public.plan_credit(uuid,uuid,text,jsonb), public.settle_payout(uuid,text) to service_role;

create view public.salary_summary with (security_invoker=true) as
 with totals as (
 select user_id, sum(amount) as received from public.salary_credits group by user_id
 ), used as (
 select user_id,sum(requested) filter(where state='succeeded') as allocated,
 sum(requested) filter(where state in ('pending','queued')) as reserved
 from public.allocations group by user_id
 )
 select user_id,received::text,coalesce(allocated,0)::text as allocated,coalesce(reserved,0)::text as reserved,
 (received-coalesce(allocated,0)-coalesce(reserved,0))::text as remaining from totals left join used using(user_id);
grant select on public.salary_summary to authenticated;
