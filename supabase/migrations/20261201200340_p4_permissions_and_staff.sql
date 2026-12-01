-- F&B Hub · Phase 4 · Permissions, module availability and Staff Management
--
-- Personal data is kept to what a hospitality manager needs day to day.
-- Deliberately NOT stored: date of birth, National Insurance number, right-to-work
-- documents, bank details, health information.

insert into public.permissions (key, module_key, description) values
  ('staff.view', 'staff', 'See team profiles, onboarding, certificates and skills at your locations'),
  ('staff.manage', 'staff', 'Edit team profiles, onboarding, certificates and skills'),
  ('training.manage', 'training', 'Create, edit and publish training courses'),
  ('training.assign', 'training', 'Assign training and see progress at your locations');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, p.key
from (values
  ('owner', array['staff.view','staff.manage','training.manage','training.assign']),
  ('admin', array['staff.view','staff.manage','training.manage','training.assign']),
  ('manager', array['staff.view','staff.manage','training.manage','training.assign']),
  ('supervisor', array['staff.view','training.assign'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key)
join public.permissions p on p.key = k.key;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('staff.view','staff.manage','training.manage','training.assign')
on conflict do nothing;

update public.modules set status = 'available' where key in ('staff', 'training');

-- Can the caller see this member's staff records?
-- Yourself always; otherwise the permission AND (all locations OR a shared location).
create or replace function private.can_view_member(p_membership uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships target
    where target.id = p_membership
      and (
        target.user_id = (select auth.uid())
        or (
          private.has_permission(target.organisation_id, p_perm)
          and (
            private.has_permission(target.organisation_id, 'locations.access_all')
            or exists (
              select 1
              from public.employee_assignments mine
              join public.memberships me on me.id = mine.membership_id
                and me.user_id = (select auth.uid()) and me.status = 'active'
              join public.employee_assignments theirs on theirs.location_id = mine.location_id
              where theirs.membership_id = target.id
            )
          )
        )
      )
  );
$$;
revoke all on function private.can_view_member(uuid, text) from public;
grant execute on function private.can_view_member(uuid, text) to authenticated;

-- Like can_view_member, but never true for yourself alone (used for managing others).
create or replace function private.can_manage_member(p_membership uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships target
    where target.id = p_membership
      and private.has_permission(target.organisation_id, p_perm)
      and (
        private.has_permission(target.organisation_id, 'locations.access_all')
        or exists (
          select 1
          from public.employee_assignments mine
          join public.memberships me on me.id = mine.membership_id
            and me.user_id = (select auth.uid()) and me.status = 'active'
          join public.employee_assignments theirs on theirs.location_id = mine.location_id
          where theirs.membership_id = target.id
        )
      )
  );
$$;
revoke all on function private.can_manage_member(uuid, text) from public;
grant execute on function private.can_manage_member(uuid, text) to authenticated;

-- Staff profiles -----------------------------------------------------------------
create table public.staff_profiles (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  job_title text check (job_title is null or char_length(job_title) <= 80),
  employment_type text check (employment_type is null or employment_type in
    ('full_time', 'part_time', 'casual', 'agency', 'apprentice')),
  start_date date,
  phone text check (phone is null or char_length(phone) <= 30),
  notes text check (notes is null or char_length(notes) <= 2000),
  updated_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on table public.staff_profiles is 'Work details for a member. Minimal personal data by design (see SECURITY.md).';

create trigger staff_profiles_set_updated_at before update on public.staff_profiles
  for each row execute function private.set_updated_at();

-- Onboarding ---------------------------------------------------------------------
create table public.onboarding_steps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  position int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organisation_id)
);

create table public.onboarding_progress (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  step_id uuid not null,
  completed_by uuid default auth.uid() references auth.users (id) on delete set null,
  completed_at timestamptz not null default now(),
  unique (membership_id, step_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (step_id, organisation_id) references public.onboarding_steps (id, organisation_id) on delete cascade
);

-- Certificates and qualifications --------------------------------------------------
create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  issuer text check (issuer is null or char_length(issuer) <= 120),
  issued_on date,
  expires_on date,
  source text not null default 'manual' check (source in ('manual', 'training')),
  source_id uuid,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  check (expires_on is null or issued_on is null or expires_on >= issued_on),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);

-- Skills matrix ------------------------------------------------------------------
create table public.skills (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (organisation_id, name)
);

create table public.staff_skills (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  skill_id uuid not null,
  level text not null check (level in ('learning', 'competent', 'trainer')),
  signed_off_by uuid default auth.uid() references auth.users (id) on delete set null,
  signed_off_at timestamptz not null default now(),
  unique (membership_id, skill_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (skill_id, organisation_id) references public.skills (id, organisation_id) on delete cascade
);

create index staff_profiles_org_idx on public.staff_profiles (organisation_id);
create index onboarding_steps_org_idx on public.onboarding_steps (organisation_id, position);
create index onboarding_progress_org_idx on public.onboarding_progress (organisation_id);
create index onboarding_progress_step_idx on public.onboarding_progress (step_id);
create index onboarding_progress_by_idx on public.onboarding_progress (completed_by);
create index certificates_member_idx on public.certificates (membership_id);
create index certificates_org_expiry_idx on public.certificates (organisation_id, expires_on);
create index certificates_by_idx on public.certificates (created_by);
create index skills_org_idx on public.skills (organisation_id);
create index staff_skills_org_idx on public.staff_skills (organisation_id);
create index staff_skills_skill_idx on public.staff_skills (skill_id);
create index staff_skills_by_idx on public.staff_skills (signed_off_by);

-- Every write records who signed it off and when (server-controlled).
create or replace function private.staff_skill_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.signed_off_by := (select auth.uid());
  new.signed_off_at := now();
  return new;
end;
$$;
create trigger staff_skills_before_write before insert or update on public.staff_skills
  for each row execute function private.staff_skill_before_write();

create or replace function private.onboarding_progress_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.completed_by := (select auth.uid());
  new.completed_at := now();
  return new;
end;
$$;
create trigger onboarding_progress_before_insert before insert on public.onboarding_progress
  for each row execute function private.onboarding_progress_before_insert();

-- Training-sourced certificates can only be created by the training RPC.
create or replace function private.certificate_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' and new.source <> 'manual' then
      raise exception 'Only manual certificates can be added here.' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and old.source <> 'manual' then
      raise exception 'Training records can''t be edited.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger certificates_before_write before insert or update on public.certificates
  for each row execute function private.certificate_before_write();

-- Audit trail
create trigger audit_staff_profiles after insert or update or delete on public.staff_profiles
  for each row execute function private.audit_row_change('organisation_id');
create trigger audit_certificates after insert or update or delete on public.certificates
  for each row execute function private.audit_row_change('organisation_id');
create trigger audit_staff_skills after insert or update or delete on public.staff_skills
  for each row execute function private.audit_row_change('organisation_id');

-- Row Level Security -------------------------------------------------------------
alter table public.staff_profiles enable row level security;
alter table public.onboarding_steps enable row level security;
alter table public.onboarding_progress enable row level security;
alter table public.certificates enable row level security;
alter table public.skills enable row level security;
alter table public.staff_skills enable row level security;

grant select on public.staff_profiles, public.onboarding_steps, public.onboarding_progress,
  public.certificates, public.skills, public.staff_skills to authenticated;
grant insert (membership_id, organisation_id, job_title, employment_type, start_date, phone, notes)
  on public.staff_profiles to authenticated;
grant update (job_title, employment_type, start_date, phone, notes) on public.staff_profiles to authenticated;
grant insert (organisation_id, title, position) on public.onboarding_steps to authenticated;
grant update (title, position, archived_at) on public.onboarding_steps to authenticated;
grant insert (organisation_id, membership_id, step_id) on public.onboarding_progress to authenticated;
grant delete on public.onboarding_progress to authenticated;
grant insert (organisation_id, membership_id, name, issuer, issued_on, expires_on) on public.certificates to authenticated;
grant update (name, issuer, issued_on, expires_on) on public.certificates to authenticated;
grant delete on public.certificates to authenticated;
grant insert (organisation_id, name) on public.skills to authenticated;
grant update (name, archived_at) on public.skills to authenticated;
grant insert (organisation_id, membership_id, skill_id, level) on public.staff_skills to authenticated;
grant update (level) on public.staff_skills to authenticated;
grant delete on public.staff_skills to authenticated;

create policy "Members see their own profile; managers see their team"
  on public.staff_profiles for select to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_view_member(membership_id, 'staff.view')));
