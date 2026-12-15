-- Additive admin-only projection; no mutation of simulation or provider records.
create function public.simulation_admin_overview(actor_id uuid,session_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; owners integer; frozen integer;
begin
 if not paysplit_private.simulation_session(actor_id,session_key,true) then return '{"state":"denied"}'; end if;
 perform 1 from paysplit_private.administrators where user_id=actor_id for share;
 if not found or not paysplit_private.simulation_session(actor_id,session_key,true) then return '{"state":"denied"}'; end if;
 select count(*) filter(where mode='wallet'),count(*) filter(where mode='frozen') into owners,frozen from public.wallet_accounting_modes;
 with credits as (select count(*)::integer n,coalesce(sum(amount_kobo),0) received from public.simulation_credits),
 allocations as (select coalesce(sum(amount_kobo) filter(where destination_kind='wallet'),0) saved,coalesce(sum(amount_kobo) filter(where destination_kind='beneficiary'),0) sent from public.simulation_allocations),
 recent as (select coalesce(jsonb_agg(jsonb_build_object('id',id,'customer',user_id,'amount',amount_kobo::text,'state','confirmed','funding_cycle',cycle||'-01','created_at',credited_at,'posted',true) order by credited_at desc,id),'[]'::jsonb) items from (select * from public.simulation_credits order by credited_at desc,id limit 50) c)
 select jsonb_build_object('state','available','simulation',true,'owners',owners,'frozen',frozen,'net_received',credits.received::text,'receipts',credits.n,
 'salary',(credits.received-allocations.saved-allocations.sent)::text,'savings',allocations.saved::text,'reserved','0','spendable',(credits.received-allocations.saved-allocations.sent)::text,
 'unresolved_payouts',0,'unposted_credits',0,'funding',jsonb_build_object('total',credits.n,'ready',0,'submitting',0,'unposted',0,'cancelled',0,'posted',credits.n),
 'recent_funding',recent.items,'recovery',jsonb_build_object('owners',owners,'unqueued',0,'due',0,'leased',0,'expired',0,'last_held',0,'last_error',0,'oldest_due_seconds',0))
 into result from credits,allocations,recent;
 return result;
end $$;
revoke all on function public.simulation_admin_overview(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.simulation_admin_overview(uuid,uuid) to service_role;
