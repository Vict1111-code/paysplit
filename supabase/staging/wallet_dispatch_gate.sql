-- CI-only candidate. Never authorize a provider POST solely from an API client.
-- Build a server-only, owner-locked snapshot of the local financial state.
create function public.wallet_dispatch_snapshot_internal(owner_id uuid,ignored_funding uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare w public.salary_wallet_registry; salary numeric; savings numeric; reserved numeric;
 blocked boolean; movements jsonb; journal_rows jsonb; reservations jsonb; credit_rows jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into strict w from public.salary_wallet_registry where user_id=owner_id;
 select coalesce(sum(case when j.credit='salary' then j.amount_kobo else -j.amount_kobo end),0),
 coalesce(sum(case when j.credit='wallet' then j.amount_kobo when j.debit='wallet' then -j.amount_kobo else 0 end),0),
 coalesce(jsonb_agg(to_jsonb(j) order by j.reference),'[]'::jsonb)
 into salary,savings,journal_rows from public.wallet_candidate_journal j where j.user_id=owner_id;
 select coalesce(sum(case when r.state in ('reserved','submitting','pending','processing') then r.amount::numeric+r.fee_budget else 0 end),0),
 coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb)
 into reserved,reservations from public.wallet_payout_reservations r where r.user_id=owner_id;
 select coalesce(jsonb_agg(to_jsonb(p) order by p.payment_id),'[]'::jsonb)
 into credit_rows from public.wallet_posted_credits p where p.user_id=owner_id;
 -- No unsupported/in-flight movements or unposted credits, and no legacy
 -- financial activity. An active candidate registry alone is not cutover.
 blocked:=not exists(select from public.onboarding o where o.user_id=owner_id
  and o.state in ('verified','active') and o.provider_ref=w.kyc_reference)
 or salary<0 or savings<0 or reserved>salary
 or exists(select from public.salary_credits s where s.user_id=owner_id)
 or exists(select from public.journal j where j.user_id=owner_id)
 or exists(select from public.allocations a where a.user_id=owner_id)
 or exists(select from public.admin_payins a where a.customer=owner_id and a.state<>'failed')
 or exists(select from public.wallet_salary_funding f where f.customer=owner_id and f.id is distinct from ignored_funding and f.state<>'cancelled' and
  (f.state<>'confirmed' or not exists(select from public.wallet_direct_credit_evidence e where e.request_id=f.id)))
 or exists(select from public.wallet_credit_inbox c where c.user_id=owner_id and
  (not exists(select from public.wallet_posted_credits p where p.payment_id=c.payment_id)
   or not exists(select from public.wallet_movement_identity m where m.owner_id=c.user_id and m.evidence_id=c.payment_id
    and m.kind=case when c.source='admin' then 'direct_credit' else 'bank_topup' end)))
 or exists(select from public.wallet_payout_reservations r where r.user_id=owner_id and
  (r.state in ('submitting','pending','processing')
   or (r.state in ('succeeded','failed','reversed') and not exists(select from public.wallet_payout_movement_evidence e where e.operation_id=r.id and e.kind='debit'))
   or (r.state in ('failed','reversed') and not exists(select from public.wallet_payout_movement_evidence e where e.operation_id=r.id and e.kind=case when r.state='failed' then 'return' else 'reversal' end))))
 or exists(select from public.wallet_posted_credits p where p.user_id=owner_id and
  (select coalesce(sum(case when j.credit='salary' then j.amount_kobo else -j.amount_kobo end),0)
   from public.wallet_candidate_journal j where j.payment_id=p.payment_id)
  < (select coalesce(sum(r.amount::numeric+r.fee_budget),0) from public.wallet_payout_reservations r
   where r.payment_id=p.payment_id and r.state in ('reserved','submitting','pending','processing')));
 -- Reconstruct the expected provider statement from independently persisted
 -- evidence. Normalize to exact fields, not just movement count or balance.
 select coalesce(jsonb_agg(jsonb_build_object('id',x.mid,'type',x.typ,'reference',x.ref,'amount',x.amt,'fee',x.fee) order by x.mid),'[]'::jsonb)
 into movements from (
  select e.movement_id mid,'Credit' typ,e.reference ref,e.net_kobo::numeric amt,0::numeric fee
   from public.wallet_direct_credit_evidence e join public.wallet_credit_inbox c on c.payment_id=e.payment_id where c.user_id=owner_id
  union all
  select e.movement_id,'TopUp',e.transaction_reference,c.net_kobo::numeric,
   case when c.fee_payer='Recipient' then c.fee_kobo::numeric else 0::numeric end
   from public.wallet_bank_recovery_evidence e join public.wallet_credit_inbox c on c.payment_id=e.payment_id where c.user_id=owner_id
  union all
  select e.movement_id,case e.kind when 'debit' then 'Withdrawal' when 'return' then 'WithdrawalReturned' else 'WithdrawalReversed' end,
   r.reference,case e.kind when 'debit' then -(r.amount::numeric+r.actual_fee) when 'return' then r.amount::numeric+r.actual_fee else r.amount::numeric end,
   case when e.kind='reversal' then 0::numeric else r.actual_fee::numeric end
   from public.wallet_payout_movement_evidence e join public.wallet_payout_reservations r on r.id=e.operation_id where r.user_id=owner_id
 ) x;
 if jsonb_array_length(movements)<>(select count(*) from public.wallet_movement_identity m where m.owner_id=wallet_dispatch_snapshot_internal.owner_id)
 then blocked:=true; end if;
 return jsonb_build_object('owner',owner_id,'wallet_id',w.wallet_id,'wallet_reference',w.wallet_reference,
  'salary',salary,'savings',savings,'reserved',reserved,'blocked',blocked,'movements',movements,
  'journal',journal_rows,'reservations',reservations,'credits',credit_rows);
