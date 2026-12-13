alter table public.profiles add column split_emails boolean not null default true;
grant insert(split_emails),update(split_emails) on public.profiles to authenticated;
alter table public.notifications drop constraint notifications_email_state_check,
 add constraint notifications_email_state_check check(email_state in ('queued','sending','sent','failed','suppressed'));

-- Service notices and security alerts remain mandatory. Optional summaries remain in the inbox.
create function public.filter_split_email() returns trigger language plpgsql set search_path='' as $$
begin
 if new.email_state in ('queued','sending') and split_part(new.id,':',1) in ('plan','done')
    and exists(select from public.profiles where user_id=new.user_id and not split_emails) then
   new.email_state:='suppressed';
 end if;
 return new;
end $$;
create trigger optional_split_notice before insert or update of email_state on public.notifications
 for each row execute function public.filter_split_email();