create policy "Staff managers create profiles"
  on public.staff_profiles for insert to authenticated
  with check ((select private.module_member(organisation_id, 'staff'))
              and (select private.can_manage_member(membership_id, 'staff.manage')));
create policy "Staff managers update profiles"
  on public.staff_profiles for update to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_manage_member(membership_id, 'staff.manage')))
  with check ((select private.can_manage_member(membership_id, 'staff.manage')));

create policy "Members see onboarding steps"
  on public.onboarding_steps for select to authenticated
  using ((select private.module_member(organisation_id, 'staff')));
create policy "Staff managers add onboarding steps"
  on public.onboarding_steps for insert to authenticated
  with check ((select private.module_member(organisation_id, 'staff'))
              and (select private.has_permission(organisation_id, 'staff.manage')));
create policy "Staff managers edit onboarding steps"
  on public.onboarding_steps for update to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.has_permission(organisation_id, 'staff.manage')))
  with check ((select private.has_permission(organisation_id, 'staff.manage')));

create policy "Members see their onboarding; managers see their team's"
  on public.onboarding_progress for select to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_view_member(membership_id, 'staff.view')));
create policy "Staff managers tick off onboarding"
  on public.onboarding_progress for insert to authenticated
  with check ((select private.module_member(organisation_id, 'staff'))
              and (select private.can_manage_member(membership_id, 'staff.manage')));
