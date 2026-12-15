-- Mandatory final staged release fence, after the historical pre-release suites.
-- Only the reconciled SECURITY DEFINER function may invoke the raw claim.
revoke execute on function public.claim_reviewed_wallet_funding(uuid,uuid,uuid)
 from public,anon,authenticated,service_role;
do $$ begin
 if has_function_privilege('service_role','public.claim_reviewed_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.claim_reviewed_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.claim_reviewed_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or not has_function_privilege('service_role','public.claim_reconciled_wallet_funding(uuid,uuid,uuid,uuid,jsonb,timestamptz,bigint,bigint,jsonb)','EXECUTE')
 then raise exception 'Unsafe final funding claim permissions'; end if;
end $$;

-- Final release hardening: trusted RPCs own all writes to wallet evidence,
-- accounting, registry and queue tables. Keep service-role SELECT for server reads.
-- Existing historical pre-release tests run before this fence.
alter function public.stage_salary_wallet(uuid,uuid,text,text,jsonb) security definer;
alter function public.capture_bank_wallet_credit(uuid,uuid,uuid,uuid,text,bigint,bigint,text,timestamptz) security definer;
alter function public.recover_and_post_bank_topup(uuid,uuid,text,uuid,uuid,text,bigint,bigint,text,bigint,timestamptz,timestamptz) security definer;
alter function public.recover_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,uuid,uuid,bigint) security definer;
alter function public.claim_wallet_recovery_owner() security definer;
alter function public.finish_wallet_recovery_owner(uuid,uuid,text) security definer;
revoke insert,update,delete,truncate on public.salary_wallet_registry,public.salary_wallet_bank_accounts,
 public.wallet_salary_funding,public.wallet_credit_inbox,public.wallet_credit_event_ids,
 public.wallet_posted_credits,public.wallet_candidate_journal,public.wallet_payout_reservations,
 public.wallet_split_runs,public.wallet_direct_credit_evidence,public.wallet_bank_recovery_evidence,
 public.wallet_payout_movement_evidence,public.wallet_movement_identity,public.wallet_accounting_modes,
 public.wallet_recovery_queue from public,anon,authenticated,service_role;
revoke update(state,provider_payment,actual_fee,retained_fee,claimed_at) on public.wallet_payout_reservations from public,anon,authenticated,service_role;
revoke update(next_at,lease_token,lease_until,last_result,last_completed_at) on public.wallet_recovery_queue from public,anon,authenticated,service_role;
-- Raw internal helpers are no longer independent service endpoints.
revoke execute on function public.capture_admin_wallet_credit(uuid),
 public.capture_bank_wallet_payment(uuid,uuid,uuid,text,bigint,bigint,text,timestamptz),
 public.post_wallet_bank_credit(uuid),public.reserve_wallet_payout(uuid,uuid,uuid,uuid,bigint,bigint,text),
 public.settle_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,bigint)
 from public,anon,authenticated,service_role;

