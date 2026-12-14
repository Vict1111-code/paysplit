-- CI-only candidate: durable provider evidence, NOT customer ledger postings.
create table public.wallet_credit_inbox (
 payment_id uuid primary key,
 user_id uuid not null references public.salary_wallet_registry(user_id),
 wallet_id uuid not null,
 wallet_reference text not null,
 source text not null check(source in ('admin','bank')),
 funding_request uuid unique references public.wallet_salary_funding(id),
 gross_kobo bigint not null check(gross_kobo between 1 and 999999999999),
 fee_kobo bigint,
 fee_payer text,
 net_kobo bigint,
 paid_at timestamptz not null,
 received_at timestamptz not null default clock_timestamp(),
 check(wallet_reference='salary_wallet_'||user_id::text),
 check((source='admin' and funding_request is not null and fee_kobo is null and fee_payer is null and net_kobo is null)
 or (source='bank' and funding_request is null and fee_kobo is not null and fee_kobo between 0 and gross_kobo
 and fee_payer is not null and fee_payer in ('Recipient','Organization') and net_kobo is not null
 and net_kobo=case when fee_payer='Recipient' then gross_kobo-fee_kobo else gross_kobo end))
);
create table public.wallet_credit_event_ids (
 event_id uuid primary key,
 payment_id uuid not null references public.wallet_credit_inbox(payment_id)
);
alter table public.wallet_credit_inbox enable row level security;
alter table public.wallet_credit_event_ids enable row level security;
revoke all on public.wallet_credit_inbox,public.wallet_credit_event_ids from public,anon,authenticated,service_role;
grant select,insert on public.wallet_credit_inbox,public.wallet_credit_event_ids to service_role;

create function public.capture_admin_wallet_credit(request_id uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare f public.wallet_salary_funding; w public.salary_wallet_registry; p public.wallet_credit_inbox;
begin
 select * into strict f from public.wallet_salary_funding where id=request_id;
 perform pg_advisory_xact_lock(hashtextextended(f.customer::text,0));
 select * into strict f from public.wallet_salary_funding where id=request_id;
 select * into strict w from public.salary_wallet_registry where user_id=f.customer;
 if f.state<>'confirmed' or f.provider_payment is null or f.provider_paid_at is null
 or f.wallet_id is distinct from w.wallet_id or f.wallet_reference is distinct from w.wallet_reference
 then raise exception 'Confirmed matching wallet funding required' using errcode='23514'; end if;
 insert into public.wallet_credit_inbox(payment_id,user_id,wallet_id,wallet_reference,source,funding_request,gross_kobo,paid_at)
 values(f.provider_payment,f.customer,w.wallet_id,w.wallet_reference,'admin',f.id,f.amount,f.provider_paid_at)
 on conflict(payment_id) do nothing;
 select * into strict p from public.wallet_credit_inbox where payment_id=f.provider_payment;
 if p.source<>'admin' or p.funding_request is distinct from f.id or p.user_id<>f.customer
 or p.wallet_id<>w.wallet_id or p.wallet_reference<>w.wallet_reference or p.gross_kobo<>f.amount or p.paid_at<>f.provider_paid_at
 then raise exception 'Conflicting provider credit' using errcode='23514'; end if;
 return p.payment_id;
end $$;

-- Server only: call with an authenticated and strictly parsed provider event.
create function public.capture_bank_wallet_payment(payment uuid,owner_id uuid,
 provider_wallet uuid,reference text,gross bigint,fee bigint,payer text,paid timestamptz)
returns uuid language plpgsql security invoker set search_path='' as $$
declare w public.salary_wallet_registry; p public.wallet_credit_inbox; net bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into strict w from public.salary_wallet_registry where user_id=owner_id;
 if w.wallet_id is distinct from provider_wallet or w.wallet_reference is distinct from reference
 or payment is null or paid is null or gross is null or gross not between 1 and 999999999999
 or fee is null or fee not between 0 and gross or payer is null or payer not in ('Recipient','Organization')
 then raise exception 'Invalid provider credit' using errcode='23514'; end if;
 net:=case when payer='Recipient' then gross-fee else gross end;
 insert into public.wallet_credit_inbox(payment_id,user_id,wallet_id,wallet_reference,source,gross_kobo,fee_kobo,fee_payer,net_kobo,paid_at)
 values(payment,owner_id,provider_wallet,reference,'bank',gross,fee,payer,net,paid)
 on conflict(payment_id) do nothing;
 select * into strict p from public.wallet_credit_inbox where payment_id=payment;
 if p.source<>'bank' or p.user_id<>owner_id or p.wallet_id<>provider_wallet or p.wallet_reference<>reference
 or p.gross_kobo<>gross or p.fee_kobo is distinct from fee or p.fee_payer is distinct from payer
 or p.net_kobo is distinct from net or p.paid_at<>paid
 then raise exception 'Conflicting provider credit' using errcode='23514'; end if;
 return payment;
end $$;

-- Webhook wrapper requires an actual provider event UUID.
create function public.capture_bank_wallet_credit(event uuid,payment uuid,owner_id uuid,
 provider_wallet uuid,reference text,gross bigint,fee bigint,payer text,paid timestamptz)
returns uuid language plpgsql security invoker set search_path='' as $$
declare mapped uuid;
begin
 if event is null then raise exception 'Provider event required' using errcode='23514'; end if;
 perform public.capture_bank_wallet_payment(payment,owner_id,provider_wallet,reference,gross,fee,payer,paid);
 insert into public.wallet_credit_event_ids(event_id,payment_id) values(event,payment) on conflict(event_id) do nothing;
 select payment_id into strict mapped from public.wallet_credit_event_ids where event_id=event;
 if mapped<>payment then raise exception 'Conflicting event ID' using errcode='23514'; end if;
 return payment;
end $$;
revoke all on function public.capture_bank_wallet_payment(uuid,uuid,uuid,text,bigint,bigint,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.capture_bank_wallet_payment(uuid,uuid,uuid,text,bigint,bigint,text,timestamptz) to service_role;
revoke all on function public.capture_admin_wallet_credit(uuid),
 public.capture_bank_wallet_credit(uuid,uuid,uuid,uuid,text,bigint,bigint,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.capture_admin_wallet_credit(uuid),
 public.capture_bank_wallet_credit(uuid,uuid,uuid,uuid,text,bigint,bigint,text,timestamptz) to service_role;
