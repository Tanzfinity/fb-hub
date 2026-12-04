-- Taventra Hub · Phase 7A · Equipment and maintenance: module, permissions, tables, RLS.
--
--  * mt_assets: equipment register per property (make, model, serial number,
--    warranty, service interval, contractor). Can link to a food-safety fridge.
--  * mt_jobs: repair jobs (faults) and planned services. Anyone with
--    maintenance.report reports a fault at their property; maintenance.manage
--    assigns, prioritises, books contractors and closes. Changes after reporting go
--    only through SECURITY DEFINER functions (next migration), never direct UPDATE.
--  * mt_job_notes: immutable timeline (notes and automatic status entries).
--  * maintenance-photos: private bucket, {organisation_id}/{user_id}/{uuid}.jpg.
-- RLS uses the set-based private.rls_* helpers (SECURITY.md §1u).

-- Module and permissions -----------------------------------------------------------
update public.modules
  set status = 'available', depends_on = '{}',
      description = 'Equipment register, fault reporting, repair jobs, planned servicing and contractor history.'
  where key = 'maintenance';

insert into public.permissions (key, module_key, description) values
  ('maintenance.report', 'maintenance', 'Report faults and add notes to repair jobs'),
  ('maintenance.manage', 'maintenance', 'Keep the equipment register, assign and close repair jobs and plan servicing');

-- Same people who complete checks report; same people who set up checks manage.
insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'maintenance.report' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'maintenance.manage' from public.role_template_permissions where permission_key = 'checklists.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('maintenance.report', 'maintenance.manage')
on conflict do nothing;

-- Equipment register -----------------------------------------------------------------
create table public.mt_assets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  category text not null default 'kitchen' check (category in
    ('kitchen', 'refrigeration', 'bar', 'cellar', 'laundry', 'hvac', 'plumbing', 'electrical', 'building', 'it', 'other')),
  make text check (make is null or char_length(make) <= 80),
  model text check (model is null or char_length(model) <= 80),
  serial_number text check (serial_number is null or char_length(serial_number) <= 80),
  location_detail text check (location_detail is null or char_length(location_detail) <= 80),
  purchased_on date,
  warranty_until date,
  service_interval_months integer check (service_interval_months is null or service_interval_months between 1 and 60),
  last_serviced_on date,
  -- When the next planned service is due (from the last service, or the purchase date).
  next_service_on date generated always as (
    (coalesce(last_serviced_on, purchased_on) + make_interval(months => service_interval_months))::date
  ) stored,
  fs_equipment_id uuid unique,
  contractor_name text check (contractor_name is null or char_length(contractor_name) <= 120),
  contractor_phone text check (contractor_phone is null or char_length(contractor_phone) <= 40),
  contractor_email text check (contractor_email is null or char_length(contractor_email) <= 160),
  notes text check (notes is null or char_length(notes) <= 2000),
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (location_id, name),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (fs_equipment_id, organisation_id) references public.fs_equipment (id, organisation_id)
    on delete set null (fs_equipment_id)
);
comment on table public.mt_assets is
  'Equipment register. Service intervals and dates are the business''s own; nothing here certifies equipment as safe.';
create index mt_assets_org_location_idx on public.mt_assets (organisation_id, location_id);
create index mt_assets_location_idx on public.mt_assets (location_id);
create index mt_assets_created_by_idx on public.mt_assets (created_by);

-- Repair jobs and planned services ----------------------------------------------------
create table public.mt_jobs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  asset_id uuid,
  kind text not null default 'fault' check (kind in ('fault', 'service')),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  details text check (details is null or char_length(details) <= 2000),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'reported' check (status in ('reported', 'assigned', 'waiting', 'fixed', 'cancelled')),
  assigned_to uuid references public.profiles (id) on delete set null,
  contractor text check (contractor is null or char_length(contractor) <= 120),
  due_on date,
  source_type text not null default 'manual' check (source_type in ('manual', 'handover', 'incident')),
  source_id uuid,
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  client_id uuid,
  reported_by uuid default auth.uid() references public.profiles (id) on delete set null,
  reported_at timestamptz not null default now(),
  resolution text check (resolution is null or char_length(resolution) <= 2000),
  cost_pence integer check (cost_pence is null or cost_pence between 0 and 100000000),
  fixed_by uuid references public.profiles (id) on delete set null,
  fixed_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((source_type = 'manual') = (source_id is null)),
  unique (id, organisation_id),
  unique (organisation_id, client_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (asset_id, organisation_id) references public.mt_assets (id, organisation_id) on delete set null (asset_id)
);
comment on table public.mt_jobs is
  'Repair jobs and planned services. A record-keeping aid; it does not replace statutory inspections (gas, electrical, fire).';
