-- Read-only, bounded global assessment transaction directory.
create function public.simulation_admin_transactions(actor_id uuid,session_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not paysplit_private.simulation_session(actor_id,session_key,true) then return '{"state":"denied"}'; end if;
 perform 1 from paysplit_private.administrators where user_id=actor_id for share;
 if not found or not paysplit_private.simulation_session(actor_id,session_key,true) then return '{"state":"denied"}'; end if;
 with movements as (
  select 'sim:deposit:'||c.id as reference,c.user_id as customer,c.credited_at as posted_at,'salary'::text as kind,null::text as destination,'credit'::text as direction,c.amount_kobo
  from public.simulation_credits c
  union all
  select 'sim:'||case when a.destination_kind='wallet' then 'saving' else 'payout' end||':'||a.credit_id||':'||a.destination_id,a.user_id,s.executed_at,
   case when a.destination_kind='wallet' then 'saving' else 'payout' end,a.destination_name,'debit',a.amount_kobo
  from public.simulation_allocations a join public.simulation_runs s on s.credit_id=a.credit_id and s.user_id=a.user_id
  where a.amount_kobo>0 and a.status='planned'
 ), latest as (select * from movements order by posted_at desc,reference limit 101)
 select jsonb_build_object('state','available','simulation',true,'truncated',(select count(*)>100 from latest),
 'rows',coalesce((select jsonb_agg(jsonb_build_object('reference',reference,'customer',customer,'postedAt',posted_at,'kind',kind,'destination',destination,'direction',direction,'amountKobo',amount_kobo::text,'simulation',true) order by posted_at desc,reference)
 from (select * from latest order by posted_at desc,reference limit 100) x),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.simulation_admin_transactions(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.simulation_admin_transactions(uuid,uuid) to service_role;
