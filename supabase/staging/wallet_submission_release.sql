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
