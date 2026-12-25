-- An SOP draft's category must belong to the same business (security check 25/12/2026). The link was a
-- single column, so a direct update could name another business's category; its name could not be read.
-- A trigger, not a composite key: it checks new writes only, so an older row that is already wrong
-- cannot stop this migration.
-- The third single-column link, checklist_verifications.run_id, needs nothing: its insert trigger
-- already looks the run up in the same business, and nobody can update the row (audit_fixes_test AF10).
create or replace function private.sop_version_category_own()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.draft_category_id is not null and not exists (
    select 1 from public.sop_categories c
    where c.id = new.draft_category_id and c.organisation_id = new.organisation_id) then
    raise exception 'Choose one of your categories.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.sop_version_category_own() from public, anon, authenticated;
create trigger sop_versions_category_own
  before insert or update of draft_category_id on public.sop_versions
  for each row execute function private.sop_version_category_own();
