-- Somebody put on a plan for a change gets "Something new for you to read". Taken off again, or named in it
-- as affected, before they looked, that notice was still there and led to an empty page: it told them that
-- there was a plan they may not see. An unread one now goes with their place on the plan, unless they are on
-- another plan.
create function private.tg_hr_changes_handler_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.hr_changes_handlers h where h.organisation_id = new.organisation_id and h.user_id = new.user_id and h.removed_on is null) then
    delete from public.notifications n
    where n.organisation_id = new.organisation_id and n.recipient_id = new.user_id and n.kind = 'reading.new' and n.link like '%/staff/hr-plan/changes' and n.read_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.tg_hr_changes_handler_gone() from public, anon, authenticated;
create trigger hr_changes_handler_gone after update of removed_on on private.hr_changes_handlers
for each row when (old.removed_on is null and new.removed_on is not null) execute function private.tg_hr_changes_handler_gone();