end $$;

-- Existing dispatch/savings callers cannot exclude any funding operation.
create function public.wallet_dispatch_snapshot(owner_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select public.wallet_dispatch_snapshot_internal(owner_id,null)
$$;
revoke all on function public.wallet_dispatch_snapshot_internal(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.wallet_dispatch_snapshot_internal(uuid,uuid) to service_role;

-- Only the trusted server calls this after reading a complete, stable statement
-- from the expected sandbox product. No claim on stale/mismatched observations.
create function public.claim_reconciled_wallet_payout(operation uuid,reviewed jsonb,observed_at timestamptz,
 provider_available bigint,provider_in_transit bigint,statement_movements jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.wallet_payout_reservations; current_snapshot jsonb;
begin
 select * into strict r from public.wallet_payout_reservations where id=operation;
 perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,0));
 select * into strict r from public.wallet_payout_reservations where id=operation for update;
 if r.state<>'reserved' or observed_at is null or observed_at>clock_timestamp()
 or observed_at<clock_timestamp()-interval '30 seconds' or provider_available is null or provider_available<0
 or provider_in_transit is distinct from 0::bigint then return null; end if;
 current_snapshot:=public.wallet_dispatch_snapshot(r.user_id);
 if reviewed is distinct from current_snapshot or current_snapshot->>'blocked'<>'false'
 or statement_movements is distinct from current_snapshot->'movements'
 or provider_available::numeric<>(current_snapshot->>'salary')::numeric+(current_snapshot->>'savings')::numeric
 or provider_available::numeric<r.amount::numeric+r.fee_budget
 then return null; end if;
 update public.wallet_payout_reservations set state='submitting',claimed_at=clock_timestamp()
 where id=operation and state='reserved' returning * into r;
 if not found then return null; end if;
 return to_jsonb(r);
end $$;
-- Disable the earlier ungated claim after installing this candidate. Old CI
-- suites exercise it before this script; it must not be a live dispatch path.
revoke all on function public.claim_wallet_payout(uuid) from public,anon,authenticated,service_role;
create or replace function public.claim_wallet_payout(operation uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 raise exception 'Reconciled claim required' using errcode='23514';
end $$;
revoke all on function public.wallet_dispatch_snapshot(uuid),
 public.claim_reconciled_wallet_payout(uuid,jsonb,timestamptz,bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.wallet_dispatch_snapshot(uuid),
 public.claim_reconciled_wallet_payout(uuid,jsonb,timestamptz,bigint,bigint,jsonb) to service_role;
