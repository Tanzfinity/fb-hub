-- F&B Hub · Stage H1b · Rota planning: templates, staffing levels, break times,
-- rota settings and annual leave entitlement.

-- Break start time on a shift (London local time; optional) ------------------------
alter table public.shifts add column break_start time;
grant insert (break_start) on public.shifts to authenticated;
grant update (break_start) on public.shifts to authenticated;

-- Rota settings per organisation ---------------------------------------------------
create table public.rota_settings (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  swaps_need_approval boolean not null default true,
  leave_year_start_month smallint not null default 1 check (leave_year_start_month between 1 and 12),
  default_leave_days numeric(4, 1) not null default 28 check (default_leave_days between 0 and 60),
  updated_at timestamptz not null default now()
);
comment on column public.rota_settings.default_leave_days is
  'Annual leave days for a full-time person unless set per person (UK statutory minimum is 5.6 weeks; 28 days for a five-day week, bank holidays included).';
create trigger rota_settings_audit after insert or update on public.rota_settings
  for each row execute function private.audit_row_change('organisation_id');

alter table public.rota_settings enable row level security;
revoke all on public.rota_settings from anon, authenticated;
grant select on public.rota_settings to authenticated;
grant insert (organisation_id, swaps_need_approval, leave_year_start_month, default_leave_days)
  on public.rota_settings to authenticated;
grant update (swaps_need_approval, leave_year_start_month, default_leave_days)
  on public.rota_settings to authenticated;

create policy "Rota members read the rota settings"
  on public.rota_settings for select to authenticated
  using ((select private.module_member(organisation_id, 'rota')));
create policy "Rota managers with access to every property create the settings"
  on public.rota_settings for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.has_permission(organisation_id, 'locations.access_all'))
  );
create policy "Rota managers with access to every property change the settings"
  on public.rota_settings for update to authenticated
  using (
    (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.has_permission(organisation_id, 'locations.access_all'))
  )
  with check (true);

-- Annual leave entitlement per person (days a leave year; null = organisation default)
alter table public.rota_people
  add column leave_days numeric(4, 1) check (leave_days is null or leave_days between 0 and 60);
grant insert (leave_days) on public.rota_people to authenticated;
grant update (leave_days) on public.rota_people to authenticated;

-- Rota templates ------------------------------------------------------------------
create table public.rota_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index rota_templates_org_location_idx on public.rota_templates (organisation_id, location_id);
create index rota_templates_location_idx on public.rota_templates (location_id);

create table public.rota_template_shifts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  template_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 180),
  break_start time,
  membership_id uuid, -- null = open shift
  department_id uuid,
  role_label text check (role_label is null or char_length(role_label) <= 60),
  notes text check (notes is null or char_length(notes) <= 300),
  foreign key (template_id, organisation_id) references public.rota_templates (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete set null (membership_id),
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete set null (department_id)
);
create index rota_template_shifts_template_idx on public.rota_template_shifts (template_id);
create index rota_template_shifts_org_idx on public.rota_template_shifts (organisation_id);
create index rota_template_shifts_membership_idx on public.rota_template_shifts (membership_id);
create index rota_template_shifts_department_idx on public.rota_template_shifts (department_id);

create trigger rota_templates_audit after insert or update or delete on public.rota_templates
  for each row execute function private.audit_row_change('organisation_id');

alter table public.rota_templates enable row level security;
alter table public.rota_template_shifts enable row level security;
revoke all on public.rota_templates, public.rota_template_shifts from anon, authenticated;
grant select, delete on public.rota_templates to authenticated;
grant insert (organisation_id, location_id, name) on public.rota_templates to authenticated;
grant update (name) on public.rota_templates to authenticated;
grant select, delete on public.rota_template_shifts to authenticated;
grant insert (organisation_id, template_id, weekday, start_time, end_time, break_minutes, break_start,
              membership_id, department_id, role_label, notes) on public.rota_template_shifts to authenticated;

create policy "Rota managers use templates for their properties"
  on public.rota_templates for all to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
  )
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
  );
create policy "Rota managers use template shifts for their properties and departments"
  on public.rota_template_shifts for all to authenticated
  using (
    exists (
      select 1 from public.rota_templates t
      where t.id = template_id
        and private.can_access_department(t.organisation_id, t.location_id, department_id)
    )
  )
  with check (
    exists (
      select 1 from public.rota_templates t
      where t.id = template_id and t.organisation_id = rota_template_shifts.organisation_id
        and private.can_access_department(t.organisation_id, t.location_id, department_id)
        and (department_id is null or exists (
          select 1 from public.departments d where d.id = department_id and d.location_id = t.location_id))
    )
  );

-- Staffing levels: how many people are needed, by property, department and time ----
create table public.staffing_requirements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  headcount smallint not null check (headcount between 1 and 50),
  role_label text check (role_label is null or char_length(role_label) <= 60),
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete cascade
);
create index staffing_requirements_org_location_idx on public.staffing_requirements (organisation_id, location_id);
create index staffing_requirements_location_idx on public.staffing_requirements (location_id);
create index staffing_requirements_department_idx on public.staffing_requirements (department_id);
create trigger staffing_requirements_audit after insert or update or delete on public.staffing_requirements
  for each row execute function private.audit_row_change('organisation_id');

alter table public.staffing_requirements enable row level security;
revoke all on public.staffing_requirements from anon, authenticated;
grant select, delete on public.staffing_requirements to authenticated;
grant insert (organisation_id, location_id, department_id, weekday, start_time, end_time, headcount, role_label)
  on public.staffing_requirements to authenticated;

create policy "Rota managers set staffing levels for their properties and departments"
  on public.staffing_requirements for all to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_access_department(organisation_id, location_id, department_id)
  )
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and (select private.has_permission(organisation_id, 'rota.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_access_department(organisation_id, location_id, department_id)
    and (department_id is null or exists (
      select 1 from public.departments d where d.id = department_id and d.location_id = staffing_requirements.location_id))
  );
