-- Read-only catalog and fresh-state assertions. Run inside the atomic
-- candidate install, before any test fixtures or activation.
do $$
declare t text; r text; f text; rel regclass;
begin
 foreach t in array array[
 'salary_wallet_registry','salary_wallet_bank_accounts','wallet_salary_funding',
 'wallet_credit_inbox','wallet_credit_event_ids','wallet_posted_credits',
 'wallet_payout_reservations','wallet_candidate_journal','wallet_split_runs',
 'wallet_direct_credit_evidence','wallet_bank_recovery_evidence',
 'wallet_payout_movement_evidence','wallet_movement_identity',
 'wallet_accounting_modes','wallet_recovery_queue','wallet_onboarding_intents'
 ] loop
  rel:=to_regclass('public.'||t);
  if rel is null or not exists(select from pg_class c where c.oid=rel and c.relrowsecurity)
   then raise exception 'Missing or non-RLS release table: %',t; end if;
  foreach r in array array['anon','authenticated'] loop
   if has_table_privilege(r,rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege(r,rel,'SELECT,INSERT,UPDATE,REFERENCES')
    then raise exception 'Unexpected direct customer access: % %',r,t; end if;
  end loop;
  if has_table_privilege('service_role',rel,'INSERT,UPDATE,DELETE,TRUNCATE')
   or has_any_column_privilege('service_role',rel,'INSERT,UPDATE') then
   raise exception 'Direct service-role wallet write: %',t; end if;
  -- No seeded wallet mode, money, identity, or queue records.
  execute format('select exists(select 1 from public.%I)',t) into strict r;
  if r::boolean then raise exception 'Unexpected release data: %',t; end if;
 end loop;
 foreach f in array array[
 'paysplit_private.wallet_credit_notice()','paysplit_private.wallet_split_notice()','paysplit_private.wallet_payout_notice()',
 'public.prepare_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint)',
 'public.claim_wallet_funding(uuid,uuid,uuid)',
 'public.claim_reviewed_wallet_funding(uuid,uuid,uuid)',
 'public.claim_wallet_payout(uuid)',
 'public.execute_wallet_split(uuid,uuid,text,jsonb,jsonb)',
 'public.capture_admin_wallet_credit(uuid)',
 'public.capture_bank_wallet_payment(uuid,uuid,uuid,text,bigint,bigint,text,timestamptz)',
 'public.post_wallet_bank_credit(uuid)',
 'public.reserve_wallet_payout(uuid,uuid,uuid,uuid,bigint,bigint,text)',
 'public.settle_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,bigint)'
 ] loop
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,f,'EXECUTE') then raise exception 'Bypass granted: % %',r,f; end if;
  end loop;
 end loop;
 foreach f in array array[
 'public.review_wallet_funding(uuid,uuid,uuid)',
 'public.prepare_reviewed_wallet_funding(uuid,uuid,uuid,uuid,uuid,text,bigint)',
 'public.cancel_reviewed_wallet_funding(uuid,uuid,uuid,uuid,text)',
 'public.wallet_funding_submission_snapshot(uuid,uuid,uuid,uuid)',
 'public.claim_reconciled_wallet_funding(uuid,uuid,uuid,uuid,jsonb,timestamptz,bigint,bigint,jsonb)',
 'public.recover_and_post_wallet_credit(uuid,uuid,text,text,bigint,timestamptz,uuid,text,bigint,bigint)',
 'public.allocate_reconciled_wallet_savings(uuid,jsonb,timestamptz,bigint,bigint,jsonb)',
 'public.claim_reconciled_wallet_payout(uuid,jsonb,timestamptz,bigint,bigint,jsonb)',
 'public.claim_wallet_recovery_owner()','public.finish_wallet_recovery_owner(uuid,uuid,text)',
 'public.wallet_savings_worker_candidate(uuid)','public.next_wallet_funding_recovery(uuid)','public.wallet_recovery_health()',
 'public.begin_wallet_onboarding(uuid)','public.claim_wallet_onboarding(uuid,text,text)','public.complete_wallet_onboarding(uuid,text,text,uuid,jsonb)',
 'public.wallet_manual_split_snapshot(uuid)','public.execute_reconciled_wallet_manual(uuid,jsonb,timestamptz,bigint,bigint,jsonb)','public.wallet_split_history(uuid)','public.wallet_dashboard_analytics(uuid)','public.wallet_admin_overview(uuid,uuid)'
 ] loop
  if not has_function_privilege('service_role',f,'EXECUTE')
   or has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE')
   then raise exception 'Unsafe release RPC grants: %',f; end if;
 end loop;
 if has_table_privilege('service_role','public.wallet_salary_funding','INSERT')
 or has_column_privilege('service_role','public.wallet_salary_funding','state','UPDATE')
 or has_table_privilege('service_role','public.wallet_split_runs','INSERT')
 then raise exception 'Direct financial state bypass'; end if;
 if public.wallet_accounting_mode('00000000-0000-4000-8000-000000000000') is distinct from 'legacy'
 then raise exception 'Unsafe default accounting mode'; end if;
end $$;