-- Reconciliation depends on refreshing local state after taking the owner lock.
-- Reject repeatable-read/serializable transactions rather than use an old snapshot.
create or replace function public.allocate_reconciled_wallet_savings(owner_id uuid,reviewed jsonb,observed_at timestamptz,
 provider_available bigint,provider_in_transit bigint,statement_movements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_snapshot jsonb; payment uuid; period date; result jsonb;
begin
 if current_setting('transaction_isolation') is distinct from 'read committed' then return jsonb_build_object('state','held'); end if;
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

create or replace function public.claim_reconciled_wallet_funding(actor_id uuid,session_key uuid,owner_id uuid,request_id uuid,
 reviewed jsonb,observed_at timestamptz,provider_available bigint,provider_in_transit bigint,statement_movements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap jsonb;
begin
 if current_setting('transaction_isolation') is distinct from 'read committed' then return null; end if;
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

create or replace function public.claim_reconciled_wallet_payout(operation uuid,reviewed jsonb,observed_at timestamptz,
 provider_available bigint,provider_in_transit bigint,statement_movements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.wallet_payout_reservations; current_snapshot jsonb;
begin
 if current_setting('transaction_isolation') is distinct from 'read committed' then return null; end if;
 select * into strict r from public.wallet_payout_reservations where id=operation;
 perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,0));
 select * into strict r from public.wallet_payout_reservations where id=operation for update;
 if public.wallet_accounting_mode(r.user_id) is distinct from 'wallet' or r.state<>'reserved' or observed_at is null or observed_at>clock_timestamp()
 or observed_at<clock_timestamp()-interval '30 seconds' or provider_available is null or provider_available<0
 or provider_in_transit is distinct from 0::bigint then return null; end if;
 current_snapshot:=public.wallet_dispatch_snapshot(r.user_id);
 if observed_at<clock_timestamp()-interval '30 seconds' or current_snapshot is null
 or reviewed is distinct from current_snapshot or current_snapshot->>'blocked' is distinct from 'false'
 or statement_movements is distinct from current_snapshot->'movements'
 or provider_available::numeric is distinct from (current_snapshot->>'salary')::numeric+(current_snapshot->>'savings')::numeric
 or provider_available::numeric<r.amount::numeric+r.fee_budget
 then return null; end if;
 update public.wallet_payout_reservations set state='submitting',claimed_at=clock_timestamp()
 where id=operation and state='reserved' returning * into r;
 if not found then return null; end if;
 return to_jsonb(r);
end $$;

-- Fresh-wallet enrollment is explicitly separate from privileged migration of
-- existing users. Claim once before provider POST; never store identity data.
create table public.wallet_onboarding_intents(
 user_id uuid primary key references public.profiles(user_id),
 created_at timestamptz not null default clock_timestamp(),
 claimed_at timestamptz,
 kyc_reference text,
 method text check(method in ('bvn','nin')),
 completed_at timestamptz,
 check((claimed_at is null)=(kyc_reference is null) and (claimed_at is null)=(method is null)),
 check(completed_at is null or claimed_at is not null)
);
alter table public.wallet_onboarding_intents enable row level security;
revoke all on public.wallet_onboarding_intents from public,anon,authenticated,service_role;
grant select on public.wallet_onboarding_intents to service_role;
create function public.begin_wallet_onboarding(owner_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if owner_id is null or current_setting('transaction_isolation')<>'read committed' then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if not exists(select from public.profiles p join auth.users u on u.id=p.user_id where p.user_id=owner_id and p.country='NG'
 and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp())) then return false; end if;
 if public.wallet_accounting_mode(owner_id)='frozen' then
  return exists(select from public.wallet_onboarding_intents where user_id=owner_id and completed_at is null);
 end if;
 if public.wallet_accounting_mode(owner_id)<>'legacy' or exists(select from public.onboarding where user_id=owner_id)
 or exists(select from public.salary_wallet_registry where user_id=owner_id) then return false; end if;
 insert into public.wallet_accounting_modes(user_id,mode) values(owner_id,'frozen');
 insert into public.wallet_onboarding_intents(user_id) values(owner_id);
 return true;
end $$;
create function public.claim_wallet_onboarding(owner_id uuid,verified_reference text,identity_method text)
returns text language plpgsql security definer set search_path='' as $$
declare i public.wallet_onboarding_intents;
begin
 if owner_id is null or current_setting('transaction_isolation')<>'read committed' then return 'held'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into i from public.wallet_onboarding_intents where user_id=owner_id for update;
 if not found or i.completed_at is not null or public.wallet_accounting_mode(owner_id)<>'frozen'
 or not exists(select from public.onboarding o where o.user_id=owner_id and o.state='verified'
 and o.account_id is null and o.provider_ref=verified_reference and o.method=identity_method)
 then return 'held'; end if;
 if i.claimed_at is not null then
  if i.kyc_reference=verified_reference and i.method=identity_method then return 'recover'; end if;
  return 'held';
 end if;
 update public.wallet_onboarding_intents set claimed_at=clock_timestamp(),kyc_reference=verified_reference,method=identity_method where user_id=owner_id;
 return 'claimed';
end $$;
create function public.complete_wallet_onboarding(owner_id uuid,verified_reference text,identity_method text,provider_wallet uuid,banks jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare i public.wallet_onboarding_intents;
begin
 if owner_id is null or current_setting('transaction_isolation')<>'read committed' then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into i from public.wallet_onboarding_intents where user_id=owner_id for update;
 if not found or i.claimed_at is null or i.kyc_reference is distinct from verified_reference or i.method is distinct from identity_method
 or not exists(select from public.onboarding o where o.user_id=owner_id and o.state='verified' and o.account_id is null and o.provider_ref=verified_reference and o.method=identity_method)
 then return false; end if;
 if i.completed_at is not null then
  return public.wallet_accounting_mode(owner_id)='wallet' and exists(select from public.salary_wallet_registry w where w.user_id=owner_id and w.wallet_id=provider_wallet and w.kyc_reference=verified_reference);
 end if;
 if public.wallet_accounting_mode(owner_id)<>'frozen' then return false; end if;
 perform public.stage_salary_wallet(owner_id,provider_wallet,'salary_wallet_'||owner_id,verified_reference,banks);
 update public.wallet_accounting_modes set mode='wallet' where user_id=owner_id;
 update public.wallet_onboarding_intents set completed_at=clock_timestamp() where user_id=owner_id;
 return true;
end $$;
revoke all on function public.begin_wallet_onboarding(uuid),public.claim_wallet_onboarding(uuid,text,text),public.complete_wallet_onboarding(uuid,text,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.begin_wallet_onboarding(uuid),public.claim_wallet_onboarding(uuid,text,text),public.complete_wallet_onboarding(uuid,text,text,uuid,jsonb) to service_role;

-- Manual review selects the earliest unallocated posted salary of this Lagos
-- month, including additional salary after an automatic run. No client fee
-- quote, payment selection, or raw execution privilege.
create function public.wallet_manual_split_snapshot(owner_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap jsonb; payment uuid; period date; p jsonb;
begin
 if owner_id is null or current_setting('transaction_isolation') is distinct from 'read committed' then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if public.wallet_accounting_mode(owner_id)<>'wallet' or not exists(
 select from auth.users u join public.profiles pr on pr.user_id=u.id
 where u.id=owner_id and pr.country='NG' and u.email_confirmed_at is not null
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=clock_timestamp()))
 then return null; end if;
 snap:=public.wallet_savings_allocation_snapshot(owner_id);
 if snap is null or snap->>'blocked' is distinct from 'false' then return jsonb_build_object('state','held'); end if;
 period:=(snap->>'allocation_cycle')::date;
 select c.payment_id into payment from public.wallet_credit_inbox c
 join public.wallet_posted_credits pc on pc.payment_id=c.payment_id and pc.user_id=c.user_id
 where c.user_id=owner_id and date_trunc('month',c.paid_at at time zone 'Africa/Lagos')::date=period
 and c.paid_at<=clock_timestamp() and not exists(select from public.wallet_split_runs r where r.payment_id=c.payment_id)
 order by c.paid_at,c.payment_id limit 1;
 if payment is null then return jsonb_build_object('state','no_credit'); end if;
 if jsonb_array_length(snap->'active_rules')=0 then return jsonb_build_object('state','no_rules'); end if;
 if exists(select from jsonb_array_elements(snap->'active_rules') x where x.value->'destination'->>'kind' is distinct from 'wallet')
 then return jsonb_build_object('state','beneficiary_held'); end if;
 p:=public.plan_wallet_credit(owner_id,payment,'{}');
 -- The raw snapshot stays server-side. Hash is a change detector, not auth.
 snap:=snap||jsonb_build_object('state','ready','manual_payment',payment,'manual_plan',p);
 return snap||jsonb_build_object('revision',encode(sha256(convert_to(snap::text,'UTF8')),'hex'));
end $$;
create function public.execute_reconciled_wallet_manual(owner_id uuid,reviewed jsonb,observed_at timestamptz,
 provider_available bigint,provider_in_transit bigint,statement_movements jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; result jsonb;
begin
 if current_setting('transaction_isolation') is distinct from 'read committed' or owner_id is null
 or observed_at is null or observed_at>clock_timestamp() or observed_at<clock_timestamp()-interval '30 seconds'
 or provider_available is null or provider_available<0 or provider_in_transit is distinct from 0::bigint
 then return jsonb_build_object('state','held'); end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 s:=public.wallet_manual_split_snapshot(owner_id);
 if observed_at<clock_timestamp()-interval '30 seconds' or s is null or s->>'state' is distinct from 'ready'
 or s is distinct from reviewed or statement_movements is distinct from s->'movements'
 or provider_available::numeric is distinct from (s->>'salary')::numeric+(s->>'savings')::numeric
 then return jsonb_build_object('state','held'); end if;
 if not exists(select from jsonb_array_elements(s->'manual_plan'->'lines') x where x.value->>'state'='wallet')
 then return jsonb_build_object('state','held'); end if;
 result:=public.execute_wallet_split(owner_id,(s->>'manual_payment')::uuid,'manual','{}',s->'manual_plan');
 return jsonb_build_object('state',result->>'state','payment',s->>'manual_payment');
end $$;
-- Immutable historical instructions, joined to actual ledger/payout states.
-- Do not disclose saved bank coordinates or raw plan JSON.
create function public.wallet_split_history(owner_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if owner_id is null or public.wallet_accounting_mode(owner_id)<>'wallet' then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select coalesce(jsonb_agg(jsonb_build_object('payment',r.payment_id,'cycle',r.cycle,'intent',r.intent,
 'createdAt',r.created_at,'source',c.source,'gross',r.plan->'gross','net',r.plan->'net','plannedRemainder',r.plan->'remaining',
 'lines',(select coalesce(jsonb_agg(jsonb_build_object('destination',l.value->>'label','priority',l.value->'priority',
 'requested',l.value->'requested','available',l.value->'available','feeReserved',l.value->'feeReserved','reason',l.value->'reason',
 'state',case when l.value->>'state'='skipped' then 'skipped'
 when l.value->>'state'='wallet' and exists(select from public.wallet_candidate_journal j where j.user_id=owner_id and j.payment_id=r.payment_id and j.wallet_id=(l.value->>'destination')::uuid and j.reference='saving:'||r.payment_id||':'||(l.value->>'destination') and j.debit='salary' and j.credit='wallet' and j.amount_kobo=(l.value->>'requested')::bigint) then 'saved'
 when l.value->>'state'='payout' then coalesce((select p.state from public.wallet_payout_reservations p where p.user_id=owner_id and p.payment_id=r.payment_id and p.destination_id=(l.value->>'destination')::uuid),'unconfirmed')
 else 'unconfirmed' end) order by l.ordinality),'[]'::jsonb)
 from jsonb_array_elements(r.plan->'lines') with ordinality l(value,ordinality))) order by r.created_at desc,r.payment_id desc),'[]'::jsonb)
 into result from (select * from public.wallet_split_runs where user_id=owner_id order by created_at desc,payment_id desc limit 25) r
 join public.wallet_credit_inbox c on c.payment_id=r.payment_id and c.user_id=r.user_id;
 return result;
end $$;
revoke all on function public.wallet_manual_split_snapshot(uuid),public.execute_reconciled_wallet_manual(uuid,jsonb,timestamptz,bigint,bigint,jsonb),public.wallet_split_history(uuid) from public,anon,authenticated,service_role;
grant execute on function public.wallet_manual_split_snapshot(uuid),public.execute_reconciled_wallet_manual(uuid,jsonb,timestamptz,bigint,bigint,jsonb),public.wallet_split_history(uuid) to service_role;

-- Read-only, owner-locked analytics. Six Lagos salary cohorts (not cash
-- movement months). Reversals update the original credit cohort.
create function public.wallet_dashboard_analytics(owner_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $analytics$
declare period date; result jsonb; balances jsonb; income jsonb; targets jsonb;
begin
 if owner_id is null or current_setting('transaction_isolation') is distinct from 'read committed' then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if public.wallet_accounting_mode(owner_id)<>'wallet' then return null; end if;
 period:=date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date;
 balances:=public.accounting_balance_summary(owner_id);
 select jsonb_build_object('expected',expected_kobo::text,'payday',payday) into income from public.profiles where user_id=owner_id;
 with target_balances as (
 select d.id,d.target_kobo,coalesce(sum(case when j.credit='wallet' then j.amount_kobo when j.debit='wallet' then -j.amount_kobo else 0 end),0) as saved
 from public.destinations d left join public.wallet_candidate_journal j on j.user_id=d.user_id and j.wallet_id=d.id
 where d.user_id=owner_id and d.kind='wallet' and d.target_kobo is not null group by d.id,d.target_kobo
 )
 select jsonb_build_object('configured',count(*),'met',count(*) filter(where saved>=target_kobo)) into targets from target_balances;
 with months as (
 select (period - make_interval(months=>n))::date as cycle from generate_series(0,5) n
 ), credits as (
 select p.payment_id,date_trunc('month',c.paid_at at time zone 'Africa/Lagos')::date as cycle,c.gross_kobo,p.net_kobo
 from public.wallet_posted_credits p join public.wallet_credit_inbox c on c.payment_id=p.payment_id and c.user_id=p.user_id
 where p.user_id=owner_id and c.paid_at<=clock_timestamp()
 and c.paid_at >= ((period-interval '5 months')::timestamp at time zone 'Africa/Lagos')
 ), movement as (
 select j.payment_id,
 coalesce(sum(case when j.credit='wallet' then j.amount_kobo when j.debit='wallet' then -j.amount_kobo else 0 end),0) as saved,
 coalesce(sum(case when j.reference like 'payout:%' and j.debit='salary' and j.credit='clearing' then j.amount_kobo
 when j.reference like 'payout-return:%' and j.debit='clearing' and j.credit='salary' then -j.amount_kobo else 0 end),0) as sent,
 coalesce(sum(case when j.reference like 'payout-fee:%' and j.debit='salary' and j.credit='fee' then j.amount_kobo
 when j.reference like 'payout-fee-return:%' and j.debit='fee' and j.credit='salary' then -j.amount_kobo else 0 end),0) as fees
 from public.wallet_candidate_journal j join credits c on c.payment_id=j.payment_id where j.user_id=owner_id group by j.payment_id
 ), totals as (
 select c.cycle,count(*) as payments,sum(c.gross_kobo) as gross,sum(c.net_kobo) as net,
 sum(coalesce(m.saved,0)) as saved,sum(coalesce(m.sent,0)) as sent,sum(coalesce(m.fees,0)) as fees
 from credits c left join movement m on m.payment_id=c.payment_id group by c.cycle
 ), outcomes as (
 select c.cycle,count(*) as total,
 count(*) filter(where (l.value->>'state'='wallet' and exists(
 select from public.wallet_candidate_journal j where j.user_id=owner_id and j.payment_id=r.payment_id and j.reference='saving:'||r.payment_id||':'||(l.value->>'destination')
 and j.debit='salary' and j.credit='wallet' and j.wallet_id=(l.value->>'destination')::uuid and j.amount_kobo=(l.value->>'requested')::bigint))
 or (l.value->>'state'='payout' and exists(select from public.wallet_payout_reservations q where q.user_id=owner_id and q.payment_id=r.payment_id and q.destination_id=(l.value->>'destination')::uuid and q.state='succeeded'
 and exists(select from public.wallet_candidate_journal j where j.user_id=owner_id and j.payment_id=r.payment_id and j.reference='payout:'||q.id and j.debit='salary' and j.credit='clearing' and j.amount_kobo=q.amount)))) as settled,
 count(*) filter(where l.value->>'state'='skipped') as skipped
 from public.wallet_split_runs r join credits c on c.payment_id=r.payment_id cross join lateral jsonb_array_elements(r.plan->'lines') l(value)
 where r.user_id=owner_id group by c.cycle
 )
 select jsonb_agg(jsonb_build_object('cycle',m.cycle,'payments',coalesce(t.payments,0),
 'gross',coalesce(t.gross,0)::text,'net',coalesce(t.net,0)::text,'saved',coalesce(t.saved,0)::text,
 'sent',coalesce(t.sent,0)::text,'fees',coalesce(t.fees,0)::text,
 'rules',coalesce(o.total,0),'settled',coalesce(o.settled,0),'skipped',coalesce(o.skipped,0)) order by m.cycle)
 into result from months m left join totals t on t.cycle=m.cycle left join outcomes o on o.cycle=m.cycle;
 return jsonb_build_object('cycle',period,'balances',balances,'income',income,'targets',targets,'months',result);
end $analytics$;
revoke all on function public.wallet_dashboard_analytics(uuid) from public,anon,authenticated,service_role;
grant execute on function public.wallet_dashboard_analytics(uuid) to service_role;

-- Transactional outbox: only committed wallet events become visible to
-- customers and the existing SMTP worker. No provider calls from triggers.
create function paysplit_private.wallet_credit_notice()
returns trigger language plpgsql security invoker set search_path='' as $notice$
begin
 insert into public.notifications(id,user_id,message)
 values('deposit:wallet:'||new.payment_id,new.user_id,'A confirmed salary credit has been posted. Review your salary balance.')
 on conflict(id) do nothing;
 return new;
end $notice$;
create trigger wallet_credit_notice after insert on public.wallet_posted_credits
 for each row execute function paysplit_private.wallet_credit_notice();

create function paysplit_private.wallet_split_notice()
returns trigger language plpgsql security invoker set search_path='' as $notice$
declare has_payout boolean;
begin
 has_payout:=exists(select from jsonb_array_elements(new.plan->'lines') l where l.value->>'state'='payout');
 insert into public.notifications(id,user_id,message)
 values(case when has_payout then 'plan:wallet:' else 'done:wallet:' end||new.payment_id,new.user_id,
 case when has_payout then 'Salary split instructions recorded. Beneficiary transfers require settlement; review your allocation status.'
 else 'Salary split processed. Review posted savings and skipped rule outcomes.' end)
 on conflict(id) do nothing;
 return new;
end $notice$;
create trigger wallet_split_notice after insert on public.wallet_split_runs
 for each row execute function paysplit_private.wallet_split_notice();

create function paysplit_private.wallet_payout_notice()
returns trigger language plpgsql security invoker set search_path='' as $notice$
begin
 if new.state is not distinct from old.state or new.state not in ('succeeded','failed','reversed') then return new; end if;
 insert into public.notifications(id,user_id,message)
 values(new.state||':wallet:'||new.id,new.user_id,
 case new.state when 'succeeded' then 'A beneficiary transfer was confirmed successful.'
 when 'failed' then 'A beneficiary transfer failed. Review the recorded outcome.'
 else 'A beneficiary transfer was reversed. Review your updated balance.' end)
 on conflict(id) do nothing;
 -- A pending reservation is not a completed split. Only terminal outcomes
 -- on all instructions may produce the final summary. Reversal gets its
 -- own mandatory notice without duplicating the original summary.
 if exists(select from public.wallet_split_runs r
 where r.user_id=new.user_id and r.payment_id=new.payment_id
 and exists(select from jsonb_array_elements(r.plan->'lines') l where l.value->>'state'='payout'))
 and not exists(select from public.wallet_payout_reservations p
 where p.user_id=new.user_id and p.payment_id=new.payment_id
 and p.state not in ('succeeded','failed','reversed')) then
 insert into public.notifications(id,user_id,message)
 values('done:wallet:'||new.payment_id,new.user_id,'Salary split processed. Review the final allocation and transfer outcomes.')
 on conflict(id) do nothing;
 end if;
 return new;
end $notice$;
create trigger wallet_payout_notice after update of state on public.wallet_payout_reservations
 for each row execute function paysplit_private.wallet_payout_notice();
revoke all on function paysplit_private.wallet_credit_notice(),paysplit_private.wallet_split_notice(),paysplit_private.wallet_payout_notice() from public,anon,authenticated,service_role;

-- Read-only financial reporting apart from the mandatory audit entry.
-- One SQL statement aggregates a consistent committed snapshot. No raw
-- provider payload, bank coordinates, lease tokens or identity data returned.
create function public.wallet_admin_overview(actor_id uuid,session_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $admin_overview$
declare report jsonb;
begin
 perform 1 from paysplit_private.administrators a
 join auth.users u on u.id=a.user_id join auth.sessions s on s.user_id=u.id
 where a.user_id=actor_id and s.id=session_key and u.email_confirmed_at is not null
 and (s.not_after is null or s.not_after>now()) and (u.banned_until is null or u.banned_until<=now())
 and u.deleted_at is null for share of a,s,u;
 if not found then
  insert into paysplit_private.audit(actor,action) values(actor_id,'denied');
  return jsonb_build_object('state','denied');
 end if;
 insert into paysplit_private.audit(actor,action) values(actor_id,'wallet_overview');
 with owners as materialized (select user_id from public.wallet_accounting_modes where mode='wallet'),
 amounts as (
  select coalesce(sum(case when j.credit='salary' then j.amount_kobo else -j.amount_kobo end),0) salary,
  coalesce(sum(case when j.credit='wallet' then j.amount_kobo when j.debit='wallet' then -j.amount_kobo else 0 end),0) savings
  from public.wallet_candidate_journal j join owners o using(user_id)
 ), reservations as (
  select coalesce(sum(p.amount::numeric+p.fee_budget) filter(where p.state in ('reserved','submitting','pending','processing')),0) reserved,
  count(*) filter(where p.state in ('reserved','submitting','pending','processing')) unresolved
  from public.wallet_payout_reservations p join owners o using(user_id)
 ), credits as (
  select count(*) receipts,coalesce(sum(p.net_kobo),0) net from public.wallet_posted_credits p join owners o using(user_id)
 ), funding as materialized (
  select f.id,f.customer,f.amount::text amount,f.state,f.funding_cycle,f.created_at,
  public.wallet_funding_is_posted(f.id) posted
  from public.wallet_salary_funding f join owners o on o.user_id=f.customer
 ), funding_counts as (
  select count(*) total,count(*) filter(where state='ready') ready,
  count(*) filter(where state='submitting') submitting,
  count(*) filter(where state='confirmed' and not posted) unposted,
  count(*) filter(where state='cancelled') cancelled,count(*) filter(where posted) posted
  from funding
 )
 select jsonb_build_object('state','available','owners',(select count(*) from owners),
 'frozen',(select count(*) from public.wallet_accounting_modes where mode='frozen'),
 'net_received',credits.net::text,'receipts',credits.receipts,
 'salary',amounts.salary::text,'savings',amounts.savings::text,
 'reserved',reservations.reserved::text,'spendable',(amounts.salary-reservations.reserved)::text,
 'unresolved_payouts',reservations.unresolved,
 'unposted_credits',(select count(*) from public.wallet_credit_inbox c join owners o using(user_id)
 where not exists(select from public.wallet_posted_credits p where p.payment_id=c.payment_id)),
 'funding',to_jsonb(funding_counts),
 'recent_funding',coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at desc,f.id desc)
 from (select * from funding order by created_at desc,id desc limit 50) f),'[]'::jsonb),
 'recovery',public.wallet_recovery_health())
 into report from amounts cross join reservations cross join credits cross join funding_counts;
 return report;
end $admin_overview$;
revoke all on function public.wallet_admin_overview(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.wallet_admin_overview(uuid,uuid) to service_role;
