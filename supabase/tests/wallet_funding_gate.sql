-- CI-only. Exact zero-opening statement required before an atomic funding claim.
begin;
set local role service_role;
do $$
declare u uuid:='ad100000-0000-4000-8000-000000000001';
 a uuid:='ad100000-0000-4000-8000-000000000002';
 s uuid:='ad100000-0000-4000-8000-000000000004';
 w uuid:='ad100000-0000-4000-8000-000000000006';
 req uuid:=gen_random_uuid(); r jsonb; snap jsonb; c jsonb;
begin
 r:=public.review_wallet_funding(a,s,u);
 if public.prepare_reviewed_wallet_funding(a,s,u,req,w,r->>'review_revision',100000)->>'state' is distinct from 'ready' then raise exception 'Preparation failed'; end if;
 if public.wallet_dispatch_snapshot(u)->>'blocked' is distinct from 'true' then raise exception 'Ordinary dispatch ignored ready funding'; end if;
 snap:=public.wallet_funding_submission_snapshot(a,s,u,req);
 if snap->>'blocked' is distinct from 'false' or snap->>'request' is distinct from req::text
 or snap->'movements' is distinct from '[]'::jsonb then raise exception 'Funding snapshot invalid'; end if;
 if public.wallet_funding_submission_snapshot(u,s,u,req) is not null
 or public.wallet_funding_submission_snapshot(a,s,u,gen_random_uuid()) is not null then raise exception 'Unauthorized snapshot'; end if;
 if public.claim_reconciled_wallet_funding(a,s,u,req,snap,clock_timestamp()-interval '31 seconds',0,0,'[]') is not null
 or public.claim_reconciled_wallet_funding(a,s,u,req,snap,clock_timestamp(),1,0,'[]') is not null
 or public.claim_reconciled_wallet_funding(a,s,u,req,snap,clock_timestamp(),0,1,'[]') is not null
 or public.claim_reconciled_wallet_funding(a,s,u,req,snap,clock_timestamp(),0,0,'[{}]') is not null
 or public.claim_reconciled_wallet_funding(a,s,u,req,snap||'{"amount":1}',clock_timestamp(),0,0,'[]') is not null
 then raise exception 'Unreconciled claim accepted'; end if;
 c:=public.claim_reconciled_wallet_funding(a,s,u,req,snap,clock_timestamp(),0,0,'[]');
 if c->>'id' is distinct from req::text or c->>'amount' is distinct from '100000' then raise exception 'Reconciled claim failed'; end if;
 if public.claim_reconciled_wallet_funding(a,s,u,req,snap,clock_timestamp(),0,0,'[]') is not null then raise exception 'Duplicate claim'; end if;
 if exists(select from public.wallet_candidate_journal where user_id=u) then raise exception 'Claim created credit'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('service_role','public.claim_reviewed_wallet_funding(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.claim_reconciled_wallet_funding(uuid,uuid,uuid,uuid,jsonb,timestamptz,bigint,bigint,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.wallet_funding_submission_snapshot(uuid,uuid,uuid,uuid)','EXECUTE') then raise exception 'Public funding gate access'; end if;
end $$;
rollback;

-- Same candidate fixture, different isolation. Even exact evidence is held.
begin isolation level repeatable read;
set local role service_role;
do $$
declare u uuid:='ad100000-0000-4000-8000-000000000001';
 a uuid:='ad100000-0000-4000-8000-000000000002';
 s uuid:='ad100000-0000-4000-8000-000000000004';
 w uuid:='ad100000-0000-4000-8000-000000000006';
 req uuid:=gen_random_uuid(); r jsonb; snap jsonb;
begin
 r:=public.review_wallet_funding(a,s,u);
 if public.prepare_reviewed_wallet_funding(a,s,u,req,w,r->>'review_revision',100000)->>'state' is distinct from 'ready' then raise exception 'Preparation failed'; end if;
 snap:=public.wallet_funding_submission_snapshot(a,s,u,req);
 if snap->>'blocked' is distinct from 'false' then raise exception 'Unexpected held fixture'; end if;
 if public.claim_reconciled_wallet_funding(a,s,u,req,snap,clock_timestamp(),0,0,'[]') is not null
 then raise exception 'Repeatable-read funding claim accepted'; end if;
 if public.allocate_reconciled_wallet_savings(u,null,clock_timestamp(),0,0,'[]')->>'state' is distinct from 'held'
 then raise exception 'Repeatable-read savings accepted'; end if;
end $$;
rollback;
