-- F&B Hub · Phase 1 · Append-only audit log
--
-- Written only by the SECURITY DEFINER trigger below (and, later, trusted
-- server code). Clients can read it with audit.view and can never change it.
-- organisation_id has no foreign key on purpose: history survives deletions.

create table public.audit_logs (
  id bigint generated always as identity primary key,
  organisation_id uuid,
  actor_id uuid,
  action text not null check (action in ('insert', 'update', 'delete', 'event')),
  entity_type text not null,
  entity_id uuid,
  changes jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

comment on table public.audit_logs is 'Append-only audit trail. No UPDATE or DELETE privileges are granted to any client role.';

create index audit_logs_org_occurred_idx on public.audit_logs (organisation_id, occurred_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;

create policy "Audit viewers can read their organisation's audit log"
  on public.audit_logs for select to authenticated
  using (organisation_id is not null and (select private.has_permission(organisation_id, 'audit.view')));

-- Generic row audit trigger. TG_ARGV[0] = column holding the organisation id.
-- Updates store only changed columns as {column: {old, new}}; updated_at is ignored.
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  org_column text := tg_argv[0];
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  row_data jsonb := coalesce(new_row, old_row);
  diff jsonb := '{}'::jsonb;
  k text;
begin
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

create trigger organisations_audit after insert or update or delete on public.organisations
  for each row execute function private.audit_row_change('id');
create trigger locations_audit after insert or update or delete on public.locations
  for each row execute function private.audit_row_change('organisation_id');
create trigger departments_audit after insert or update or delete on public.departments
  for each row execute function private.audit_row_change('organisation_id');
create trigger outlets_audit after insert or update or delete on public.outlets
  for each row execute function private.audit_row_change('organisation_id');
create trigger roles_audit after insert or update or delete on public.roles
  for each row execute function private.audit_row_change('organisation_id');
create trigger role_permissions_audit after insert or update or delete on public.role_permissions
  for each row execute function private.audit_row_change('organisation_id');
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function private.audit_row_change('organisation_id');
create trigger employee_assignments_audit after insert or update or delete on public.employee_assignments
  for each row execute function private.audit_row_change('organisation_id');
create trigger organisation_modules_audit after insert or update or delete on public.organisation_modules
  for each row execute function private.audit_row_change('organisation_id');
create trigger subscription_entitlements_audit after insert or update or delete on public.subscription_entitlements
  for each row execute function private.audit_row_change('organisation_id');