create index mt_jobs_org_status_idx on public.mt_jobs (organisation_id, status, reported_at desc);
create index mt_jobs_location_idx on public.mt_jobs (location_id);
create index mt_jobs_asset_idx on public.mt_jobs (asset_id);
create index mt_jobs_assigned_to_idx on public.mt_jobs (assigned_to);
create index mt_jobs_reported_by_idx on public.mt_jobs (reported_by);
create index mt_jobs_fixed_by_idx on public.mt_jobs (fixed_by);
create index mt_jobs_source_idx on public.mt_jobs (source_id);

-- Timeline: notes and automatic entries (status, assignment, priority). Never changed.
create table public.mt_job_notes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  job_id uuid not null,
  kind text not null default 'note' check (kind in ('note', 'status', 'assigned', 'priority', 'due')),
  meta jsonb not null default '{}'::jsonb,
  body text check (body is null or char_length(btrim(body)) between 1 and 2000),
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind <> 'note' or body is not null),
  foreign key (job_id, organisation_id) references public.mt_jobs (id, organisation_id) on delete cascade
);
create index mt_job_notes_job_idx on public.mt_job_notes (job_id, created_at);
create index mt_job_notes_org_idx on public.mt_job_notes (organisation_id);
create index mt_job_notes_author_idx on public.mt_job_notes (author_id);

-- Triggers -----------------------------------------------------------------------------
create or replace function private.mt_asset_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.fs_equipment_id is not null and not exists (
    select 1 from public.fs_equipment e
    where e.id = new.fs_equipment_id and e.organisation_id = new.organisation_id and e.location_id = new.location_id
  ) then
    raise exception 'That food safety equipment is at a different property.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    if new.location_id is distinct from old.location_id then
      raise exception 'Equipment cannot be moved to another property.' using errcode = 'P0001';
    end if;
  else
    new.created_by := (select auth.uid());
    new.created_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.mt_job_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_manager boolean := private.has_permission(new.organisation_id, 'maintenance.manage');
begin
  new.reported_by := (select auth.uid());
  new.reported_at := now();
  new.status := 'reported';
  new.assigned_to := null;
  new.contractor := null;
  new.resolution := null;
  new.cost_pence := null;
  new.fixed_by := null;
  new.fixed_at := null;
  new.updated_at := now();
  if new.kind = 'service' and not v_manager then
    raise exception 'Only a manager can plan a service.' using errcode = 'P0001';
  end if;
  if not v_manager then
    new.due_on := null;
  end if;
  if new.asset_id is not null and not exists (
    select 1 from public.mt_assets a
    where a.id = new.asset_id and a.organisation_id = new.organisation_id and a.location_id = new.location_id
  ) then
    raise exception 'That equipment is at a different property.' using errcode = 'P0001';
  end if;
  -- Photos must sit in the reporter's own folder: {organisation_id}/{user_id}/...
  if new.photo_path is not null
     and new.photo_path not like new.organisation_id::text || '/' || (select auth.uid())::text || '/%' then
    raise exception 'That photo could not be attached.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- New fault: tell the maintenance managers at that property (not the reporter).
create or replace function private.mt_job_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_location text;
  v_urgent boolean := new.priority in ('high', 'urgent');
begin
  if new.kind <> 'fault' then
    return new;
  end if;
  select name into v_location from public.locations where id = new.location_id;
  for v_user in select * from private.members_with_permission(new.organisation_id, 'maintenance.manage', new.location_id) loop
    continue when v_user = new.reported_by;
    perform private.notify(new.organisation_id, v_user,
      case when v_urgent then 'maintenance.reported_urgent' else 'maintenance.reported' end,
      format('%sNew fault at %s: %s', case when v_urgent then 'Urgent · ' else '' end, v_location, new.title),
      coalesce(new.details, ''), '/maintenance/' || new.id);
  end loop;
  return new;
end;
$$;

-- Assigned to someone, or fixed: tell the person concerned.
create or replace function private.mt_job_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null
     and new.assigned_to is distinct from (select auth.uid()) then
    perform private.notify(new.organisation_id, new.assigned_to, 'maintenance.assigned',
      'Repair job assigned to you: ' || new.title, coalesce(new.details, ''), '/maintenance/' || new.id);
  end if;
  if new.status = 'fixed' and old.status <> 'fixed' and new.reported_by is not null
     and new.reported_by is distinct from (select auth.uid()) then
    perform private.notify(new.organisation_id, new.reported_by, 'maintenance.fixed',
      'Fixed: ' || new.title, coalesce(new.resolution, ''), '/maintenance/' || new.id);
  end if;
  return new;
