-- CI-only synthetic historical dates. No server clock modification.
begin;
do $$
declare u uuid:='ac000000-0000-4000-8000-000000000001';
 a uuid:='ac000000-0000-4000-8000-000000000002';
 s uuid:='ac000000-0000-4000-8000-000000000004';
 w uuid:='ac000000-0000-4000-8000-000000000006';
 stale uuid:=gen_random_uuid(); historical uuid:=gen_random_uuid(); late uuid:=gen_random_uuid();
 fresh uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); m uuid:=gen_random_uuid();
 r jsonb; cycle date:=date_trunc('month',clock_timestamp() at time zone 'Africa/Lagos')::date;
 prev date; older date; paid timestamptz;
begin
 prev:=(cycle-interval '1 month')::date; older:=(cycle-interval '2 months')::date;
 paid:=(prev::timestamp+interval '10 days') at time zone 'Africa/Lagos';
 r:=public.review_wallet_funding(a,s,u);
 if r->>'funding_cycle' is distinct from cycle::text then raise exception 'Wrong Lagos cycle'; end if;
 -- Privileged fixture inserts a never-claimed historical request. Normal
 -- service role cannot backdate or directly insert a funding row.
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount,funding_cycle,created_at)
 values(stale,a,u,w,'salary_wallet_'||u,r->>'review_revision',100000,prev,paid);
 if public.claim_reviewed_wallet_funding(a,s,stale) is not null then raise exception 'Stale cycle claim accepted'; end if;
 if public.prepare_reviewed_wallet_funding(a,s,u,fresh,w,r->>'review_revision',100000)->>'state' is distinct from 'held'
 then raise exception 'Unclaimed historical blocker missed'; end if;
 if public.cancel_reviewed_wallet_funding(a,s,u,stale,'stale_review')->>'state' is distinct from 'cancelled'
 then raise exception 'Stale request not cancellable'; end if;
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount,funding_cycle,created_at,state,claimed_at)
 values(historical,a,u,w,'salary_wallet_'||u,r->>'review_revision',100000,prev,paid,'submitting',paid);
 if public.prepare_reviewed_wallet_funding(a,s,u,fresh,w,r->>'review_revision',100000)->>'state' is distinct from 'held'
 then raise exception 'Unresolved historical submission missed'; end if;
 if public.next_wallet_funding_recovery(u) is distinct from historical then raise exception 'Unresolved recovery candidate missed'; end if;
 perform public.confirm_wallet_funding(historical,p,'salary_credit_'||historical,'salary_wallet_'||u,100000,paid);
 if public.prepare_reviewed_wallet_funding(a,s,u,fresh,w,r->>'review_revision',100000)->>'state' is distinct from 'held'
 then raise exception 'Receipt alone released cycle'; end if;
 perform public.recover_and_post_wallet_credit(historical,p,'salary_credit_'||historical,'salary_wallet_'||u,100000,paid,m,'salary_credit_'||historical,100000,0);
 if public.next_wallet_funding_recovery(u) is not null then raise exception 'Posted history still selected'; end if;
 r:=public.review_wallet_funding(a,s,u);
 if r->'funding_request' is distinct from 'null'::jsonb then raise exception 'Posted historical funding still blocks current view'; end if;
 if public.prepare_reviewed_wallet_funding(a,s,u,fresh,w,r->>'review_revision',100000)->>'state' is distinct from 'ready'
 then raise exception 'New month preparation failed'; end if;
 if public.prepare_reviewed_wallet_funding(a,s,u,gen_random_uuid(),w,r->>'review_revision',100000)->>'state' is distinct from 'held'
 then raise exception 'Duplicate same-cycle request accepted'; end if;
 if public.cancel_reviewed_wallet_funding(a,s,u,fresh,'admin_withdrawal')->>'state' is distinct from 'cancelled'
 then raise exception 'Current unclaimed cancellation failed'; end if;
 -- A provider payment prepared earlier but paid this month must still block.
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount,funding_cycle,created_at,state,claimed_at)
 values(late,a,u,w,'salary_wallet_'||u,r->>'review_revision',100000,older,paid-interval '1 month','submitting',paid-interval '1 month');
 if public.next_wallet_funding_recovery(u) is distinct from late then raise exception 'Historical posting starves new recovery'; end if;
 p:=gen_random_uuid();m:=gen_random_uuid();paid:=clock_timestamp();
 perform public.recover_and_post_wallet_credit(late,p,'salary_credit_'||late,'salary_wallet_'||u,100000,paid,m,'salary_credit_'||late,100000,0);
 r:=public.review_wallet_funding(a,s,u);
 if r->'funding_request'->>'id' is distinct from late::text or r->'funding_request'->>'posted' is distinct from 'true'
 then raise exception 'Late payment current-cycle blocker not shown'; end if;
 if public.prepare_reviewed_wallet_funding(a,s,u,gen_random_uuid(),w,r->>'review_revision',100000)->>'state' is distinct from 'held'
 then raise exception 'Late payment duplicate allowed'; end if;
 if (select count(*) from public.wallet_posted_credits where user_id=u)<>2
 or (select count(*) from public.wallet_salary_funding where customer=u)<>4 then raise exception 'Funding history lost'; end if;
end $$;
rollback;
