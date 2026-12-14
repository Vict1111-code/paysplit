-- CI only: statement-backed settlement of already claimed operations.
alter table public.wallet_payout_reservations add column narration text not null default 'PaySplit sandbox beneficiary payout'
 check(narration='PaySplit sandbox beneficiary payout');
create table public.wallet_payout_movement_evidence (
 movement_id uuid primary key,
 operation_id uuid not null references public.wallet_payout_reservations(id),
 kind text not null check(kind in ('debit','return','reversal')),
 unique(operation_id,kind),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table public.wallet_payout_movement_evidence enable row level security;
revoke all on public.wallet_payout_movement_evidence from public,anon,authenticated,service_role;
grant select,insert on public.wallet_payout_movement_evidence to service_role;

-- Caller is the trusted server that verified exact recipient and statement
-- amounts with the adapter. No provider calls are made by this RPC.
create function public.recover_wallet_payout(operation uuid,provider_id uuid,provider_reference text,
 source_wallet text,principal bigint,fee bigint,outcome text,debit_movement uuid,refund_movement uuid,retained_fee bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare r public.wallet_payout_reservations; e public.wallet_payout_movement_evidence;
 result text; refund_kind text;
begin
 select * into strict r from public.wallet_payout_reservations where id=operation;
 perform pg_advisory_xact_lock(hashtextextended(r.user_id::text,0));
 select * into strict r from public.wallet_payout_reservations where id=operation for update;
 if r.state='reserved' then return 'hold_unclaimed'; end if;
 if debit_movement is null or debit_movement=refund_movement or outcome is null or
 outcome not in ('pending','processing','succeeded','failed','reversed')
 then return 'hold_evidence'; end if;
 if outcome in ('failed','reversed') then
  if refund_movement is null then return 'hold_evidence'; end if;
  refund_kind:=case when outcome='failed' then 'return' else 'reversal' end;
 elsif refund_movement is not null then return 'hold_evidence'; end if;
 if (outcome='reversed' and (retained_fee is null or retained_fee is distinct from fee))
 or (outcome<>'reversed' and retained_fee is not null) then return 'hold_evidence'; end if;
 -- Check existing movement identity before settlement. A conflicting insert
 -- rolls the whole transaction back, including the underlying journal.
 if exists(select from public.wallet_direct_credit_evidence d where d.movement_id in (debit_movement,refund_movement))
 or exists(select from public.wallet_bank_recovery_evidence b where b.movement_id in (debit_movement,refund_movement))
 then return 'hold_evidence'; end if;
 if exists(select from public.wallet_payout_movement_evidence m where
 (m.movement_id=debit_movement and (m.operation_id<>operation or m.kind<>'debit'))
 or (m.operation_id=operation and m.kind='debit' and m.movement_id<>debit_movement)
 or (m.movement_id=refund_movement and (m.operation_id<>operation or m.kind<>refund_kind))
 or (m.operation_id=operation and m.kind in ('return','reversal') and
 (m.movement_id is distinct from refund_movement or m.kind is distinct from refund_kind)))
 then return 'hold_evidence'; end if;
 result:=public.settle_wallet_payout(operation,provider_id,provider_reference,source_wallet,principal,fee,outcome,retained_fee);
 if result<>'settled' then return result; end if;
 insert into public.wallet_payout_movement_evidence(movement_id,operation_id,kind)
 values(debit_movement,operation,'debit') on conflict(movement_id) do nothing;
 select * into strict e from public.wallet_payout_movement_evidence where movement_id=debit_movement;
 if e.operation_id<>operation or e.kind<>'debit' then raise exception 'Conflicting debit' using errcode='23514'; end if;
 if refund_movement is not null then
  insert into public.wallet_payout_movement_evidence(movement_id,operation_id,kind)
  values(refund_movement,operation,refund_kind) on conflict(movement_id) do nothing;
  select * into strict e from public.wallet_payout_movement_evidence where movement_id=refund_movement;
  if e.operation_id<>operation or e.kind<>refund_kind then raise exception 'Conflicting refund' using errcode='23514'; end if;
 end if;
 return 'settled';
end $$;
revoke all on function public.recover_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,uuid,uuid,bigint)
 from public,anon,authenticated,service_role;
grant execute on function public.recover_wallet_payout(uuid,uuid,text,text,bigint,bigint,text,uuid,uuid,bigint) to service_role;
