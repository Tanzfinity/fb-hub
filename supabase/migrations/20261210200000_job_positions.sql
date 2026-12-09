-- Taventra Hub · Workspace foundation W1 · Job positions (10/12/2026)
--
-- A job position (Head Chef, Receptionist, ...) is what someone does at a property. It is separate
-- from their role, which decides what they may do (one role per membership, unchanged). Each
-- business keeps its own list; an assignment (employee_assignments row: person × property ×
-- department) can point at one position. employee_assignments.job_title (free text) stays for
-- backward compatibility.
--
-- Positions are managed by holders of people.manage (the same permission that edits a person's
-- assignments). Writes go through the functions below only; members of the business can read the
-- list. A small UK hospitality default list is added for every business, as leave types are
-- (private.seed_leave_types); a business renames or archives what it does not use.

create table public.job_positions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80 and name = btrim(name)),
  -- The kind of department the position usually sits in (departments.kind values); optional.
  department_kind text check (department_kind is null or department_kind in
    ('kitchen', 'foh', 'bar', 'housekeeping', 'events', 'maintenance', 'management', 'reception', 'other')),
  -- Key of a default workspace layout (code-defined); optional.
  workspace_template_key text check (workspace_template_key is null or workspace_template_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);
comment on table public.job_positions is
  'Job positions per business (what someone does), separate from roles (what they may do). Written only by job_position_* functions.';
create unique index job_positions_org_name_key on public.job_positions (organisation_id, lower(name));
create trigger job_positions_set_updated_at before update on public.job_positions
  for each row execute function private.set_updated_at();
create trigger job_positions_audit after insert or update or delete on public.job_positions
  for each row execute function private.audit_row_change('organisation_id');

alter table public.job_positions enable row level security;
revoke all on public.job_positions from public, anon, authenticated;
grant select on public.job_positions to authenticated;
create policy "Members read their business's job positions"
  on public.job_positions for select to authenticated
  using (organisation_id in (select private.rls_member_orgs()));

-- Assignments point at a position of the same business.
alter table public.employee_assignments add column job_position_id uuid;
alter table public.employee_assignments
  add constraint employee_assignments_job_position_fk foreign key (job_position_id, organisation_id)
  references public.job_positions (id, organisation_id);
create index employee_assignments_job_position_idx on public.employee_assignments (job_position_id, organisation_id);
comment on column public.employee_assignments.job_position_id is
  'The job position for this assignment (set only by assignment_set_job_position). job_title stays as free text.';
-- authenticated keeps its existing column grants on employee_assignments; job_position_id is not
-- among the insert/update columns, so it changes only through the function below.

-- Functions -----------------------------------------------------------------------------------
create or replace function public.job_position_create(
  p_org uuid, p_name text, p_department_kind text default null, p_template_key text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if (select auth.uid()) is null or not private.has_permission(p_org, 'people.manage') then
    raise exception 'You do not have permission to manage job positions.' using errcode = '42501';
  end if;
  insert into public.job_positions (organisation_id, name, department_kind, workspace_template_key)
  values (p_org, btrim(p_name), nullif(btrim(p_department_kind), ''), nullif(btrim(p_template_key), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.job_position_update(
  p_id uuid, p_name text, p_department_kind text default null, p_template_key text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid;
begin
  select organisation_id into v_org from public.job_positions where id = p_id;
  if v_org is null or (select auth.uid()) is null or not private.has_permission(v_org, 'people.manage') then
    raise exception 'You do not have permission to manage job positions.' using errcode = '42501';
  end if;
  update public.job_positions
  set name = btrim(p_name),
      department_kind = nullif(btrim(p_department_kind), ''),
      workspace_template_key = nullif(btrim(p_template_key), '')
  where id = p_id;
end;
$$;

-- Archived positions stay on the assignments that already have them; they cannot be given out again.
create or replace function public.job_position_set_archived(p_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid;
begin
  select organisation_id into v_org from public.job_positions where id = p_id;
  if v_org is null or (select auth.uid()) is null or not private.has_permission(v_org, 'people.manage') then
    raise exception 'You do not have permission to manage job positions.' using errcode = '42501';
  end if;
  update public.job_positions
  set archived_at = case when p_archived then coalesce(archived_at, now()) end
  where id = p_id;
end;
$$;

-- Set (or clear, with null) the position on one assignment. The caller needs people.manage over
-- that person (same rule as the rest of their record: private.can_manage_member).
create or replace function public.assignment_set_job_position(p_assignment uuid, p_position uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare a public.employee_assignments;
begin
  select * into a from public.employee_assignments where id = p_assignment;
  if a.id is null or (select auth.uid()) is null
     or not private.can_manage_member(a.membership_id, 'people.manage') then
    raise exception 'You do not have permission to change this person''s position.' using errcode = '42501';
  end if;
  if p_position is not null and p_position is distinct from a.job_position_id and not exists (
       select 1 from public.job_positions p
       where p.id = p_position and p.organisation_id = a.organisation_id and p.archived_at is null) then
    raise exception 'That job position is not available.' using errcode = 'P0001';
  end if;
  update public.employee_assignments set job_position_id = p_position where id = a.id;
end;
$$;

do $grants$
declare f text;
begin
  foreach f in array array[
    'public.job_position_create(uuid, text, text, text)', 'public.job_position_update(uuid, text, text, text)',
    'public.job_position_set_archived(uuid, boolean)', 'public.assignment_set_job_position(uuid, uuid)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $grants$;

-- UK hospitality defaults for a business --------------------------------------------------------
create or replace function private.seed_job_positions(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.job_positions (organisation_id, name, department_kind)
  values
    (p_org, 'General Manager', 'management'),
    (p_org, 'Head Chef', 'kitchen'),
    (p_org, 'Sous Chef', 'kitchen'),
    (p_org, 'Chef de Partie', 'kitchen'),
    (p_org, 'Kitchen Porter', 'kitchen'),
    (p_org, 'Restaurant Manager', 'foh'),
    (p_org, 'Waiting Staff', 'foh'),
    (p_org, 'Bar Manager', 'bar'),
    (p_org, 'Bartender', 'bar'),
    (p_org, 'Receptionist', 'reception'),
    (p_org, 'Room Attendant', 'housekeeping'),
    (p_org, 'Maintenance Technician', 'maintenance')
  on conflict (organisation_id, lower(name)) do nothing;
$$;
revoke all on function private.seed_job_positions(uuid) from public, anon, authenticated;

create or replace function private.organisation_after_insert_job_positions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.seed_job_positions(new.id);
  return new;
end;
$$;
revoke all on function private.organisation_after_insert_job_positions() from public, anon, authenticated;
create trigger organisations_seed_job_positions after insert on public.organisations
  for each row execute function private.organisation_after_insert_job_positions();

select private.seed_job_positions(o.id) from public.organisations o;
