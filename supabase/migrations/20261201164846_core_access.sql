-- F&B Hub · Phase 1 · Access: roles, role permissions, memberships, assignments

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (description is null or char_length(description) <= 300),
  is_system boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, key),
  unique (id, organisation_id)
);

create index roles_organisation_id_idx on public.roles (organisation_id);
create trigger roles_set_updated_at before update on public.roles
  for each row execute function private.set_updated_at();

create table public.role_permissions (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  role_id uuid not null,
  permission_key text not null references public.permissions (key) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (role_id, permission_key),
  foreign key (role_id, organisation_id) references public.roles (id, organisation_id) on delete cascade
);

create index role_permissions_organisation_id_idx on public.role_permissions (organisation_id);
create index role_permissions_permission_key_idx on public.role_permissions (permission_key);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role_id uuid not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, user_id),
  unique (id, organisation_id),
  foreign key (role_id, organisation_id) references public.roles (id, organisation_id)
);

comment on table public.memberships is 'A user''s membership of an organisation, with exactly one role. Invitations arrive in Phase 2.';

create index memberships_user_id_idx on public.memberships (user_id);
create index memberships_role_id_idx on public.memberships (role_id);
create trigger memberships_set_updated_at before update on public.memberships
  for each row execute function private.set_updated_at();

create table public.employee_assignments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  location_id uuid not null,
  department_id uuid,
  job_title text check (job_title is null or char_length(job_title) <= 80),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (membership_id, location_id, department_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete cascade
);

comment on table public.employee_assignments is 'Where a member works. Members without locations.access_all only see assigned locations.';

create index employee_assignments_organisation_id_idx on public.employee_assignments (organisation_id);
create index employee_assignments_membership_id_idx on public.employee_assignments (membership_id);
create index employee_assignments_location_id_idx on public.employee_assignments (location_id);
create index employee_assignments_department_id_idx on public.employee_assignments (department_id);
create trigger employee_assignments_set_updated_at before update on public.employee_assignments
  for each row execute function private.set_updated_at();

alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.memberships enable row level security;
alter table public.employee_assignments enable row level security;

revoke all on public.roles, public.role_permissions, public.memberships,
  public.employee_assignments from anon, authenticated;
