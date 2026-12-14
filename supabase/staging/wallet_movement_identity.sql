-- CI-only candidate: globally unique provider statement movement identities.
-- The unique index is the arbitration point, including across different owners
-- and concurrent transactions. Evidence and its registry entry commit together.
create table public.wallet_movement_identity (
 movement_id uuid primary key,
 owner_id uuid not null references public.salary_wallet_registry(user_id),
 kind text not null check(kind in ('direct_credit','bank_topup','payout_debit','payout_return','payout_reversal')),
 evidence_id uuid not null,
 registered_at timestamptz not null default clock_timestamp(),
 unique(kind,evidence_id)
);
alter table public.wallet_movement_identity enable row level security;
revoke all on public.wallet_movement_identity from public,anon,authenticated,service_role;
grant select,insert on public.wallet_movement_identity to service_role;

-- Backfill deliberately has no conflict suppression: an existing collision
-- must abort migration rather than silently select a winner.
insert into public.wallet_movement_identity(movement_id,owner_id,kind,evidence_id)
select d.movement_id,c.user_id,'direct_credit',d.payment_id
 from public.wallet_direct_credit_evidence d join public.wallet_credit_inbox c on c.payment_id=d.payment_id
union all
select b.movement_id,c.user_id,'bank_topup',b.payment_id
 from public.wallet_bank_recovery_evidence b join public.wallet_credit_inbox c on c.payment_id=b.payment_id
union all
select m.movement_id,r.user_id,'payout_'||m.kind,m.operation_id
 from public.wallet_payout_movement_evidence m join public.wallet_payout_reservations r on r.id=m.operation_id;

create function public.register_wallet_movement()
returns trigger language plpgsql security invoker set search_path='' as $$
declare owner uuid; movement_kind text; evidence uuid;
begin
 if tg_table_schema<>'public' or tg_op<>'INSERT' then
  raise exception 'Unexpected movement source' using errcode='23514';
 end if;
 if tg_table_name='wallet_direct_credit_evidence' then
  select user_id into strict owner from public.wallet_credit_inbox where payment_id=new.payment_id and source='admin';
  movement_kind:='direct_credit'; evidence:=new.payment_id;
 elsif tg_table_name='wallet_bank_recovery_evidence' then
  select user_id into strict owner from public.wallet_credit_inbox where payment_id=new.payment_id and source='bank';
  movement_kind:='bank_topup'; evidence:=new.payment_id;
 elsif tg_table_name='wallet_payout_movement_evidence' then
  select user_id into strict owner from public.wallet_payout_reservations where id=new.operation_id;
  movement_kind:='payout_'||new.kind; evidence:=new.operation_id;
 else
  raise exception 'Unknown movement source' using errcode='23514';
 end if;
 -- AFTER INSERT fires only for a newly inserted evidence row; exact replay
 -- remains governed by the original RPC's equality checks.
 insert into public.wallet_movement_identity(movement_id,owner_id,kind,evidence_id)
 values(new.movement_id,owner,movement_kind,evidence);
 return new;
end $$;
revoke all on function public.register_wallet_movement() from public,anon,authenticated,service_role;
grant execute on function public.register_wallet_movement() to service_role;
create trigger register_direct_credit_movement after insert on public.wallet_direct_credit_evidence
 for each row execute function public.register_wallet_movement();
create trigger register_bank_topup_movement after insert on public.wallet_bank_recovery_evidence
 for each row execute function public.register_wallet_movement();
create trigger register_payout_movement after insert on public.wallet_payout_movement_evidence
 for each row execute function public.register_wallet_movement();
