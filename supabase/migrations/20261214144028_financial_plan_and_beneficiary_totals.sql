-- Reject active plans without an estimate, including rates rounding to zero.
create or replace function public.check_salary_plan() returns trigger language plpgsql
set search_path = '' as $$
declare salary bigint; rates numeric; planned numeric; active_count bigint; below_minimum bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  select expected_kobo into salary from public.profiles where user_id=new.user_id;
  select coalesce(sum(amount) filter(where kind='percentage'),0),
    coalesce(sum(case when kind='fixed' then amount else floor(salary::numeric*amount/10000) end),0),
    count(*), count(*) filter(where kind='percentage' and floor(salary::numeric*amount/10000)=0)
    into rates,planned,active_count,below_minimum
    from public.split_rules where user_id=new.user_id and status='active';
  if (active_count>0 and salary is null) or rates>10000 or planned>salary or below_minimum>0 then
    raise exception 'Active plan requires a salary estimate and valid allocations' using errcode='23514';
  end if;
  return new;
end $$;

-- Totals are derived from existing allocations, not client-written balances.
create view public.beneficiary_totals with (security_invoker=true) as
select user_id, destination_id,
  coalesce(sum(requested) filter(where state='succeeded'),0)::text as total_sent
from public.allocations where kind='beneficiary' group by user_id,destination_id;
revoke all on public.beneficiary_totals from public,anon,authenticated;
grant select on public.beneficiary_totals to authenticated;
