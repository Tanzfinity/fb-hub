-- Taventra Hub · Workspace foundation W3 · Organisation workspace templates (10/12/2026)
--
-- A business's default layout for a surface (dashboard, phone tabs, ...), set for the whole
-- business, a role, a kind of department or a job position. The app starts from the most
-- specific template that applies to the person (organisation → role → department kind → job
-- position) and then applies their own preference. mandatory_keys are items a person cannot hide
-- (the union across every template that applies). Like preferences, templates only order and
-- hide items the person is already allowed; they never grant access.
--
-- Managed by holders of org.manage (the permission behind Settings → Dashboard); readable by every
-- member of the business.

create table public.workspace_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  scope text not null check (scope in ('organisation', 'role', 'department_kind', 'job_position')),
  -- '' for the whole business; a role id, a departments.kind value or a job position id otherwise.
  scope_key text not null default '',
  surface text not null
    check (surface ~ '^(dashboard|phone_tabs|shortcuts|landing|page:[a-z0-9][a-z0-9_/-]{0,119})$'),
  doc jsonb not null default '{}'::jsonb
    check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 16384),
  mandatory_keys text[] not null default '{}' check (cardinality(mandatory_keys) <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, scope, scope_key, surface),
  check ((scope = 'organisation') = (scope_key = '')),
  check (scope <> 'department_kind' or scope_key in
    ('kitchen', 'foh', 'bar', 'housekeeping', 'events', 'maintenance', 'management', 'reception', 'other'))
);
comment on table public.workspace_templates is
  'Default workspace layouts per business, role, department kind or job position. Presentation only: never read for access.';
create trigger workspace_templates_set_updated_at before update on public.workspace_templates
  for each row execute function private.set_updated_at();
create trigger workspace_templates_audit after insert or update or delete on public.workspace_templates
  for each row execute function private.audit_row_change('organisation_id');

-- Role and job position keys must belong to the same business; keys are short identifiers.
create or replace function private.workspace_templates_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare k text;
begin
  if new.scope in ('role', 'job_position') then
    if new.scope_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or (new.scope = 'role' and not exists (
             select 1 from public.roles r where r.id = new.scope_key::uuid and r.organisation_id = new.organisation_id))
       or (new.scope = 'job_position' and not exists (
             select 1 from public.job_positions p where p.id = new.scope_key::uuid and p.organisation_id = new.organisation_id)) then
      raise exception 'That role or job position is not in this business.' using errcode = '23514';
    end if;
  end if;
  foreach k in array new.mandatory_keys loop
    if k is null or k !~ '^[a-z][a-z0-9_:./-]{0,79}$' then
      raise exception 'Invalid card key.' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.workspace_templates_check() from public, anon, authenticated;
create trigger workspace_templates_check before insert or update on public.workspace_templates
  for each row execute function private.workspace_templates_check();

alter table public.workspace_templates enable row level security;
revoke all on public.workspace_templates from public, anon, authenticated;
grant select, delete on public.workspace_templates to authenticated;
grant insert (organisation_id, scope, scope_key, surface, doc, mandatory_keys) on public.workspace_templates to authenticated;
grant update (doc, mandatory_keys) on public.workspace_templates to authenticated;

create policy "Members read their business's workspace templates"
  on public.workspace_templates for select to authenticated
  using (organisation_id in (select private.rls_member_orgs()));
create policy "Business managers add workspace templates"
  on public.workspace_templates for insert to authenticated
  with check (organisation_id in (select private.rls_permission_orgs('org.manage')));
create policy "Business managers change workspace templates"
  on public.workspace_templates for update to authenticated
  using (organisation_id in (select private.rls_permission_orgs('org.manage')))
  with check (organisation_id in (select private.rls_permission_orgs('org.manage')));
create policy "Business managers remove workspace templates"
  on public.workspace_templates for delete to authenticated
  using (organisation_id in (select private.rls_permission_orgs('org.manage')));
