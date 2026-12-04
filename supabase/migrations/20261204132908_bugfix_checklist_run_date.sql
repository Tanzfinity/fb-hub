-- Bug fix (data integrity): a checklist could be "completed" for any past date.
-- checklist_runs.run_date was accepted as sent, so a missed check could be
-- started and completed days later under the old date, and reports would count
-- it as done on time. Runs started by a signed-in user must now be for the
-- business's today (or yesterday, for a run started just before midnight) and
-- use the template's current version. Our own SECURITY DEFINER code (demo data)
-- is not affected.

create or replace function private.checklist_run_before_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_today date;
begin
  -- Outsiders are refused by the insert policy; only check members' runs.
  if current_user not in ('authenticated', 'anon') or not private.is_org_member(new.organisation_id) then
    return new;
  end if;
  v_today := private.org_today(new.organisation_id);
  if new.run_date is null or new.run_date > v_today or new.run_date < v_today - 1 then
    raise exception 'A checklist can only be started for today.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.checklist_templates t
                 where t.id = new.template_id and t.organisation_id = new.organisation_id
                   and t.current_version_id = new.version_id) then
    raise exception 'This checklist has changed. Open it again from today''s list.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.checklist_run_before_insert() from public, anon;
grant execute on function private.checklist_run_before_insert() to authenticated;

create trigger checklist_runs_before_insert before insert on public.checklist_runs
  for each row execute function private.checklist_run_before_insert();
