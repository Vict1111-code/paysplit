-- CI-only mode fence. Absent row means legacy; no service-role activation.
create table public.wallet_accounting_modes (
 user_id uuid primary key references public.profiles(user_id),
 mode text not null check(mode in ('frozen','wallet')),
 changed_at timestamptz not null default clock_timestamp()
);
alter table public.wallet_accounting_modes enable row level security;
revoke all on public.wallet_accounting_modes from public,anon,authenticated,service_role;
grant select on public.wallet_accounting_modes to service_role;
create function public.wallet_accounting_mode(owner_id uuid)
returns text language sql stable security invoker set search_path='' as $$
 select coalesce((select m.mode from public.wallet_accounting_modes m where m.user_id=owner_id),'legacy')
$$;
-- Only privileged, reviewed cutover work may write the mode. No automatic
-- rollback after activation, and no migration of a nonempty legacy ledger.
create function public.validate_wallet_mode_transition()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Accounting mode cannot be removed' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
 if tg_op='INSERT' then
  if new.mode<>'frozen' then raise exception 'Freeze first' using errcode='23514'; end if;
 elsif old.user_id<>new.user_id or old.mode<>'frozen' or new.mode<>'wallet' then
  raise exception 'Invalid accounting mode transition' using errcode='23514';
 end if;
 if exists(select from public.salary_credits where user_id=new.user_id)
 or exists(select from public.journal where user_id=new.user_id)
 or exists(select from public.allocations where user_id=new.user_id)
 or exists(select from public.admin_payins where customer=new.user_id and state<>'failed')
 or exists(select from public.wallet_credit_inbox where user_id=new.user_id)
 or exists(select from public.wallet_salary_funding where customer=new.user_id)
 or exists(select from public.wallet_posted_credits where user_id=new.user_id)
 or exists(select from public.wallet_candidate_journal where user_id=new.user_id)
 or exists(select from public.wallet_payout_reservations where user_id=new.user_id)
 then raise exception 'Nonempty financial history requires separate migration' using errcode='23514'; end if;
 if new.mode='wallet' and not exists(
  select from public.onboarding o join public.salary_wallet_registry w on w.user_id=o.user_id
  where o.user_id=new.user_id and o.state='verified' and o.account_id is null and o.provider_ref=w.kyc_reference)
 then raise exception 'Fresh verified wallet required; legacy retirement not supported' using errcode='23514'; end if;
 new.changed_at:=clock_timestamp();
 return new;
end $$;
create trigger validate_wallet_mode before insert or update or delete on public.wallet_accounting_modes
 for each row execute function public.validate_wallet_mode_transition();

-- Fence financial writes at the table boundary, even if older RPCs or workers
-- are invoked. Same per-owner lock as the staged and legacy financial RPCs.
create function public.guard_accounting_write()
returns trigger language plpgsql security invoker set search_path='' as $$
declare owner uuid; prior_owner uuid; required_mode text:=tg_argv[0]; owner_column text:=tg_argv[1];
begin
 if tg_op='DELETE' then owner:=(to_jsonb(old)->>owner_column)::uuid;
 else owner:=(to_jsonb(new)->>owner_column)::uuid; end if;
 if tg_op='UPDATE' then
  prior_owner:=(to_jsonb(old)->>owner_column)::uuid;
  if prior_owner is distinct from owner then raise exception 'Financial owner immutable' using errcode='23514'; end if;
 end if;
 if owner is null then raise exception 'Financial owner missing' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner::text,0));
 if public.wallet_accounting_mode(owner)<>required_mode then
  raise exception 'Accounting mode blocks financial write' using errcode='23514';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger fence_legacy_salary before insert or update or delete on public.salary_credits
 for each row execute function public.guard_accounting_write('legacy','user_id');
create trigger fence_legacy_journal before insert or update or delete on public.journal
 for each row execute function public.guard_accounting_write('legacy','user_id');
