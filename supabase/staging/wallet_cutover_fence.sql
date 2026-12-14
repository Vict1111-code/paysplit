-- CI-only mode fence. Absent row means legacy; no service-role activation.
create table public.wallet_accounting_modes (
 user_id uuid primary key references public.profiles(user_id),
 mode text not null check(mode in ('frozen','wallet')),
 changed_at timestamptz not null default clock_timestamp()
);
alter table public.wallet_accounting_modes enable row level security;
revoke all on public.wallet_accounting_modes from public,anon,authenticated,service_role;
grant select on public.wallet_accounting_modes to service_role;
create function public.wallet_accounting_mode(owner_id uuid)
returns text language sql stable security invoker set search_path='' as $$
 select coalesce((select m.mode from public.wallet_accounting_modes m where m.user_id=owner_id),'legacy')
$$;
-- Only privileged, reviewed cutover work may write the mode. No automatic
-- rollback after activation, and no migration of a nonempty legacy ledger.
create function public.validate_wallet_mode_transition()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Accounting mode cannot be removed' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
 if tg_op='INSERT' then
  if new.mode<>'frozen' then raise exception 'Freeze first' using errcode='23514'; end if;
 elsif old.user_id<>new.user_id or old.mode<>'frozen' or new.mode<>'wallet' then
  raise exception 'Invalid accounting mode transition' using errcode='23514';
 end if;
 if exists(select from public.salary_credits where user_id=new.user_id)
 or exists(select from public.journal where user_id=new.user_id)
 or exists(select from public.allocations where user_id=new.user_id)
 or exists(select from public.admin_payins where customer=new.user_id and state<>'failed')
 or exists(select from public.wallet_credit_inbox where user_id=new.user_id)
 or exists(select from public.wallet_salary_funding where customer=new.user_id)
 or exists(select from public.wallet_posted_credits where user_id=new.user_id)
 or exists(select from public.wallet_candidate_journal where user_id=new.user_id)
 or exists(select from public.wallet_payout_reservations where user_id=new.user_id)
 then raise exception 'Nonempty financial history requires separate migration' using errcode='23514'; end if;
 if new.mode='wallet' and not exists(
  select from public.onboarding o join public.salary_wallet_registry w on w.user_id=o.user_id
  where o.user_id=new.user_id and o.state='verified' and o.account_id is null and o.provider_ref=w.kyc_reference)
 then raise exception 'Fresh verified wallet required; legacy retirement not supported' using errcode='23514'; end if;
 new.changed_at:=clock_timestamp();
 return new;
end $$;
create trigger validate_wallet_mode before insert or update or delete on public.wallet_accounting_modes
 for each row execute function public.validate_wallet_mode_transition();

-- Fence financial writes at the table boundary, even if older RPCs or workers
-- are invoked. Same per-owner lock as the staged and legacy financial RPCs.
create function public.guard_accounting_write()
returns trigger language plpgsql security invoker set search_path='' as $$
declare owner uuid; prior_owner uuid; required_mode text:=tg_argv[0]; owner_column text:=tg_argv[1];
begin
 if tg_op='DELETE' then owner:=(to_jsonb(old)->>owner_column)::uuid;
 else owner:=(to_jsonb(new)->>owner_column)::uuid; end if;
 if tg_op='UPDATE' then
  prior_owner:=(to_jsonb(old)->>owner_column)::uuid;
  if prior_owner is distinct from owner then raise exception 'Financial owner immutable' using errcode='23514'; end if;
 end if;
 if owner is null then raise exception 'Financial owner missing' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended(owner::text,0));
 if public.wallet_accounting_mode(owner)<>required_mode then
  raise exception 'Accounting mode blocks financial write' using errcode='23514';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger fence_legacy_salary before insert or update or delete on public.salary_credits
 for each row execute function public.guard_accounting_write('legacy','user_id');
create trigger fence_legacy_journal before insert or update or delete on public.journal
 for each row execute function public.guard_accounting_write('legacy','user_id');
create trigger fence_legacy_allocations before insert or update or delete on public.allocations
 for each row execute function public.guard_accounting_write('legacy','user_id');
create trigger fence_legacy_admin before insert or update or delete on public.admin_payins
 for each row execute function public.guard_accounting_write('legacy','customer');
create trigger fence_wallet_funding before insert or update or delete on public.wallet_salary_funding
 for each row execute function public.guard_accounting_write('wallet','customer');
create trigger fence_wallet_inbox before insert or update or delete on public.wallet_credit_inbox
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_credits before insert or update or delete on public.wallet_posted_credits
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_journal before insert or update or delete on public.wallet_candidate_journal
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_reservations before insert or update or delete on public.wallet_payout_reservations
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_split before insert or update or delete on public.wallet_split_runs
 for each row execute function public.guard_accounting_write('wallet','user_id');
create trigger fence_wallet_movement before insert or update or delete on public.wallet_movement_identity
 for each row execute function public.guard_accounting_write('wallet','owner_id');

-- Prevent stale legacy provisioning from attaching a legacy account locally.
-- This does not undo a provider request already sent outside the database.
create function public.guard_legacy_account_attachment()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,0));
 if public.wallet_accounting_mode(new.user_id)<>'legacy' and (new.account_id is not null or new.state='active')
 then raise exception 'Legacy account attachment blocked' using errcode='23514'; end if;
 return new;
end $$;
create trigger fence_legacy_account before insert or update on public.onboarding
 for each row execute function public.guard_legacy_account_attachment();

-- A single mode-selected server read, not a sum of competing ledgers.
-- Frozen customers are unavailable for financial actions/read projections.
create function public.accounting_balance_summary(owner_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare selected_mode text; salary numeric; savings numeric; reserved numeric;
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 selected_mode:=public.wallet_accounting_mode(owner_id);
 if selected_mode='frozen' then return jsonb_build_object('mode','frozen','state','unavailable'); end if;
 if selected_mode='legacy' then
  select coalesce(sum(case when credit='salary' then amount_kobo else -amount_kobo end),0),
   coalesce(sum(case when credit='wallet' then amount_kobo when debit='wallet' then -amount_kobo else 0 end),0)
  into salary,savings from public.journal where user_id=owner_id;
  select coalesce(sum(requested),0) into reserved from public.allocations where user_id=owner_id and state in ('queued','pending');
 else
  select coalesce(sum(case when credit='salary' then amount_kobo else -amount_kobo end),0),
   coalesce(sum(case when credit='wallet' then amount_kobo when debit='wallet' then -amount_kobo else 0 end),0)
  into salary,savings from public.wallet_candidate_journal where user_id=owner_id;
  select coalesce(sum(amount::numeric+fee_budget),0) into reserved from public.wallet_payout_reservations
   where user_id=owner_id and state in ('reserved','submitting','pending','processing');
 end if;
 return jsonb_build_object('mode',selected_mode,'state','available','salary_kobo',salary::text,
 'savings_kobo',savings::text,'reserved_kobo',reserved::text,'spendable_kobo',(salary-reserved)::text);
end $$;
revoke all on function public.wallet_accounting_mode(uuid),public.validate_wallet_mode_transition(),
 public.guard_accounting_write(),public.guard_legacy_account_attachment(),public.accounting_balance_summary(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.wallet_accounting_mode(uuid),public.guard_accounting_write(),
 public.guard_legacy_account_attachment(),public.accounting_balance_summary(uuid) to service_role;