end;
$$;

create or replace function private.mt_note_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Signed-in users can insert only organisation_id, job_id and body (column grants),
  -- so automatic entries (kind, meta) come only from the job functions.
  new.author_id := (select auth.uid());
  new.created_at := now();
  return new;
end;
$$;

revoke all on function private.mt_asset_before_write() from public;
revoke all on function private.mt_job_before_insert() from public;
revoke all on function private.mt_job_after_insert() from public;
revoke all on function private.mt_job_after_update() from public;
revoke all on function private.mt_note_before_insert() from public;

create trigger mt_assets_before_write before insert or update on public.mt_assets
  for each row execute function private.mt_asset_before_write();
create trigger mt_jobs_before_insert before insert on public.mt_jobs
  for each row execute function private.mt_job_before_insert();
create trigger mt_jobs_after_insert after insert on public.mt_jobs
  for each row execute function private.mt_job_after_insert();
create trigger mt_jobs_after_update after update on public.mt_jobs
  for each row execute function private.mt_job_after_update();
create trigger mt_job_notes_before_insert before insert on public.mt_job_notes
  for each row execute function private.mt_note_before_insert();
create trigger mt_assets_audit after insert or update on public.mt_assets
  for each row execute function private.audit_row_change('organisation_id');
create trigger mt_jobs_audit after insert or update on public.mt_jobs
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS -------------------------------------------------------------------------
alter table public.mt_assets enable row level security;
alter table public.mt_jobs enable row level security;
alter table public.mt_job_notes enable row level security;
revoke all on public.mt_assets, public.mt_jobs, public.mt_job_notes from anon, authenticated;

grant select on public.mt_assets to authenticated;
grant insert (organisation_id, location_id, name, category, make, model, serial_number, location_detail,
              purchased_on, warranty_until, service_interval_months, last_serviced_on, fs_equipment_id,
              contractor_name, contractor_phone, contractor_email, notes)
  on public.mt_assets to authenticated;
grant update (name, category, make, model, serial_number, location_detail, purchased_on, warranty_until,
              service_interval_months, last_serviced_on, fs_equipment_id, contractor_name, contractor_phone,
              contractor_email, notes, archived_at)
  on public.mt_assets to authenticated;

grant select on public.mt_jobs to authenticated;
grant insert (organisation_id, location_id, asset_id, kind, title, details, priority, due_on,
              source_type, source_id, photo_path, client_id)
  on public.mt_jobs to authenticated;

grant select on public.mt_job_notes to authenticated;
grant insert (organisation_id, job_id, body) on public.mt_job_notes to authenticated;

create policy "Members can view equipment at their properties"
  on public.mt_assets for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Maintenance managers can add equipment"
  on public.mt_assets for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Maintenance managers can change equipment"
  on public.mt_assets for update to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  )
  with check (coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.manage')), false));

-- Jobs: everyone at the property can see them (so a fault is not reported twice);
-- the reporter and the person assigned always can.
create policy "Members can view repair jobs at their properties"
  on public.mt_jobs for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
    and (
      reported_by = (select auth.uid())
      or assigned_to = (select auth.uid())
      or coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)
    )
  );
create policy "Staff can report faults at their properties"
  on public.mt_jobs for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('maintenance')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.report')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (source_type = 'manual'
         or (source_type = 'handover' and source_id in (select h.id from public.handover_items h where h.organisation_id = mt_jobs.organisation_id))
         or (source_type = 'incident' and source_id in (select i.id from public.incident_reports i where i.organisation_id = mt_jobs.organisation_id)))
  );

create policy "People who can see a job can view its timeline"
  on public.mt_job_notes for select to authenticated
  using (job_id in (select j.id from public.mt_jobs j));
create policy "People who can see a job can add a note"
  on public.mt_job_notes for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_permission_orgs('maintenance.report')), false)
    and job_id in (select j.id from public.mt_jobs j where j.organisation_id = mt_job_notes.organisation_id)
  );

-- Private photo bucket: {organisation_id}/{user_id}/{uuid}.jpg, readable by anyone
-- who can see the job it belongs to.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maintenance-photos', 'maintenance-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Staff can upload fault photos to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'maintenance-photos'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'maintenance')
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'maintenance.report')
  );

create policy "People who can see a job can view its photo"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'maintenance-photos'
    and exists (select 1 from public.mt_jobs j where j.photo_path = storage.objects.name)
  );
