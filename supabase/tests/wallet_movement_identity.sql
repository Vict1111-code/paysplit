begin;
insert into auth.users(id) values ('c1000000-0000-4000-8000-000000000001'),('c1000000-0000-4000-8000-000000000002'),('c1000000-0000-4000-8000-000000000003');
insert into public.profiles(user_id,country,phone) values
 ('c1000000-0000-4000-8000-000000000001','NG','+2348000000000'),
 ('c1000000-0000-4000-8000-000000000002','NG','+2348000000001');
insert into public.onboarding(user_id,method,state,provider_ref) values
 ('c1000000-0000-4000-8000-000000000001','bvn','verified','movement-fixture-1'),
 ('c1000000-0000-4000-8000-000000000002','bvn','verified','movement-fixture-2');
insert into public.destinations(id,user_id,kind,name,category,bank_code,bank,account_name,account_number) values
 ('c1000000-0000-4000-8000-000000000004','c1000000-0000-4000-8000-000000000001','beneficiary','Fixture','Family','035','Fixture bank','Fixture','0000000004');
set local role service_role;
do $$
declare u uuid:='c1000000-0000-4000-8000-000000000001'; u2 uuid:='c1000000-0000-4000-8000-000000000002';
 actor uuid:='c1000000-0000-4000-8000-000000000003'; dest uuid:='c1000000-0000-4000-8000-000000000004';
 w uuid:=gen_random_uuid(); w2 uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); m uuid:=gen_random_uuid();
 p2 uuid:=gen_random_uuid(); m2 uuid:=gen_random_uuid(); req uuid:=gen_random_uuid();
 op uuid:=gen_random_uuid(); tr uuid:=gen_random_uuid(); dm uuid:=gen_random_uuid();
 ref text:='salary_wallet_'||u; ref2 text:='salary_wallet_'||u2;
 cr text:='salary_credit_'||req; at_time timestamptz:='2026-12-14T10:00:00Z';
begin
 perform public.stage_salary_wallet(u,w,ref,'movement-fixture-1','[{"bank_code":"035","account_number":"0000000001","bank":"Fixture bank","account_name":"Fixture"}]');
 perform public.stage_salary_wallet(u2,w2,ref2,'movement-fixture-2','[{"bank_code":"035","account_number":"0000000002","bank":"Fixture bank","account_name":"Fixture"}]');
 insert into public.wallet_salary_funding(id,actor,customer,wallet_id,wallet_reference,review_revision,amount,state,claimed_at)
 values(req,actor,u2,w2,ref2,'fixture',5000,'submitting',now());
 perform public.recover_and_post_bank_topup(p,m,'va-global-1',u,w,ref,10000,0,'Organization',10000,at_time,at_time);
 perform public.recover_and_post_bank_topup(p,m,'va-global-1',u,w,ref,10000,0,'Organization',10000,at_time,at_time);
 begin
  perform public.recover_and_post_wallet_credit(req,p2,cr,ref2,5000,at_time,m,cr,5000,0);
  raise exception 'Cross-owner direct credit reused bank movement';
 exception when unique_violation then null; end;
 if (select state from public.wallet_salary_funding where id=req)<>'submitting'
 or exists(select from public.wallet_credit_inbox where payment_id=p2)
 then raise exception 'Conflicting direct credit partially committed'; end if;
 perform public.recover_and_post_wallet_credit(req,p2,cr,ref2,5000,at_time,m2,cr,5000,0);
 perform public.recover_and_post_wallet_credit(req,p2,cr,ref2,5000,at_time,m2,cr,5000,0);
 begin
  perform public.recover_and_post_bank_topup(gen_random_uuid(),m2,'va-global-2',u,w,ref,1000,0,'Organization',1000,at_time,at_time);
  raise exception 'Bank recovery reused direct credit movement';
 exception when unique_violation then null; end;
 perform public.reserve_wallet_payout(op,p,u,dest,3000,100,'fixture');
 perform public.claim_wallet_payout(op);
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,3000,100,'succeeded',m2,null,null)<>'hold_evidence'
 then raise exception 'Payout reused credit evidence'; end if;
 if public.recover_wallet_payout(op,tr,'wallet_payout_'||op,ref,3000,100,'succeeded',dm,null,null)<>'settled'
 then raise exception 'Valid payout failed'; end if;
 begin
  perform public.recover_and_post_bank_topup(gen_random_uuid(),dm,'va-global-3',u2,w2,ref2,1000,0,'Organization',1000,at_time,at_time);
  raise exception 'Bank recovery reused payout movement';
 exception when unique_violation then null; end;
 if (select count(*) from public.wallet_movement_identity)<>3
 or (select count(*) from public.wallet_credit_inbox)<>2
 or (select count(*) from public.wallet_posted_credits)<>2
 or (select count(*) from public.wallet_candidate_journal)<>4
 or not exists(select from public.wallet_movement_identity where movement_id=m and owner_id=u and kind='bank_topup' and evidence_id=p)
 or not exists(select from public.wallet_movement_identity where movement_id=m2 and owner_id=u2 and kind='direct_credit' and evidence_id=p2)
 or not exists(select from public.wallet_movement_identity where movement_id=dm and owner_id=u and kind='payout_debit' and evidence_id=op)
 then raise exception 'Movement identity or atomic posting mismatch'; end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('authenticated','public.wallet_movement_identity','SELECT')
 or has_table_privilege('anon','public.wallet_movement_identity','INSERT')
 or has_table_privilege('service_role','public.wallet_movement_identity','UPDATE')
 or has_table_privilege('service_role','public.wallet_movement_identity','DELETE')
 or has_function_privilege('authenticated','public.register_wallet_movement()','EXECUTE')
 then raise exception 'Movement identity privileges unsafe'; end if;
end $$;
select 'global wallet movement identity checks passed' as result;
rollback;