create trigger fence_legacy_allocations before insert or update or delete on public.allocations
 for each row execute function public.guard_accounting_write('legacy','user_id');
create trigger fence_legacy_admin before insert or update or delete on public.admin_payins
 for each row execute function public.guard_accounting_write('legacy','customer');
create trigger fence_wallet_funding before insert or update or delete on public.wallet_salary_funding
 for each row execute function public.guard_accounting_write('wallet','customer');
create trigger fence_wallet_inbox before insert or update or delete on public.wallet_credit_inbox
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_credits before insert or update or delete on public.wallet_posted_credits
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_journal before insert or update or delete on public.wallet_candidate_journal
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_reservations before insert or update or delete on public.wallet_payout_reservations
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_split before insert or update or delete on public.wallet_split_runs
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_movement before insert or update or delete on public.wallet_movement_identity
 for each row execute function public.guard_accounting_write('wallet','owner_id');

-- Prevent stale legacy provisioning from attaching a legacy account locally.
-- This does not undo a provider request already sent outside the database.
create function public.guard_legacy_account_attachment()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
 if public.wallet_accounting_mode(new.user_id)<>'legacy' and (new.account_id is not null or new.state='active')
 then raise exception 'Legacy account attachment blocked' using errcode='23514'; end if;
 return new;
end $$;
create trigger fence_legacy_account before insert or update on public.onboarding
 for each row execute function public.guard_legacy_account_attachment();

-- A single mode-selected server read, not a sum of competing ledgers.
-- Frozen customers are unavailable for financial actions/read projections.
create function public.accounting_balance_summary(owner_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare selected_mode text; salary numeric; savings numeric; reserved numeric;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 selected_mode:=public.wallet_accounting_mode(owner_id);
 if selected_mode='frozen' then return jsonb_build_object('mode','frozen','state','unavailable'); end if;
 if selected_mode='legacy' then
  select coalesce(sum(case when credit='salary' then amount_kobo else -amount_kobo end),0),
   coalesce(sum(case when credit='wallet' then amount_kobo when debit='wallet' then -amount_kobo else 0 end),0)
  into salary,savings from public.journal where user_id=owner_id;
  select coalesce(sum(requested),0) into reserved from public.allocations where user_id=owner_id and state in ('queued','pending');
 else
  select coalesce(sum(case when credit='salary' then amount_kobo else -amount_kobo end),0),
   coalesce(sum(case when credit='wallet' then amount_kobo when debit='wallet' then -amount_kobo else 0 end),0)
  into salary,savings from public.wallet_candidate_journal where user_id=owner_id;
  select coalesce(sum(amount::numeric+fee_budget),0) into reserved from public.wallet_payout_reservations
   where user_id=owner_id and state in ('reserved','submitting','pending','processing');
 end if;
 return jsonb_build_object('mode',selected_mode,'state','available','salary_kobo',salary::text,
 'savings_kobo',savings::text,'reserved_kobo',reserved::text,'spendable_kobo',(salary-reserved)::text);
end $$;
revoke all on function public.wallet_accounting_mode(uuid),public.validate_wallet_mode_transition(),
 public.guard_accounting_write(),public.guard_legacy_account_attachment(),public.accounting_balance_summary(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.wallet_accounting_mode(uuid),public.guard_accounting_write(),
 public.guard_legacy_account_attachment(),public.accounting_balance_summary(uuid) to service_role;


-- Separate privileged review of the staged wallet, never authority to submit
-- money. Existing admin_console provides session authorization and auditing.
-- This projection is server-only and never exposes full bank account numbers.
-- An acknowledged provider receipt is not sufficient to release a historical
-- funding slot. Require its exact posted inbox, journal and movement evidence.
create function public.wallet_funding_is_posted(request_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
  select from public.wallet_salary_funding f
  join public.wallet_credit_inbox c on c.funding_request=f.id and c.payment_id=f.provider_payment
  join public.wallet_posted_credits p on p.payment_id=c.payment_id and p.user_id=f.customer
  join public.wallet_direct_credit_evidence e on e.request_id=f.id and e.payment_id=p.payment_id
  join public.wallet_movement_identity m on m.movement_id=e.movement_id and m.owner_id=f.customer
   and m.kind='direct_credit' and m.evidence_id=p.payment_id
  join public.wallet_candidate_journal j on j.payment_id=p.payment_id and j.user_id=f.customer
   and j.reference='deposit:'||p.payment_id and j.debit='clearing' and j.credit='salary' and j.amount_kobo=f.amount
  where f.id=wallet_funding_is_posted.request_id and f.state='confirmed' and c.source='admin' and c.user_id=f.customer
  and c.wallet_id=f.wallet_id and c.wallet_reference=f.wallet_reference
  and c.gross_kobo=f.amount and c.net_kobo is null and c.fee_kobo is null and c.fee_payer is null and c.paid_at=f.provider_paid_at
  and p.net_kobo=f.amount and e.reference=f.reference and e.net_kobo=f.amount
 )
$$;
revoke all on function public.wallet_funding_is_posted(uuid) from public,anon,authenticated,service_role;
grant execute on function public.wallet_funding_is_posted(uuid) to service_role;

-- Old unclaimed/ambiguous or unposted requests remain blockers. An exact
-- posted payment arriving in the current month also blocks new admin funding.
create function public.wallet_funding_blocks_cycle(request_id uuid,cycle date)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select f.state<>'cancelled' and
  (f.funding_cycle>=cycle or f.state<>'confirmed'
   or not public.wallet_funding_is_posted(f.id)
   or date_trunc('month',f.provider_paid_at at time zone 'Africa/Lagos')::date>=cycle)
  from public.wallet_salary_funding f where f.id=request_id),true)
