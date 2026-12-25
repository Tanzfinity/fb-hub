-- One department of each name at a property (functional test, 25/12/2026): two "Bar"s could not be told apart in lists.
-- Refuses a new duplicate, a rename or move onto one, and restoring one. Duplicates that exist already stay and can
-- still be edited. Case and spaces at the ends do not count; archived departments do not count.

create function private.department_name_once()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null
     or (tg_op = 'UPDATE' and old.archived_at is null and lower(btrim(new.name)) = lower(btrim(old.name))
         and new.location_id is not distinct from old.location_id) then
    return new;
  end if;
  -- Two people adding the same name at once: the second waits, then sees the first.
  perform pg_advisory_xact_lock(hashtextextended(
    'department:' || new.organisation_id || ':' || coalesce(new.location_id::text, '') || ':' || lower(btrim(new.name)), 0));
  if exists (
    select 1 from public.departments d
    where d.organisation_id = new.organisation_id and d.location_id is not distinct from new.location_id
      and d.id <> new.id and d.archived_at is null and lower(btrim(d.name)) = lower(btrim(new.name))
  ) then
    raise exception 'There is already a department called "%" at this property. Choose another name.', btrim(new.name)
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.department_name_once() from public, anon, authenticated;

create trigger departments_name_once
  before insert or update of name, location_id, archived_at on public.departments
  for each row execute function private.department_name_once();
