-- Taventra Hub · Spa & Wellness v0 (2/3 of Task 1): set-up tables, RLS and grants.
-- Design: docs/superpowers/specs/2026-12-15-spa-wellness-design.md §4.
--
--  * spa_settings: one row per property. department_id is the property's Spa department
--    (appointments are tagged with it for department scope). The consultation gate columns
--    (consult_enabled, retention, DPIA sign-off) are set only by spa_set_consultations
--    (Task 3); consultations stay off until the business records its own DPIA sign-off.
--  * spa_rooms, spa_treatments (external_code = the outside booking system's treatment
--    code, unique per property among treatments in use), spa_therapist_treatments.
--  * spa_consent_form_versions, spa_consult_form_versions: numbered per property, immutable
--    once published (no update grant; functions only insert). The questions are not
--    personal data; answers live only in the protected store (Task 3).
-- Signed-in users have SELECT only; every write goes through the spa_* functions.
-- Set-up rows are limited by property, not by department.
-- Tests: supabase/tests/spa_test.sql.

create table public.spa_settings (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  department_id uuid,
  consult_enabled boolean not null default false,
  consult_retention_months integer check (consult_retention_months is null or consult_retention_months between 1 and 120),
  dpia_signed_off_at timestamptz,
  dpia_signed_off_by uuid references public.profiles (id) on delete set null,
  consult_idle_minutes integer not null default 10 check (consult_idle_minutes between 1 and 60),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (not consult_enabled or (dpia_signed_off_at is not null and consult_retention_months is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id)
);
create index spa_settings_location_org_idx on public.spa_settings (location_id, organisation_id);
create index spa_settings_org_idx on public.spa_settings (organisation_id);
create index spa_settings_department_idx on public.spa_settings (department_id, organisation_id);
create index spa_settings_dpia_by_idx on public.spa_settings (dpia_signed_off_by);
create index spa_settings_updated_by_idx on public.spa_settings (updated_by);

create table public.spa_rooms (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null default 'treatment' check (kind in ('treatment', 'nail_bar', 'thermal', 'other')),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (id, location_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create unique index spa_rooms_name_key on public.spa_rooms (location_id, lower(btrim(name))) where archived_at is null;
create index spa_rooms_org_idx on public.spa_rooms (organisation_id, location_id);
create index spa_rooms_location_idx on public.spa_rooms (location_id, organisation_id);
create index spa_rooms_created_by_idx on public.spa_rooms (created_by);

create table public.spa_treatments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  minutes integer not null check (minutes between 5 and 480),
  needs_consultation boolean not null default false,
  external_code text check (external_code is null or char_length(btrim(external_code)) between 1 and 40),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (id, location_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create unique index spa_treatments_code_key on public.spa_treatments (location_id, upper(btrim(external_code)))
  where external_code is not null and archived_at is null;
create index spa_treatments_org_idx on public.spa_treatments (organisation_id, location_id);
create index spa_treatments_location_idx on public.spa_treatments (location_id, organisation_id);
create index spa_treatments_created_by_idx on public.spa_treatments (created_by);

create table public.spa_therapist_treatments (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  treatment_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (membership_id, treatment_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (treatment_id, organisation_id) references public.spa_treatments (id, organisation_id) on delete cascade
);
create index spa_therapist_treatments_member_idx on public.spa_therapist_treatments (membership_id, organisation_id);
create index spa_therapist_treatments_treatment_idx on public.spa_therapist_treatments (treatment_id, organisation_id);
create index spa_therapist_treatments_org_idx on public.spa_therapist_treatments (organisation_id);

create table public.spa_consent_form_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  version integer not null check (version >= 1),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  published_at timestamptz not null default now(),
  published_by uuid references public.profiles (id) on delete set null,
  unique (location_id, version),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.spa_consent_form_versions is
  'The business''s consent wording. Immutable once published; a change is a new version.';
create index spa_consent_forms_org_idx on public.spa_consent_form_versions (organisation_id, location_id);
create index spa_consent_forms_location_idx on public.spa_consent_form_versions (location_id, organisation_id);
create index spa_consent_forms_by_idx on public.spa_consent_form_versions (published_by);

create table public.spa_consult_form_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  version integer not null check (version >= 1),
  questions jsonb not null check (jsonb_typeof(questions) = 'array'),
  published_at timestamptz not null default now(),
  published_by uuid references public.profiles (id) on delete set null,
  unique (location_id, version),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.spa_consult_form_versions is
  'Consultation questions (not answers). Immutable once published; a change is a new version.';
create index spa_consult_forms_org_idx on public.spa_consult_form_versions (organisation_id, location_id);
create index spa_consult_forms_location_idx on public.spa_consult_form_versions (location_id, organisation_id);
create index spa_consult_forms_by_idx on public.spa_consult_form_versions (published_by);

-- Audit log ---------------------------------------------------------------------------
create trigger spa_settings_audit after insert or update on public.spa_settings
  for each row execute function private.audit_row_change('organisation_id');
create trigger spa_rooms_audit after insert or update on public.spa_rooms
  for each row execute function private.audit_row_change('organisation_id');
create trigger spa_treatments_audit after insert or update on public.spa_treatments
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS: read only; writes go through the functions ---------------------------
alter table public.spa_settings enable row level security;
alter table public.spa_rooms enable row level security;
alter table public.spa_treatments enable row level security;
alter table public.spa_therapist_treatments enable row level security;
alter table public.spa_consent_form_versions enable row level security;
alter table public.spa_consult_form_versions enable row level security;
revoke all on public.spa_settings, public.spa_rooms, public.spa_treatments, public.spa_therapist_treatments,
  public.spa_consent_form_versions, public.spa_consult_form_versions from anon, authenticated;
grant select on public.spa_settings, public.spa_rooms, public.spa_treatments, public.spa_therapist_treatments,
  public.spa_consent_form_versions, public.spa_consult_form_versions to authenticated;

do $p$
declare
  t text;
begin
  foreach t in array array['spa_settings', 'spa_rooms', 'spa_treatments', 'spa_consent_form_versions',
                           'spa_consult_form_versions'] loop
    execute format($f$
      create policy "Spa users can view %1$s at their properties"
        on public.%1$I for select to authenticated
        using (
          coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
          and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('spa.consult')), false))
          and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
               or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
        )$f$, t);
  end loop;
end
$p$;

create policy "Spa users can view who does which treatment"
  on public.spa_therapist_treatments for select to authenticated
  using (treatment_id in (select x.id from public.spa_treatments x));