$$;
revoke all on function public.wallet_funding_blocks_cycle(uuid,date) from public,anon,authenticated,service_role;
grant execute on function public.wallet_funding_blocks_cycle(uuid,date) to service_role;

create function public.review_wallet_funding(actor_id uuid,session_key uuid,owner_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare review jsonb; w public.salary_wallet_registry; bank_count integer;
 banks jsonb; bank_identity jsonb; revision text; rules_identity jsonb; destinations_identity jsonb; funding jsonb; displayed_rules jsonb; cycle date;
begin
 if actor_id is null or session_key is null or owner_id is null then
  return jsonb_build_object('state','denied'); end if;
 review:=public.admin_console(actor_id,session_key,'customer',owner_id);
 if review->>'denied'='true' then return jsonb_build_object('state','denied'); end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if public.wallet_accounting_mode(owner_id)<>'wallet' then
  return jsonb_build_object('state','held'); end if;
 if not exists(select from auth.users u join public.onboarding o on o.user_id=u.id
  join public.profiles p on p.user_id=u.id
  where u.id=owner_id and u.email_confirmed_at is not null and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=clock_timestamp())
  and o.state='verified' and o.account_id is null)
 then return jsonb_build_object('state','held'); end if;
 select * into w from public.salary_wallet_registry where user_id=owner_id;
 if not found or not exists(select from public.onboarding o where o.user_id=owner_id
  and o.provider_ref=w.kyc_reference) then return jsonb_build_object('state','held'); end if;
 select count(*)::integer,
  jsonb_agg(jsonb_build_object('bank',b.bank,'bank_code',b.bank_code,'suffix',right(b.account_number,4))
   order by b.bank_code,b.account_number),
  jsonb_agg(to_jsonb(b) order by b.bank_code,b.account_number)
 into bank_count,banks,bank_identity from public.salary_wallet_bank_accounts b where b.user_id=owner_id;
 if bank_count not between 1 and 10 or review->>'revision' is null
 then return jsonb_build_object('state','held'); end if;
 cycle:=date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date;
 -- Fingerprint is an informational revision, not a signed capability or
 -- execution authorization. Preparation/claim must later rebind it atomically.
 select coalesce(jsonb_agg(to_jsonb(r) order by r.destination_id),'[]'::jsonb)
 into rules_identity from public.split_rules r where r.user_id=owner_id;
 select coalesce(jsonb_agg(to_jsonb(d) order by d.id),'[]'::jsonb)
 into destinations_identity from public.destinations d where d.user_id=owner_id;
 revision:=encode(sha256(convert_to(jsonb_build_array(owner_id,cycle,w.wallet_id,w.wallet_reference,
 w.kyc_reference,bank_identity,review->>'revision',rules_identity,destinations_identity)::text,'UTF8')),'hex');
 -- Status and rules are read under the same owner lock as the fingerprint.
 select jsonb_build_object('id',f.id,'amount',f.amount,'state',f.state,'cycle',f.funding_cycle,
 'can_cancel',f.actor=actor_id and f.state='ready',
 'can_submit',f.actor=actor_id and f.state='ready' and f.funding_cycle=cycle and f.review_revision=revision,'posted',public.wallet_funding_is_posted(f.id))
 into funding from public.wallet_salary_funding f where f.customer=owner_id
 and public.wallet_funding_blocks_cycle(f.id,cycle)
 order by (f.state<>'confirmed' or not public.wallet_funding_is_posted(f.id)) desc,f.funding_cycle,f.id limit 1;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.destination_id,'name',r.name,
 'destination',d.name,'kind',r.kind,'destination_kind',d.kind,'amount',r.amount,'priority',r.priority)
 order by r.priority,r.created_at,r.destination_id),'[]'::jsonb)
 into displayed_rules from public.split_rules r join public.destinations d
 on d.id=r.destination_id and d.user_id=r.user_id where r.user_id=owner_id and r.status='active';
 return jsonb_build_object('state','review_only','customer',owner_id,'wallet_id',w.wallet_id,
  'wallet_reference',w.wallet_reference,'banks',banks,'review_revision',revision,
  'funding_enabled',false,'funding_cycle',cycle,'funding_request',funding,'rules',displayed_rules);
