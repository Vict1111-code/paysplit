create or replace view paysplit_private.customers as
 select u.id,u.email,coalesce(nullif(btrim(concat_ws(' ',u.raw_user_meta_data->>'first_name',
 u.raw_user_meta_data->>'last_name')),''),u.email) as name,u.created_at,
 coalesce(o.state,'unverified') as state,o.method,o.bank,right(o.account_number,4) as suffix,
 coalesce(o.state='active' and o.bank_code is not null and u.email_confirmed_at is not null
 and p.user_id is not null and (u.banned_until is null or u.banned_until<=now()),false) as eligible,
 p.payday,right(p.phone,4) as phone_suffix,p.expected_kobo
 from auth.users u left join public.profiles p on p.user_id=u.id
 left join public.onboarding o on o.user_id=u.id
 where u.deleted_at is null and not exists(select from paysplit_private.administrators a where a.user_id=u.id);
revoke all on paysplit_private.customers from public,anon,authenticated;
