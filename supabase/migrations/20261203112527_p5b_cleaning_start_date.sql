-- F&B Hub · Phase 5b · Cleaning tasks start "today" in the organisation's time zone.
-- Users cannot set starts_on (no column grant), so it arrives empty and becomes
-- the organisation's today. Trusted server-side code (tests, the demo builder)
-- may give an earlier date to create history; a future date is never kept.
alter table public.fs_cleaning_tasks alter column starts_on drop default;

create or replace function private.fs_cleaning_task_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.org_today(new.organisation_id);
begin
  if tg_op = 'INSERT' then
    new.starts_on := least(coalesce(new.starts_on, v_today), v_today);
  else
    -- The schedule history depends on these; create a new task instead.
    new.starts_on := old.starts_on;
    if new.frequency is distinct from old.frequency or new.location_id is distinct from old.location_id then
      raise exception 'Create a new cleaning task to change how often it is done or where.' using errcode = 'P0001';
    end if;
  end if;
  if new.sop_document_id is not null and not exists (
      select 1 from public.sop_documents d
      where d.id = new.sop_document_id and d.organisation_id = new.organisation_id and d.archived_at is null) then
    raise exception 'That procedure could not be linked.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