end $$;
revoke all on function public.review_wallet_funding(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.review_wallet_funding(uuid,uuid,uuid) to service_role;


-- Use the same owner lock as wallet review and ledger writes. This serializes
-- changes to the rule/destination snapshot against review-bound preparation.
-- An owner cannot be reassigned. Lock ordering conflicts abort and can retry.
create function public.lock_wallet_review_inputs()
returns trigger language plpgsql security invoker set search_path='' as $$
declare owner uuid;
begin
 if tg_op='DELETE' then owner:=old.user_id;
 else owner:=new.user_id; end if;
 if tg_op='UPDATE' and old.user_id is distinct from new.user_id then
  raise exception 'Review input owner immutable' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner::text,0));
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger lock_wallet_review_rules before insert or update or delete on public.split_rules
 for each row execute function public.lock_wallet_review_inputs();
create trigger lock_wallet_review_destinations before insert or update or delete on public.destinations
 for each row execute function public.lock_wallet_review_inputs();

-- Stage the immutable request. No claim or provider submission in this phase.
-- Only this function may prepare a wallet funding row after the mode fence.
create function public.prepare_reviewed_wallet_funding(actor_id uuid,session_key uuid,owner_id uuid,
 request_id uuid,reviewed_wallet uuid,reviewed_revision text,amount_kobo bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare review jsonb; prior public.wallet_salary_funding; cycle date;
begin
 if request_id is null or reviewed_wallet is null or reviewed_revision is null
 or reviewed_revision !~ '^[0-9a-f]{64}$' or amount_kobo is null
 or amount_kobo not between 1 and 999999999999 then
  raise exception 'Invalid funding request' using errcode='23514'; end if;
 review:=public.review_wallet_funding(actor_id,session_key,owner_id);
 if review->>'state' is distinct from 'review_only' then
  return jsonb_build_object('state',coalesce(review->>'state','held')); end if;
 if review->>'wallet_id' is distinct from reviewed_wallet::text
 or review->>'review_revision' is distinct from reviewed_revision then
  return jsonb_build_object('state','review_changed'); end if;
 cycle:=(review->>'funding_cycle')::date;
 if cycle is distinct from date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date then
  return jsonb_build_object('state','review_changed'); end if;
 -- review_wallet_funding holds the owner lock to transaction completion.
 if exists(select from public.admin_payins where customer=owner_id and state<>'failed')
 or exists(select from public.salary_credits where user_id=owner_id)
 or exists(select from public.journal where user_id=owner_id)
 or exists(select from public.allocations where user_id=owner_id) then
  return jsonb_build_object('state','held'); end if;
 select * into prior from public.wallet_salary_funding where id=request_id;
 if found then
  if prior.actor=actor_id and prior.customer=owner_id and prior.wallet_id=reviewed_wallet
  and prior.review_revision=reviewed_revision and prior.amount=amount_kobo then
   return jsonb_build_object('state',prior.state,'id',prior.id,'replay',true);
  end if;
  return jsonb_build_object('state','conflict');
 end if;
 if exists(select from public.wallet_salary_funding f where f.customer=owner_id and public.wallet_funding_blocks_cycle(f.id,cycle)) then
  return jsonb_build_object('state','held'); end if;
 -- A different owner may concurrently present the same request UUID.
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount,funding_cycle)
 values(request_id,actor_id,owner_id,reviewed_wallet,review->>'wallet_reference',reviewed_revision,amount_kobo,cycle)
 on conflict do nothing;
 if not found then return jsonb_build_object('state','conflict'); end if;
 return jsonb_build_object('state','ready','id',request_id,'replay',false);
