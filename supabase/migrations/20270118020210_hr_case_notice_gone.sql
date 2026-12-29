-- As for plans for changes (20270117075010): somebody taken off a case before they looked keeps no unread notice of it.
create function private.tg_hr_case_handler_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.hr_case_handlers h where h.organisation_id = new.organisation_id and h.user_id = new.user_id and h.removed_on is null) then
    delete from public.notifications n
    where n.organisation_id = new.organisation_id and n.recipient_id = new.user_id and n.kind = 'reading.new' and n.link like '%/staff/cases' and n.read_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.tg_hr_case_handler_gone() from public, anon, authenticated;
create trigger hr_case_handler_gone after update of removed_on on private.hr_case_handlers
for each row when (old.removed_on is null and new.removed_on is not null) execute function private.tg_hr_case_handler_gone();
