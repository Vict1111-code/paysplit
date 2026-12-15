-- CI-only candidate; no live routes, activation or provider submission.
create table public.wallet_split_runs (
 payment_id uuid primary key,
 user_id uuid not null,
 cycle date not null,
 intent text not null check(intent in ('automatic','manual')),
 plan jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 foreign key(payment_id,user_id) references public.wallet_posted_credits(payment_id,user_id)
);
create unique index wallet_auto_cycle on public.wallet_split_runs(user_id,cycle) where intent='automatic';
alter table public.wallet_split_runs enable row level security;
revoke all on public.wallet_split_runs from public,anon,authenticated,service_role;
grant select,insert on public.wallet_split_runs to service_role;

-- fee_quotes is server-supplied evidence for a beneficiary and requested
-- amount, not an end-user input. Final route must verify policy provenance.
create function public.plan_wallet_credit(owner_id uuid,payment uuid,fee_quotes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.wallet_posted_credits; e public.wallet_credit_inbox; item record;
 remaining numeric; available_before numeric; wanted bigint; budget bigint; quote jsonb; reason text; outcome text;
 policy text; lines jsonb:='[]';
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into strict c from public.wallet_posted_credits where payment_id=payment and user_id=owner_id;
 select * into strict e from public.wallet_credit_inbox where payment_id=payment and user_id=owner_id;
 if not exists(select from public.onboarding o join public.salary_wallet_registry w on w.user_id=o.user_id
 where o.user_id=owner_id and o.state in ('verified','active') and o.provider_ref=w.kyc_reference)
 then raise exception 'Verified wallet owner required' using errcode='23514'; end if;
 if fee_quotes is null or jsonb_typeof(fee_quotes)<>'object' then raise exception 'Invalid fee quotes' using errcode='23514'; end if;
 select coalesce(sum(case when credit='salary' then amount_kobo else -amount_kobo end),0)
 into remaining from public.wallet_candidate_journal where payment_id=payment and user_id=owner_id;
 remaining:=remaining-(select coalesce(sum(amount::numeric+fee_budget),0) from public.wallet_payout_reservations
 where payment_id=payment and state in ('reserved','submitting','pending','processing'));
 -- A plan cannot follow ad hoc payouts or savings postings for this credit.
 if remaining<>c.net_kobo or exists(select from public.wallet_payout_reservations where payment_id=payment)
 or exists(select from public.wallet_candidate_journal where payment_id=payment and wallet_id is not null)
 then raise exception 'Credit already has allocations' using errcode='23514'; end if;
 for item in select r.*,d.kind as destination_kind,d.name as destination_name,
 d.bank_code,d.account_number,d.account_name
 from public.split_rules r join public.destinations d on d.id=r.destination_id and d.user_id=r.user_id
 where r.user_id=owner_id and r.status='active'
 order by r.priority,r.created_at,r.destination_id
 loop
   available_before:=remaining;
   wanted:=case when item.kind='fixed' then item.amount else floor(e.gross_kobo::numeric*item.amount/10000)::bigint end;
   budget:=0; policy:=null; reason:=null; outcome:='skipped';
   if wanted=0 then reason:='zero';
   elsif item.destination_kind='beneficiary' and wanted not between 100 and 10000000000 then reason:='provider_limit';
   elsif wanted>remaining then reason:='insufficient';
   else
     if item.destination_kind='beneficiary' then
       quote:=fee_quotes->item.destination_id::text;
       if jsonb_typeof(quote) is distinct from 'object' or jsonb_typeof(quote->'amount') is distinct from 'number'
       or quote->>'amount' is distinct from wanted::text or jsonb_typeof(quote->'fee') is distinct from 'number'
       or coalesce(quote->>'fee','') !~ '^[0-9]{1,12}$'
       or jsonb_typeof(quote->'policy') is distinct from 'string'
       or length(btrim(coalesce(quote->>'policy',''))) not between 1 and 200
       then raise exception 'Verified amount-bound fee required' using errcode='23514'; end if;
       budget:=(quote->>'fee')::bigint; policy:=quote->>'policy';
     end if;
     if wanted::numeric+budget>remaining then reason:='insufficient'; budget:=0; policy:=null;
     else
       outcome:=case when item.destination_kind='wallet' then 'wallet' else 'payout' end;
       remaining:=remaining-wanted-budget;
     end if;
   end if;
   lines:=lines||jsonb_build_object('destination',item.destination_id,'label',item.destination_name,
    'kind',item.destination_kind,'method',item.kind,'value',item.amount,'priority',item.priority,
    'requested',wanted,'available',available_before,'feeReserved',budget,'policy',policy,'state',outcome,'reason',reason,
    'bank_code',item.bank_code,'account_number',item.account_number,'account_name',item.account_name);
 end loop;
 return jsonb_build_object('payment',payment,'gross',e.gross_kobo,'net',c.net_kobo,'remaining',remaining,'lines',lines);
end $$;

create function public.execute_wallet_split(owner_id uuid,payment uuid,intent text,fee_quotes jsonb,reviewed jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.wallet_posted_credits; e public.wallet_credit_inbox; prior public.wallet_split_runs;
 period date; plan jsonb; line jsonb; operation uuid;
begin
 if intent is null or intent not in ('automatic','manual') then raise exception 'Invalid intent' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into strict c from public.wallet_posted_credits where payment_id=payment and user_id=owner_id;
 select * into strict e from public.wallet_credit_inbox where payment_id=payment and user_id=owner_id;
 period:=date_trunc('month',e.paid_at at time zone 'Africa/Lagos')::date;
 select * into prior from public.wallet_split_runs where payment_id=payment;
 if found then
   if prior.intent<>intent or (intent='manual' and prior.plan is distinct from reviewed)
   then raise exception 'Conflicting execution replay' using errcode='23514'; end if;
   return jsonb_build_object('state','already_executed','plan',prior.plan);
 end if;
 if intent='automatic' then
   if exists(select from public.wallet_split_runs where user_id=owner_id and cycle=period)
   then return jsonb_build_object('state','additional'); end if;
   if exists(select from public.wallet_credit_inbox x where x.user_id=owner_id
    and date_trunc('month',x.paid_at at time zone 'Africa/Lagos')::date=period
    and (x.paid_at,x.payment_id)<(e.paid_at,e.payment_id))
   then return jsonb_build_object('state','earlier_credit_exists'); end if;
 end if;
 plan:=public.plan_wallet_credit(owner_id,payment,fee_quotes);
 if intent='manual' and plan is distinct from reviewed then raise exception 'Review changed' using errcode='23514'; end if;
 if jsonb_array_length(plan->'lines')=0 then return jsonb_build_object('state','no_rules','plan',plan); end if;
 insert into public.wallet_split_runs(payment_id,user_id,cycle,intent,plan) values(payment,owner_id,period,intent,plan);
 for line in select value from jsonb_array_elements(plan->'lines') loop
   if line->>'state'='wallet' then
     insert into public.wallet_candidate_journal(reference,payment_id,user_id,debit,credit,wallet_id,amount_kobo)
     values('saving:'||payment||':'||(line->>'destination'),payment,owner_id,'salary','wallet',
      (line->>'destination')::uuid,(line->>'requested')::bigint);
   elsif line->>'state'='payout' then
     operation:=gen_random_uuid();
     perform public.reserve_wallet_payout(operation,payment,owner_id,(line->>'destination')::uuid,
       (line->>'requested')::bigint,(line->>'feeReserved')::bigint,line->>'policy');
     -- Fail closed if the beneficiary snapshot changed between planning and reservation.
     if not exists(select from public.wallet_payout_reservations r where r.id=operation
       and r.bank_code=line->>'bank_code' and r.account_number=line->>'account_number' and r.account_name=line->>'account_name')
     then raise exception 'Recipient changed' using errcode='23514'; end if;
   end if;
 end loop;
 return jsonb_build_object('state','executed','plan',plan);
end $$;
revoke all on function public.plan_wallet_credit(uuid,uuid,jsonb),public.execute_wallet_split(uuid,uuid,text,jsonb,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.plan_wallet_credit(uuid,uuid,jsonb),public.execute_wallet_split(uuid,uuid,text,jsonb,jsonb) to service_role;
