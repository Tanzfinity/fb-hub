-- Taventra Hub · Competency compliance: qualification types and required qualifications (09/12/2026).
--
-- Records of externally obtained qualifications only (Master Assessment §9): a business lists
-- the qualification types it recognises (e.g. "Food hygiene level 2", "First aid at work",
-- "Personal licence") and says which are required for a role, a department, or both. There is
-- no training content, delivery, scheduling or progress here, and there must never be.
--
--   qualification_types         the business's catalogue; archived, never deleted (certificates
--                               link to it)
--   qualification_requirements  type × (role or any) × (department or any); both empty means
--                               everyone in the business
--
-- Who may change them: people with staff.manage (as for the skills list) add types. Renaming,
-- archiving or restoring a type changes requirements across the business, so it also needs
-- all-department access (departments.access_all or locations.access_all). A requirement for the
-- whole business needs all-department access; otherwise a manager may set requirements only for
-- departments they can manage under private.can_access_department (their own department, or any
-- department at a property where they are placed without a department). Everyone in the business
-- with the Staff module can read them. Type names are unique per business ignoring case,
-- surrounding spaces and repeated inner spaces.
-- RLS uses the set-based private.rls_* helpers (SECURITY.md §1u).
-- Tests: supabase/tests/competency_compliance_test.sql.

create table public.qualification_types (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text check (description is null or char_length(description) <= 500),
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);
comment on table public.qualification_types is
  'Qualifications and certifications a business recognises (obtained externally). Archived, never deleted.';
create unique index qualification_types_org_name_key
  on public.qualification_types (organisation_id, (regexp_replace(lower(btrim(name)), '\s+', ' ', 'g')));
create index qualification_types_created_by_idx on public.qualification_types (created_by);
create trigger qualification_types_set_updated_at before update on public.qualification_types
  for each row execute function private.set_updated_at();

create table public.qualification_requirements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  qualification_type_id uuid not null,
  role_id uuid,
  department_id uuid,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (qualification_type_id, role_id, department_id),
  foreign key (qualification_type_id, organisation_id)
    references public.qualification_types (id, organisation_id) on delete cascade,
  foreign key (role_id, organisation_id) references public.roles (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete cascade
);
comment on table public.qualification_requirements is
  'Which qualification types a role and/or department requires. Empty role or department means any.';
create index qualification_requirements_org_idx on public.qualification_requirements (organisation_id);
create index qualification_requirements_type_idx
  on public.qualification_requirements (qualification_type_id, organisation_id);
create index qualification_requirements_role_idx on public.qualification_requirements (role_id, organisation_id);
create index qualification_requirements_department_idx
  on public.qualification_requirements (department_id, organisation_id);
create index qualification_requirements_created_by_idx on public.qualification_requirements (created_by);

-- Audit trail
create trigger audit_qualification_types after insert or update or delete on public.qualification_types
  for each row execute function private.audit_row_change('organisation_id');
create trigger audit_qualification_requirements after insert or update or delete on public.qualification_requirements
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS -------------------------------------------------------------------------
alter table public.qualification_types enable row level security;
alter table public.qualification_requirements enable row level security;
revoke all on public.qualification_types, public.qualification_requirements from public, anon, authenticated;

grant select on public.qualification_types to authenticated;
grant insert (organisation_id, name, description) on public.qualification_types to authenticated;
grant update (name, description, archived_at) on public.qualification_types to authenticated;

grant select on public.qualification_requirements to authenticated;
grant insert (organisation_id, qualification_type_id, role_id, department_id)
  on public.qualification_requirements to authenticated;
grant delete on public.qualification_requirements to authenticated;

create policy "Members see the qualification types"
  on public.qualification_types for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('staff')), false));
create policy "Staff managers add qualification types"
  on public.qualification_types for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('staff.manage')), false)
  );
create policy "Staff managers with every department edit qualification types"
  on public.qualification_types for update to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('staff.manage')), false)
    and coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
  )
  with check (
    coalesce(organisation_id in (select private.rls_permission_orgs('staff.manage')), false)
    and coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
  );

create policy "Members see the required qualifications"
  on public.qualification_requirements for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('staff')), false));
create policy "Staff managers add required qualifications in their departments"
  on public.qualification_requirements for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('staff.manage')), false)
    and (coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
         or (department_id is not null
             and (coalesce((organisation_id, department_id) in
                     (select a.organisation_id, a.department_id from private.rls_department_assignments() a), false)
                  -- placed at the department's whole property (no department on the assignment),
                  -- or anywhere without a department for a business-wide department, as in
                  -- private.can_access_department
                  or coalesce(department_id in
                     (select dp.id from public.departments dp
                      where (dp.organisation_id, dp.location_id) in
                              (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                               where a.department_id is null)
                         or (dp.location_id is null and dp.organisation_id in
                              (select a.organisation_id from private.rls_department_assignments() a
                               where a.department_id is null))), false))))
  );
create policy "Staff managers remove required qualifications in their departments"
  on public.qualification_requirements for delete to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('staff.manage')), false)
    and (coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
         or (department_id is not null
             and (coalesce((organisation_id, department_id) in
                     (select a.organisation_id, a.department_id from private.rls_department_assignments() a), false)
                  -- placed at the department's whole property (no department on the assignment),
                  -- or anywhere without a department for a business-wide department, as in
                  -- private.can_access_department
                  or coalesce(department_id in
                     (select dp.id from public.departments dp
                      where (dp.organisation_id, dp.location_id) in
                              (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                               where a.department_id is null)
                         or (dp.location_id is null and dp.organisation_id in
                              (select a.organisation_id from private.rls_department_assignments() a
                               where a.department_id is null))), false))))
  );
