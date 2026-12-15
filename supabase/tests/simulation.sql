-- Synthetic fixtures only; run after the candidate wallet release and simulation schema.
begin;
insert into auth.users(id,email_confirmed_at) values
 ('e5100000-0000-4000-8000-000000000001',now()),('e5100000-0000-4000-8000-000000000002',now()),('e5100000-0000-4000-8000-000000000003',now());
insert into auth.sessions(id,user_id) values
 ('e5200000-0000-4000-8000-000000000001','e5100000-0000-4000-8000-000000000001'),
 ('e5200000-0000-4000-8000-000000000002','e5100000-0000-4000-8000-000000000002'),
 ('e5200000-0000-4000-8000-000000000003','e5100000-0000-4000-8000-000000000003');
insert into paysplit_private.administrators(user_id,first_name,last_name) values('e5100000-0000-4000-8000-000000000001','Test','Admin');
insert into public.profiles(user_id,country,phone,payday,expected_kobo) values
 ('e5100000-0000-4000-8000-000000000002','NG','+2348000000962',31,25000000),
 ('e5100000-0000-4000-8000-000000000003','NG','+2348000000963',1,25000000);
do $$
declare u uuid; i integer; ref text; w uuid;
begin
 for i in 2..3 loop
  u:=('e5100000-0000-4000-8000-00000000000'||i)::uuid;
  w:=('e5300000-0000-4000-8000-00000000000'||i)::uuid;
  ref:='simulation-fixture-'||i;
  if not public.begin_wallet_onboarding(u) then raise exception 'Fixture claim failed'; end if;
  insert into public.onboarding(user_id,method,state,provider_ref) values(u,'bvn','verified',ref);
  if public.claim_wallet_onboarding(u,ref,'bvn')<>'claimed' then raise exception 'Fixture KYC claim failed'; end if;
  if not public.complete_wallet_onboarding(u,ref,'bvn',w,jsonb_build_array(jsonb_build_object('bank_code','035','account_number','000000096'||i,'bank','Fixture','account_name','Fixture'))) then raise exception 'Fixture activation failed'; end if;
 end loop;
end $$;
insert into public.destinations(id,user_id,kind,name,category) values
 ('e5400000-0000-4000-8000-000000000001','e5100000-0000-4000-8000-000000000002','wallet','Savings','Savings'),
 ('e5400000-0000-4000-8000-000000000003','e5100000-0000-4000-8000-000000000003','wallet','Savings','Savings');
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_number,account_name) values
 ('e5400000-0000-4000-8000-000000000002','e5100000-0000-4000-8000-000000000002','beneficiary','Family','Family','035','Fixture','0000000964','Fixture');
insert into public.split_rules(destination_id,user_id,name,priority,kind,amount,status) values
 ('e5400000-0000-4000-8000-000000000001','e5100000-0000-4000-8000-000000000002','Savings',1,'percentage',2000,'active'),
 ('e5400000-0000-4000-8000-000000000002','e5100000-0000-4000-8000-000000000002','Family',2,'fixed',5000000,'active'),
 ('e5400000-0000-4000-8000-000000000003','e5100000-0000-4000-8000-000000000003','Savings',1,'percentage',2000,'active');
set local role service_role;
do $$
declare a uuid:='e5100000-0000-4000-8000-000000000001'; u uuid:='e5100000-0000-4000-8000-000000000002'; v uuid:='e5100000-0000-4000-8000-000000000003';
 sa uuid:='e5200000-0000-4000-8000-000000000001'; su uuid:='e5200000-0000-4000-8000-000000000002'; sv uuid:='e5200000-0000-4000-8000-000000000003';
 c uuid:='e5500000-0000-4000-8000-000000000001'; d uuid:='e5500000-0000-4000-8000-000000000002'; p jsonb;