create policy "Staff managers untick onboarding"
  on public.onboarding_progress for delete to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_manage_member(membership_id, 'staff.manage')));

create policy "Members see their certificates; managers see their team's"
  on public.certificates for select to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_view_member(membership_id, 'staff.view')));
create policy "Staff managers add certificates"
  on public.certificates for insert to authenticated
  with check ((select private.module_member(organisation_id, 'staff'))
              and (select private.can_manage_member(membership_id, 'staff.manage')));
create policy "Staff managers edit manual certificates"
  on public.certificates for update to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_manage_member(membership_id, 'staff.manage')))
  with check ((select private.can_manage_member(membership_id, 'staff.manage')));
create policy "Staff managers remove manual certificates"
  on public.certificates for delete to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and source = 'manual'
         and (select private.can_manage_member(membership_id, 'staff.manage')));

create policy "Members see the skills list"
  on public.skills for select to authenticated
  using ((select private.module_member(organisation_id, 'staff')));
create policy "Staff managers add skills"
  on public.skills for insert to authenticated
  with check ((select private.module_member(organisation_id, 'staff'))
              and (select private.has_permission(organisation_id, 'staff.manage')));
create policy "Staff managers edit skills"
  on public.skills for update to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.has_permission(organisation_id, 'staff.manage')))
  with check ((select private.has_permission(organisation_id, 'staff.manage')));

create policy "Members see their skills; managers see their team's"
  on public.staff_skills for select to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_view_member(membership_id, 'staff.view')));
create policy "Staff managers sign off skills"
  on public.staff_skills for insert to authenticated
  with check ((select private.module_member(organisation_id, 'staff'))
              and (select private.can_manage_member(membership_id, 'staff.manage')));
create policy "Staff managers change skill levels"
  on public.staff_skills for update to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_manage_member(membership_id, 'staff.manage')))
  with check ((select private.can_manage_member(membership_id, 'staff.manage')));
create policy "Staff managers remove skills"
  on public.staff_skills for delete to authenticated
  using ((select private.module_member(organisation_id, 'staff'))
         and (select private.can_manage_member(membership_id, 'staff.manage')));
