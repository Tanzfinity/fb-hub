-- Holiday and unavailability requests v2 (stream L), review fix I1: a manager's internal note
-- on a leave request never reaches the audit log.
-- private.audit_row_change() copies whole rows into public.audit_logs, which every audit.view
-- holder in the organisation can read (Owner, Admin and HR & Payroll by default), including a
-- requester who holds audit.view. The function now takes extra trigger arguments naming
-- columns to leave out of the copy (the first argument is still the organisation column), and
-- the leave_requests audit trigger names internal_note. Audit rows already holding the note
-- are scrubbed. availability has no audit trigger, so its internal_note is not copied.

create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  org_column text := tg_argv[0];
  redact text[] := coalesce(tg_argv[1:tg_nargs - 1], '{}'::text[]);
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  row_data jsonb := coalesce(new_row, old_row);
  diff jsonb := '{}'::jsonb;
  k text;
begin
  old_row := old_row - redact;
  new_row := new_row - redact;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(new_row) loop
      if k <> 'updated_at' and (new_row -> k) is distinct from (old_row -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('old', old_row -> k, 'new', new_row -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then
      return new;
    end if;
  elsif tg_op = 'INSERT' then
    diff := new_row;
  else
    diff := old_row;
  end if;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (
    (row_data ->> org_column)::uuid,
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    case when row_data ? 'id' then (row_data ->> 'id')::uuid end,
    diff
  );

  return coalesce(new, old);
end;
$$;
revoke all on function private.audit_row_change() from public;

drop trigger leave_requests_audit on public.leave_requests;
create trigger leave_requests_audit after insert or update on public.leave_requests
  for each row execute function private.audit_row_change('organisation_id', 'internal_note');

-- Scrub notes already copied (top-level key on inserts, {old,new} diff on updates).
update public.audit_logs
set changes = changes - 'internal_note'
where entity_type = 'leave_requests' and changes ? 'internal_note';
