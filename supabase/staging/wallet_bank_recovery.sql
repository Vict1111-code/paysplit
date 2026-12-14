-- CI only. A distinct statement movement is never a synthetic webhook event.
create table public.wallet_bank_recovery_evidence (
 payment_id uuid primary key references public.wallet_credit_inbox(payment_id),
 movement_id uuid not null unique,
 transaction_reference text not null unique check(transaction_reference ~ '^[A-Za-z0-9_.:-]{1,100}$'),
 movement_at timestamptz not null,
 verified_at timestamptz not null default clock_timestamp()
);
alter table public.wallet_bank_recovery_evidence enable row level security;
revoke all on public.wallet_bank_recovery_evidence from public,anon,authenticated,service_role;
grant select,insert on public.wallet_bank_recovery_evidence to service_role;
create function public.recover_and_post_bank_topup(payment uuid,movement uuid,transaction_reference text,
 owner_id uuid,provider_wallet uuid,wallet_reference text,gross bigint,fee bigint,payer text,verified_net bigint,
 paid timestamptz,movement_at timestamptz)
returns uuid language plpgsql security invoker set search_path='' as $$
declare e public.wallet_bank_recovery_evidence; expected_net bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if movement is null or transaction_reference is null or transaction_reference !~ '^[A-Za-z0-9_.:-]{1,100}$'
 or movement_at is null or paid is null or movement_at<paid or gross is null or fee is null
 or gross not between 1 and 999999999999 or fee not between 0 and gross
 or payer is null or payer not in ('Recipient','Organization')
 then raise exception 'Invalid bank recovery evidence' using errcode='23514'; end if;
 expected_net:=case when payer='Recipient' then gross-fee else gross end;
 if verified_net is distinct from expected_net or verified_net<=0
 then raise exception 'Unmatched net credit' using errcode='23514'; end if;
 perform public.capture_bank_wallet_payment(payment,owner_id,provider_wallet,wallet_reference,gross,fee,payer,paid);
 insert into public.wallet_bank_recovery_evidence(payment_id,movement_id,transaction_reference,movement_at)
 values(payment,movement,recover_and_post_bank_topup.transaction_reference,recover_and_post_bank_topup.movement_at)
 on conflict(payment_id) do nothing;
 select * into strict e from public.wallet_bank_recovery_evidence where payment_id=payment;
 if e.movement_id<>movement or e.transaction_reference<>recover_and_post_bank_topup.transaction_reference
 or e.movement_at<>recover_and_post_bank_topup.movement_at
 then raise exception 'Conflicting bank recovery evidence' using errcode='23514'; end if;
 return public.post_wallet_bank_credit(payment);
end $$;
revoke all on function public.recover_and_post_bank_topup(uuid,uuid,text,uuid,uuid,text,bigint,bigint,text,bigint,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.recover_and_post_bank_topup(uuid,uuid,text,uuid,uuid,text,bigint,bigint,text,bigint,timestamptz,timestamptz) to service_role;
