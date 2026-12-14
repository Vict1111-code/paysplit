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
