-- A checklist's current version must be one of its own (security check 25/12/2026). The link was a single
-- column, so a direct update could name another checklist's version, or one of another business; nothing
-- of the other business could be read through it. A trigger, not a composite key: it checks new writes
-- only, so an older row that is already wrong cannot stop this migration.
create or replace function private.checklist_template_version_own()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.current_version_id is not null and not exists (
    select 1 from public.checklist_template_versions v
    where v.id = new.current_version_id and v.template_id = new.id
      and v.organisation_id = new.organisation_id) then
    raise exception 'Choose a version of this checklist.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.checklist_template_version_own() from public, anon, authenticated;
create trigger checklist_templates_version_own
  before insert or update of current_version_id on public.checklist_templates
  for each row execute function private.checklist_template_version_own();