end $$;
revoke all on function public.prepare_reviewed_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint)
 from public,anon,authenticated,service_role;
grant execute on function public.prepare_reviewed_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint) to service_role;
-- The pre-fence candidate accepted legacy review revisions. Disable both old
-- prepare and claim paths and direct inserts until reviewed claim is ready.
revoke execute on function public.prepare_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint),
 public.claim_wallet_funding(uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke insert on public.wallet_salary_funding from public,anon,authenticated,service_role;


-- CI-only reviewed claim. The provider identity is verified by the trusted
-- server before this RPC. A claim is never a provider receipt or a credit.
create function public.claim_reviewed_wallet_funding(actor_id uuid,session_key uuid,request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.wallet_salary_funding; review jsonb;
begin
 if actor_id is null or session_key is null or request_id is null then return null; end if;
 select * into f from public.wallet_salary_funding where id=request_id and actor=actor_id;
 if not found or f.state<>'ready' then return null; end if;
 -- Review obtains the same owner lock as preparation and rule changes.
 review:=public.review_wallet_funding(actor_id,session_key,f.customer);
 if review->>'state' is distinct from 'review_only' then return null; end if;
 select * into strict f from public.wallet_salary_funding where id=request_id for update;
 if f.state<>'ready' or f.actor<>actor_id
 or f.funding_cycle is distinct from (review->>'funding_cycle')::date
 or f.funding_cycle is distinct from date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date
 or exists(select from public.wallet_salary_funding x where x.customer=f.customer and x.id<>f.id and public.wallet_funding_blocks_cycle(x.id,f.funding_cycle))
 or review->>'wallet_id' is distinct from f.wallet_id::text
 or review->>'wallet_reference' is distinct from f.wallet_reference
 or review->>'review_revision' is distinct from f.review_revision
 or exists(select from public.admin_payins where customer=f.customer and state<>'failed')
 or exists(select from public.salary_credits where user_id=f.customer)
 or exists(select from public.journal where user_id=f.customer)
 or exists(select from public.allocations where user_id=f.customer)
 then return null; end if;
 update public.wallet_salary_funding set state='submitting',claimed_at=clock_timestamp()
 where id=request_id and actor=actor_id and state='ready' returning * into f;
 if not found then return null; end if;
 return jsonb_build_object('id',f.id,'customer',f.customer,'wallet_id',f.wallet_id,
 'wallet_reference',f.wallet_reference,'reference',f.reference,'amount',f.amount,'narration',f.narration);
end $$;
revoke all on function public.claim_reviewed_wallet_funding(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.claim_reviewed_wallet_funding(uuid,uuid,uuid) to service_role;
-- Restrict state writes to the claim/confirmation functions. Recovery still
-- calls confirmation, which retains its receipt checks and idempotent replay.
create or replace function public.confirm_wallet_funding(request_id uuid,payment_id uuid,payment_reference text,
 payment_wallet text,amount_kobo bigint,paid_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare r public.wallet_salary_funding;
begin
 select * into strict r from public.wallet_salary_funding where id=request_id;
 perform pg_advisory_xact_lock(hashtextextended(r.customer::text,0));
 select * into strict r from public.wallet_salary_funding where id=request_id for update;
 if payment_id is null or paid_at is null or r.reference is distinct from payment_reference
 or r.wallet_reference is distinct from payment_wallet or r.amount is distinct from amount_kobo
 then raise exception 'Unmatched provider receipt' using errcode='23514'; end if;
 if r.state='confirmed' and r.provider_payment=payment_id and r.provider_paid_at=paid_at then return; end if;
 if r.state<>'submitting' then raise exception 'Invalid confirmation transition' using errcode='23514'; end if;
 update public.wallet_salary_funding set state='confirmed',provider_payment=payment_id,provider_paid_at=paid_at where id=request_id;
end $$;
-- The recovery transaction needs a row lock after direct UPDATE is revoked.
-- Existing service-only EXECUTE grants and exact evidence checks are retained.
alter function public.recover_and_post_wallet_credit(uuid,uuid,text,text,bigint,timestamptz,uuid,text,bigint,bigint) security definer;
revoke update(state,claimed_at,provider_payment,provider_paid_at) on public.wallet_salary_funding
 from public,anon,authenticated,service_role;


-- CI-only: bind the allocation inputs and exact financial evidence to a
-- single owner-locked snapshot. This is server-only, never a client payload.
create function public.wallet_savings_allocation_snapshot(owner_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare base jsonb; rules jsonb; period date; first_payment uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if public.wallet_accounting_mode(owner_id)<>'wallet' then return null; end if;
 base:=public.wallet_dispatch_snapshot(owner_id);
 period:=date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date;
 select c.payment_id into first_payment from public.wallet_credit_inbox c
 where c.user_id=owner_id and date_trunc('month',c.paid_at at time zone 'Africa/Lagos')::date=period
 order by c.paid_at,c.payment_id limit 1;
 select coalesce(jsonb_agg(jsonb_build_object('rule',to_jsonb(r),'destination',to_jsonb(d)) order by r.destination_id),'[]'::jsonb)
 into rules from public.split_rules r left join public.destinations d
 on d.user_id=r.user_id and d.id=r.destination_id
 where r.user_id=owner_id and r.status='active';
 return base||jsonb_build_object('allocation_cycle',period,'first_payment',first_payment,'active_rules',rules);
end $$;

-- A stable, zero-opening provider statement and exact local evidence are
-- required. No client-supplied payment ID or fee quote; earliest current
-- month credit selected under the lock. No provider write occurs.
create function public.allocate_reconciled_wallet_savings(owner_id uuid,reviewed jsonb,observed_at timestamptz,
 provider_available bigint,provider_in_transit bigint,statement_movements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_snapshot jsonb; payment uuid; period date; result jsonb;
begin
 if owner_id is null or observed_at is null or observed_at>clock_timestamp()
 or observed_at<clock_timestamp()-interval '30 seconds' or provider_available is null or provider_available<0
 or provider_in_transit is distinct from 0::bigint then return jsonb_build_object('state','held'); end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 -- The first timestamp check precedes lock acquisition. Recheck after
 -- waiting and after rebuilding the snapshot: evidence can expire in either.
 if observed_at<clock_timestamp()-interval '30 seconds' then return jsonb_build_object('state','held'); end if;
 current_snapshot:=public.wallet_savings_allocation_snapshot(owner_id);
 if observed_at<clock_timestamp()-interval '30 seconds' then return jsonb_build_object('state','held'); end if;
 if current_snapshot is null or reviewed is distinct from current_snapshot
 or current_snapshot->>'blocked' is distinct from 'false'
 or statement_movements is distinct from current_snapshot->'movements'
 or provider_available::numeric is distinct from (current_snapshot->>'salary')::numeric+(current_snapshot->>'savings')::numeric
 then return jsonb_build_object('state','held'); end if;
 payment:=(current_snapshot->>'first_payment')::uuid;
 period:=(current_snapshot->>'allocation_cycle')::date;
 if payment is null then return jsonb_build_object('state','no_credit'); end if;
 if not exists(select from public.wallet_posted_credits p where p.payment_id=payment and p.user_id=owner_id)
 or exists(select from public.wallet_credit_inbox c where c.payment_id=payment and c.paid_at>clock_timestamp())
 then return jsonb_build_object('state','held'); end if;
 if exists(select from public.wallet_split_runs r where r.user_id=owner_id and r.cycle=period)
 then return jsonb_build_object('state','already_allocated'); end if;
 if exists(select from jsonb_array_elements(current_snapshot->'active_rules') as x(value)
 where x.value->'destination'->>'kind' is distinct from 'wallet')
 then return jsonb_build_object('state','beneficiary_held'); end if;
 if jsonb_array_length(current_snapshot->'active_rules')=0 then return jsonb_build_object('state','no_rules'); end if;
 result:=public.execute_wallet_split(owner_id,payment,'automatic','{}'::jsonb);
 -- Do not return the raw plan (it is a server-side audit record).
 return jsonb_build_object('state',result->>'state','payment',payment);
end $$;
revoke all on function public.wallet_savings_allocation_snapshot(uuid),
 public.allocate_reconciled_wallet_savings(uuid,jsonb,timestamptz,bigint,bigint,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.wallet_savings_allocation_snapshot(uuid),
 public.allocate_reconciled_wallet_savings(uuid,jsonb,timestamptz,bigint,bigint,jsonb) to service_role;
-- The unrestricted candidate supports manual and beneficiary allocations.
-- Neither is authorized after the accounting fence until separately reviewed.
revoke execute on function public.execute_wallet_split(uuid,uuid,text,jsonb,jsonb)
 from public,anon,authenticated,service_role;
revoke insert on public.wallet_split_runs from public,anon,authenticated,service_role;

-- Salary estimates participate in active-plan validation. Acquire the shared
-- owner lock before their update, not just in the existing AFTER validator.
create trigger lock_wallet_review_estimate before update of expected_kobo on public.profiles
 for each row execute function public.lock_wallet_review_inputs();

-- Only the original preparing administrator, with a still-valid session, may
-- cancel a never-claimed request. Same owner lock as claim and confirmation.
-- A stale review must not prevent withdrawal; authorize via the existing
-- admin customer operation, not the revision-dependent wallet review.
create function public.cancel_reviewed_wallet_funding(actor_id uuid,session_key uuid,owner_id uuid,
 request_id uuid,reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.wallet_salary_funding; authz jsonb;
begin
 if actor_id is null or session_key is null or owner_id is null or request_id is null
 or reason is null or reason not in ('stale_review','admin_withdrawal') then return jsonb_build_object('state','invalid'); end if;
 authz:=public.admin_console(actor_id,session_key,'customer',owner_id);
 if authz->>'denied'='true' or authz->'profile'->>'id' is distinct from owner_id::text
 then return jsonb_build_object('state','denied'); end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if public.wallet_accounting_mode(owner_id)<>'wallet' then return jsonb_build_object('state','held'); end if;
 select * into f from public.wallet_salary_funding where id=request_id and customer=owner_id and actor=actor_id for update;
 if not found then return jsonb_build_object('state','held'); end if;
 if f.state='cancelled' then
  if f.cancellation_reason is distinct from reason then return jsonb_build_object('state','conflict'); end if;
  return jsonb_build_object('state','cancelled','id',f.id,'replay',true);
 end if;
 if f.state<>'ready' or f.claimed_at is not null or f.provider_payment is not null or f.provider_paid_at is not null
 or exists(select from public.wallet_credit_inbox c where c.funding_request=f.id)
 then return jsonb_build_object('state','held'); end if;
 update public.wallet_salary_funding set state='cancelled',cancelled_at=clock_timestamp(),cancelled_by=actor_id,cancellation_reason=reason
 where id=request_id and state='ready';
 return jsonb_build_object('state','cancelled','id',request_id,'replay',false);
end $$;
revoke all on function public.cancel_reviewed_wallet_funding(uuid,uuid,uuid,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.cancel_reviewed_wallet_funding(uuid,uuid,uuid,uuid,text) to service_role;

-- Funding has a different reconciliation precondition from payout: exclude
-- exactly its own never-claimed request, never any other financial blocker.
create function public.wallet_funding_submission_snapshot(actor_id uuid,session_key uuid,owner_id uuid,request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare review jsonb; f public.wallet_salary_funding; snap jsonb;
begin
 review:=public.review_wallet_funding(actor_id,session_key,owner_id);
 if review->>'state' is distinct from 'review_only' then return null; end if;
 select * into f from public.wallet_salary_funding where id=request_id and customer=owner_id and actor=actor_id;
 if not found or f.state<>'ready' or f.funding_cycle is distinct from (review->>'funding_cycle')::date
 or f.review_revision is distinct from review->>'review_revision'
 or f.wallet_id::text is distinct from review->>'wallet_id'
 or f.wallet_reference is distinct from review->>'wallet_reference'
 or exists(select from public.wallet_salary_funding x where x.customer=owner_id and x.id<>f.id
  and public.wallet_funding_blocks_cycle(x.id,f.funding_cycle))
 then return null; end if;
 snap:=public.wallet_dispatch_snapshot_internal(owner_id,request_id);
 return snap||jsonb_build_object('request',f.id,'amount',f.amount,'revision',f.review_revision,'cycle',f.funding_cycle);
end $$;

create function public.claim_reconciled_wallet_funding(actor_id uuid,session_key uuid,owner_id uuid,request_id uuid,
 reviewed jsonb,observed_at timestamptz,provider_available bigint,provider_in_transit bigint,statement_movements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap jsonb;
begin
 if owner_id is null or observed_at is null or observed_at>clock_timestamp()
 or observed_at<clock_timestamp()-interval '30 seconds' or provider_available is null or provider_available<0
 or provider_in_transit is distinct from 0::bigint then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 snap:=public.wallet_funding_submission_snapshot(actor_id,session_key,owner_id,request_id);
 if observed_at<clock_timestamp()-interval '30 seconds' or snap is null or reviewed is distinct from snap
 or snap->>'blocked' is distinct from 'false' or statement_movements is distinct from snap->'movements'
 or provider_available::numeric is distinct from (snap->>'salary')::numeric+(snap->>'savings')::numeric
 then return null; end if;
 return public.claim_reviewed_wallet_funding(actor_id,session_key,request_id);
end $$;
revoke all on function public.wallet_funding_submission_snapshot(uuid,uuid,uuid,uuid),
 public.claim_reconciled_wallet_funding(uuid,uuid,uuid,uuid,jsonb,timestamptz,bigint,bigint,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.wallet_funding_submission_snapshot(uuid,uuid,uuid,uuid),
 public.claim_reconciled_wallet_funding(uuid,uuid,uuid,uuid,jsonb,timestamptz,bigint,bigint,jsonb)
 to service_role;
