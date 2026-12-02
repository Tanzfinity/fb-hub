-- F&B Hub · Redesign Stage C · Issues and incidents register
-- Anyone on shift reports an issue from their phone (with an optional photo);
-- managers at that property are notified, assign an owner and track it to resolution.

insert into public.modules (key, name, description, category, depends_on, sort_order, status) values
  ('incidents', 'Issues and Incidents',
   'Report issues from a phone with a photo; managers assign, track and resolve them.', 'operations', '{}', 82, 'available')
on conflict (key) do nothing;

insert into public.permissions (key, module_key, description) values
  ('incidents.report', 'incidents', 'Report issues and incidents'),
  ('incidents.manage', 'incidents', 'See every report at their properties, assign and resolve them');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['incidents.report','incidents.manage']),
  ('admin', array['incidents.report','incidents.manage']),
  ('manager', array['incidents.report','incidents.manage']),
  ('supervisor', array['incidents.report','incidents.manage']),
  ('team_member', array['incidents.report'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key);

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('incidents.report', 'incidents.manage')
on conflict do nothing;

create table public.incident_reports (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  kind text not null check (kind in ('maintenance', 'accident', 'guest', 'stock', 'food_safety', 'security', 'other')),
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text check (description is null or char_length(description) <= 2000),
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  reported_by uuid not null default auth.uid() references public.profiles (id) on delete set null,
  reported_at timestamptz not null default now(),
  assigned_to uuid references public.profiles (id) on delete set null,
  resolution_notes text check (resolution_notes is null or char_length(resolution_notes) <= 2000),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete set null (department_id)
);

comment on table public.incident_reports is
  'Issues and incidents reported by staff. A record-keeping aid only; it does not replace statutory reporting duties.';

create index incident_reports_org_status_idx on public.incident_reports (organisation_id, status, reported_at desc);
create index incident_reports_location_idx on public.incident_reports (location_id);
create index incident_reports_department_idx on public.incident_reports (department_id);
create index incident_reports_reported_by_idx on public.incident_reports (reported_by);
create index incident_reports_assigned_to_idx on public.incident_reports (assigned_to);
create index incident_reports_resolved_by_idx on public.incident_reports (resolved_by);

-- Can this person own an issue at that property?
create or replace function private.can_own_incident(org uuid, loc uuid, person uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = person and m.status = 'active'
      and (
        exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
        or exists (select 1 from public.employee_assignments ea where ea.membership_id = m.id and ea.location_id = loc)
      )
  );
$$;

create or replace function private.incident_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.reported_by := (select auth.uid());
  new.reported_at := now();
  new.status := 'open';
  new.assigned_to := null;
  new.resolution_notes := null;
  new.resolved_by := null;
  new.resolved_at := null;
  new.updated_at := now();
  -- Photos must sit in the reporter's own folder: {organisation_id}/{user_id}/...
  if new.photo_path is not null
     and new.photo_path not like new.organisation_id::text || '/' || (select auth.uid())::text || '/%' then
    raise exception 'That photo could not be attached.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function private.incident_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_manager boolean := private.has_permission(old.organisation_id, 'incidents.manage');
begin
  if not v_manager and (new.severity is distinct from old.severity or new.assigned_to is distinct from old.assigned_to) then
    raise exception 'Only a manager can change the priority or owner of an issue.' using errcode = 'P0001';
  end if;
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null
     and not private.can_own_incident(old.organisation_id, old.location_id, new.assigned_to) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;
  if new.status = 'resolved' and old.status <> 'resolved' then
    new.resolved_by := (select auth.uid());
    new.resolved_at := now();
  elsif new.status <> 'resolved' and old.status = 'resolved' then
    new.resolved_by := null;
    new.resolved_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.incident_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_location text;
begin
  select name into v_location from public.locations where id = new.location_id;
  for v_user in select * from private.members_with_permission(new.organisation_id, 'incidents.manage', new.location_id) loop
    perform private.notify(new.organisation_id, v_user,
      case when new.severity in ('high', 'critical') then 'incident.reported_urgent' else 'incident.reported' end,
      format('%sNew issue at %s: %s', case when new.severity in ('high', 'critical') then 'Urgent · ' else '' end,
             v_location, new.title),
      coalesce(new.description, ''), '/issues/' || new.id);
  end loop;
  return new;
end;
$$;

create or replace function private.incident_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null then
    perform private.notify(new.organisation_id, new.assigned_to, 'incident.assigned',
      'Issue assigned to you: ' || new.title, coalesce(new.description, ''), '/issues/' || new.id);
  end if;
  if new.status = 'resolved' and old.status <> 'resolved' then
    perform private.notify(new.organisation_id, new.reported_by, 'incident.resolved',
      'Your report has been resolved: ' || new.title, coalesce(new.resolution_notes, ''), '/issues/' || new.id);
  end if;
  return new;
end;
$$;

revoke all on function private.can_own_incident(uuid, uuid, uuid) from public;
revoke all on function private.incident_before_insert() from public;
revoke all on function private.incident_before_update() from public;
revoke all on function private.incident_after_insert() from public;
revoke all on function private.incident_after_update() from public;

create trigger incident_reports_before_insert before insert on public.incident_reports
  for each row execute function private.incident_before_insert();
create trigger incident_reports_before_update before update on public.incident_reports
  for each row execute function private.incident_before_update();
create trigger incident_reports_after_insert after insert on public.incident_reports
  for each row execute function private.incident_after_insert();
create trigger incident_reports_after_update after update on public.incident_reports
  for each row execute function private.incident_after_update();
create trigger incident_reports_audit after insert or update on public.incident_reports
  for each row execute function private.audit_row_change('organisation_id');

alter table public.incident_reports enable row level security;
revoke all on public.incident_reports from anon, authenticated;
grant select on public.incident_reports to authenticated;
grant insert (organisation_id, location_id, department_id, kind, severity, title, description, photo_path)
  on public.incident_reports to authenticated;
grant update (status, severity, assigned_to, resolution_notes) on public.incident_reports to authenticated;

create policy "Reporters, owners and managers can view issues"
  on public.incident_reports for select to authenticated
  using (
    (select private.module_member(organisation_id, 'incidents'))
    and (
      reported_by = (select auth.uid())
      or assigned_to = (select auth.uid())
      or ((select private.has_permission(organisation_id, 'incidents.manage'))
          and (select private.can_access_location(organisation_id, location_id)))
    )
  );
create policy "Staff can report issues at their properties"
  on public.incident_reports for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'incidents'))
    and (select private.has_permission(organisation_id, 'incidents.report'))
    and (select private.can_access_location(organisation_id, location_id))
  );
create policy "Managers and owners can update issues"
  on public.incident_reports for update to authenticated
  using (
    (select private.module_member(organisation_id, 'incidents'))
    and (
      assigned_to = (select auth.uid())
      or ((select private.has_permission(organisation_id, 'incidents.manage'))
          and (select private.can_access_location(organisation_id, location_id)))
    )
  )
  with check ((select private.module_member(organisation_id, 'incidents')));

-- Private photo bucket: {organisation_id}/{user_id}/{uuid}.jpg. A photo can be read
-- only by someone who can see the report it belongs to.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('incident-photos', 'incident-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Staff can upload issue photos to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'incident-photos'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'incidents')
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'incidents.report')
  );

create policy "People who can see an issue can view its photo"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'incident-photos'
    and exists (select 1 from public.incident_reports r where r.photo_path = storage.objects.name)
  );

-- Recommend the module for every business type, and switch it on for existing workspaces.
update public.business_templates
  set recommended_modules = array_append(recommended_modules, 'incidents')
  where not ('incidents' = any (recommended_modules));
insert into public.organisation_modules (organisation_id, module_key)
select o.id, 'incidents' from public.organisations o
on conflict do nothing;