begin
 if public.simulation_admin(u,su,u,'credit',c,25000000)->>'state'<>'denied' then raise exception 'Unauthorized credit'; end if;
 if public.simulation_admin(a,su,u,'credit',c,25000000)->>'state'<>'denied' then raise exception 'Wrong session'; end if;
 if public.simulation_admin(a,sa,u,'credit',c,25000000)->>'replay'<>'false' then raise exception 'Credit failed'; end if;
 if public.simulation_admin(a,sa,u,'credit',c,25000000)->>'replay'<>'true' then raise exception 'Replay failed'; end if;
 if public.simulation_admin(a,sa,v,'credit',c,25000000)->>'state'<>'conflict' then raise exception 'Cross-owner replay'; end if;
 if public.simulation_customer(v,sv,'review',c)->>'state'<>'held' then raise exception 'Cross-owner read'; end if;
 p:=public.simulation_customer(u,su,'review',c);
 if p->>'state'<>'ready' or p->>'remaining_kobo'<>'15000000' then raise exception 'Bad calculation: %',p; end if;
 if public.simulation_customer(u,su,'run',c,'bad')->>'state'<>'review-changed' then raise exception 'Stale review accepted'; end if;
 if public.simulation_customer(u,su,'run',c,p->>'revision')->>'state'<>'executed' then raise exception 'Run failed'; end if;
 if public.simulation_customer(u,su,'run',c,p->>'revision')->>'state'<>'already-executed' then raise exception 'Duplicate run'; end if;
 p:=public.simulation_customer(u,su,'summary');
 if p->>'available_kobo'<>'15000000' or p->>'savings_kobo'<>'5000000' or p->>'beneficiary_kobo'<>'5000000' or jsonb_array_length(p->'credits')<>1 then raise exception 'Summary mismatch: %',p; end if;
 if public.simulation_admin(a,sa,v,'credit',d,25000000)->>'state'<>'credited' then raise exception 'Scheduled fixture credit'; end if;
 perform public.simulation_due_batch();
 if public.simulation_customer(v,sv,'summary')->>'available_kobo'<>'20000000' then raise exception 'Scheduled execution failed'; end if;
 perform public.simulation_due_batch();
 if public.simulation_customer(v,sv,'summary')->>'available_kobo'<>'20000000' then raise exception 'Scheduled replay'; end if;
 if public.simulation_admin_overview(u,su)->>'state'<>'denied' then raise exception 'Unauthorized overview'; end if;
 p:=public.simulation_admin_overview(a,sa);
 if p->>'simulation'<>'true' or p->>'net_received'<>'50000000' or p->>'spendable'<>'35000000' or p->>'savings'<>'10000000' or p->>'receipts'<>'2' then raise exception 'Overview mismatch: %',p; end if;
 if public.simulation_admin_transactions(u,su)->>'state'<>'denied' then raise exception 'Unauthorized global transactions'; end if;
 p:=public.simulation_admin_transactions(a,sa);
 if p->>'simulation'<>'true' or jsonb_array_length(p->'rows')<>5 or p->>'truncated'<>'false' or (select count(*) from jsonb_array_elements(p->'rows') x where x->>'kind'='salary')<>2 then raise exception 'Global transaction mismatch: %',p; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('authenticated','public.simulation_admin_transactions(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.simulation_admin_transactions(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.simulation_admin_overview(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.simulation_admin_overview(uuid,uuid)','EXECUTE') or has_table_privilege('authenticated','public.simulation_credits','SELECT') or has_table_privilege('service_role','public.simulation_credits','INSERT') or has_function_privilege('authenticated','public.simulation_admin(uuid,uuid,uuid,text,uuid,bigint)','EXECUTE') or has_function_privilege('anon','public.simulation_due_batch()','EXECUTE') then raise exception 'Simulation privilege bypass'; end if;
 if exists(select from public.journal where user_id in ('e5100000-0000-4000-8000-000000000002','e5100000-0000-4000-8000-000000000003')) or exists(select from public.wallet_candidate_journal where user_id in ('e5100000-0000-4000-8000-000000000002','e5100000-0000-4000-8000-000000000003')) then raise exception 'Real ledger contamination'; end if;
end $$;
rollback;
