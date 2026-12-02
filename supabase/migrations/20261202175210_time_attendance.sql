-- F&B Hub · Stage H2 · Time and attendance
--
-- Staff clock in and out (and take breaks) in one of two ways, chosen per
-- property: on a shared tablet at the property (kiosk, with a personal PIN), or
-- on their own phone after scanning the property's QR code. The device's
-- location is recorded with each clock event (only then, never tracked), and
-- events far from the property are flagged for the manager. Clock times are
-- matched to the rota; lateness and missed breaks are reported to managers.
-- Timesheets are reviewed, corrected (originals kept) and approved; approved
-- entries cannot be changed.

insert into public.modules (key, name, description, category, depends_on, sort_order, status) values
  ('time_attendance', 'Time & Attendance',
   'Clock in and out by tablet or QR code with location, breaks, timesheets against the rota and approvals.',
   'people', '{rota}', 66, 'available')
on conflict (key) do nothing;

insert into public.permissions (key, module_key, description) values
  ('time.clock', 'time_attendance', 'Clock in and out, and see their own timesheet'),
  ('time.manage', 'time_attendance', 'Set up clocking for properties, correct and approve timesheets');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['time.clock','time.manage']),
  ('admin', array['time.clock','time.manage']),
  ('manager', array['time.clock','time.manage']),
  ('general_manager', array['time.clock','time.manage']),
  ('department_manager', array['time.clock','time.manage']),
  ('duty_manager', array['time.clock','time.manage']),
  ('supervisor', array['time.clock']),
  ('team_member', array['time.clock'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key);

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('time.clock', 'time.manage')
on conflict do nothing;

-- Clock settings per property -----------------------------------------------------
create table public.clock_settings (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  method text not null default 'qr' check (method in ('kiosk', 'qr')),
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  radius_m int not null default 150 check (radius_m between 25 and 2000),
  qr_token text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  kiosk_token_hash text,
  kiosk_created_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  check ((latitude is null) = (longitude is null))
);
create unique index clock_settings_qr_idx on public.clock_settings (qr_token);
create unique index clock_settings_kiosk_idx on public.clock_settings (kiosk_token_hash) where kiosk_token_hash is not null;
create index clock_settings_org_idx on public.clock_settings (organisation_id);
create trigger clock_settings_audit after insert or update on public.clock_settings
  for each row execute function private.audit_row_change('organisation_id');

alter table public.clock_settings enable row level security;
revoke all on public.clock_settings from anon, authenticated;
grant select (location_id, organisation_id, method, latitude, longitude, radius_m, qr_token, kiosk_created_at, updated_at)
  on public.clock_settings to authenticated;
grant insert (location_id, organisation_id, method, latitude, longitude, radius_m) on public.clock_settings to authenticated;
grant update (method, latitude, longitude, radius_m) on public.clock_settings to authenticated;

create policy "Time managers see clock settings for their properties"
  on public.clock_settings for select to authenticated
  using (
    (select private.module_member(organisation_id, 'time_attendance'))
    and (select private.has_permission(organisation_id, 'time.manage'))
    and (select private.can_access_location(organisation_id, location_id))
  );
create policy "Time managers set up clocking for their properties"
  on public.clock_settings for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'time_attendance'))
    and (select private.has_permission(organisation_id, 'time.manage'))
    and (select private.can_access_location(organisation_id, location_id))
  );
create policy "Time managers change clocking for their properties"
  on public.clock_settings for update to authenticated
  using (
    (select private.module_member(organisation_id, 'time_attendance'))
    and (select private.has_permission(organisation_id, 'time.manage'))
    and (select private.can_access_location(organisation_id, location_id))
  )
  with check (true);

-- Personal kiosk PINs (hashed; only reachable through the functions below) --------
create table public.clock_pins (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pin_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index clock_pins_org_idx on public.clock_pins (organisation_id);
alter table public.clock_pins enable row level security;
revoke all on public.clock_pins from anon, authenticated;
-- No policies and no grants: PINs are never readable by any client.

-- Time entries (one per shift worked) and breaks ----------------------------------
create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  membership_id uuid not null,
  shift_id uuid,
  clock_in_at timestamptz not null,
  clock_out_at timestamptz,
  method text not null check (method in ('kiosk', 'qr', 'manager')),
  in_latitude double precision,
  in_longitude double precision,
  in_accuracy_m int,
  in_distance_m int,
  in_outside boolean not null default false,
  out_latitude double precision,
  out_longitude double precision,
  out_accuracy_m int,
  out_distance_m int,
  out_outside boolean not null default false,
  break_minutes_override int check (break_minutes_override is null or break_minutes_override between 0 and 600),
  status text not null default 'open' check (status in ('open', 'completed', 'approved')),
  original_clock_in_at timestamptz,
  original_clock_out_at timestamptz,
  edited_by uuid references auth.users (id) on delete set null,
  edited_at timestamptz,
  manager_note text check (manager_note is null or char_length(manager_note) <= 300),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  check (clock_out_at is null or clock_out_at > clock_in_at),
  check (clock_out_at is null or clock_out_at - clock_in_at <= interval '24 hours'),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (shift_id, organisation_id) references public.shifts (id, organisation_id) on delete set null (shift_id)
);
comment on column public.time_entries.in_latitude is
  'Device location when clocking in (recorded only at clock events). Visible to the person and to their time managers.';
create unique index time_entries_one_open_idx on public.time_entries (membership_id) where clock_out_at is null;
create index time_entries_org_location_in_idx on public.time_entries (organisation_id, location_id, clock_in_at);
create index time_entries_membership_in_idx on public.time_entries (membership_id, clock_in_at);
create index time_entries_location_idx on public.time_entries (location_id);
create index time_entries_shift_idx on public.time_entries (shift_id);

create table public.time_breaks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  entry_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  check (ended_at is null or ended_at > started_at),
  foreign key (entry_id, organisation_id) references public.time_entries (id, organisation_id) on delete cascade
);
create unique index time_breaks_one_open_idx on public.time_breaks (entry_id) where ended_at is null;
create index time_breaks_entry_idx on public.time_breaks (entry_id);
create index time_breaks_org_idx on public.time_breaks (organisation_id);

-- Managers correct and approve; approved entries are final; originals are kept.
create or replace function private.time_entry_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'approved' then
    raise exception 'This timesheet entry has been approved and cannot be changed.' using errcode = 'P0001';
  end if;
  -- Clocking functions run with this flag; everything else is a manager's correction.
  if coalesce(current_setting('fbhub.clocking', true), '') = 'on' then
    return new;
  end if;
  if new.status = 'open' and old.status <> 'open' then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  if new.clock_in_at is distinct from old.clock_in_at or new.clock_out_at is distinct from old.clock_out_at
     or new.break_minutes_override is distinct from old.break_minutes_override then
    if old.clock_out_at is null and new.clock_out_at is null then
      raise exception 'Wait until they clock out before correcting this entry.' using errcode = 'P0001';
    end if;
    new.original_clock_in_at := coalesce(old.original_clock_in_at, old.clock_in_at);
    new.original_clock_out_at := coalesce(old.original_clock_out_at, old.clock_out_at);
    new.edited_by := (select auth.uid());
    new.edited_at := now();
    if new.status = 'open' then new.status := 'completed'; end if;
  end if;
  if new.status = 'approved' then
    if new.clock_out_at is null then
      raise exception 'Only finished entries can be approved.' using errcode = 'P0001';
    end if;
    if new.membership_id = private.my_membership(new.organisation_id) then
      raise exception 'Someone else must approve your own timesheet.' using errcode = 'P0001';
    end if;
    new.approved_by := (select auth.uid());
    new.approved_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.time_entry_before_update() from public;
create trigger time_entries_before_update before update on public.time_entries
  for each row execute function private.time_entry_before_update();
create trigger time_entries_audit after insert or update on public.time_entries
  for each row execute function private.audit_row_change('organisation_id');

alter table public.time_entries enable row level security;
alter table public.time_breaks enable row level security;
revoke all on public.time_entries, public.time_breaks from anon, authenticated;
grant select on public.time_entries, public.time_breaks to authenticated;
grant update (clock_in_at, clock_out_at, break_minutes_override, manager_note, status) on public.time_entries to authenticated;

create policy "People see their own time; time managers see their team's"
  on public.time_entries for select to authenticated
  using (
    (select private.module_member(organisation_id, 'time_attendance'))
    and (
      membership_id = (select private.my_membership(organisation_id))
      or ((select private.has_permission(organisation_id, 'time.manage'))
          and (select private.can_access_location(organisation_id, location_id))
          and private.can_view_member(membership_id, 'time.manage'))
    )
  );
create policy "Time managers correct and approve their team's time"
  on public.time_entries for update to authenticated
  using (
    (select private.module_member(organisation_id, 'time_attendance'))
    and (select private.has_permission(organisation_id, 'time.manage'))
    and (select private.can_access_location(organisation_id, location_id))
    and private.can_manage_member(membership_id, 'time.manage')
  )
  with check (true);
create policy "Breaks follow their time entry"
  on public.time_breaks for select to authenticated
  using (exists (select 1 from public.time_entries e where e.id = entry_id));

-- Helpers -------------------------------------------------------------------------
-- Distance in metres between two points (haversine).
create or replace function private.distance_m(lat1 double precision, lng1 double precision,
                                              lat2 double precision, lng2 double precision)
returns int
language sql
immutable
set search_path = ''
as $$
  select round(2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))::int;
$$;

-- Where someone is: 'out', 'in' or 'break', with their open entry.
create or replace function private.clock_state(p_membership uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'state', case when exists (select 1 from public.time_breaks b where b.entry_id = e.id and b.ended_at is null)
                    then 'break' else 'in' end,
      'entry_id', e.id, 'clock_in_at', e.clock_in_at, 'location_id', e.location_id)
    from public.time_entries e where e.membership_id = p_membership and e.clock_out_at is null
  ), jsonb_build_object('state', 'out'));
$$;

-- The one place clock events are recorded (called by the QR and kiosk functions).
create or replace function private.clock_do(
  p_org uuid, p_location uuid, p_membership uuid, p_action text, p_method text,
  p_lat double precision, p_lng double precision, p_accuracy double precision
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.clock_settings;
  v_entry public.time_entries;
  v_shift public.shifts;
  v_distance int;
  v_outside boolean := false;
  v_user uuid;
  v_name text;
  v_place text;
  v_late int;
  v_breaks int;
  v_worked numeric;
begin
  if not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Clocking is not switched on for this business.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org and m.status = 'active')
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You do not work at this property.' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id
    where m.id = p_membership and rp.permission_key = 'time.clock'
  ) then
    raise exception 'Your role does not use clocking.' using errcode = 'P0001';
  end if;
  select * into v_settings from public.clock_settings where location_id = p_location and organisation_id = p_org;
  if v_settings.location_id is null or v_settings.method <> p_method then
    raise exception 'Clocking is set up differently at this property.' using errcode = 'P0001';
  end if;
  if p_lat is not null and p_lng is not null and v_settings.latitude is not null then
    v_distance := private.distance_m(p_lat, p_lng, v_settings.latitude, v_settings.longitude);
    v_outside := v_distance > v_settings.radius_m + least(coalesce(p_accuracy, 0), 500);
  end if;
  select coalesce(p.preferred_name, p.full_name, p.email) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = p_membership;
  select name into v_place from public.locations where id = p_location;
  select * into v_entry from public.time_entries where membership_id = p_membership and clock_out_at is null;

  perform set_config('fbhub.clocking', 'on', true);

  if p_action = 'in' then
    if v_entry.id is not null then
      raise exception 'You are already clocked in.' using errcode = 'P0001';
    end if;
    select s.* into v_shift from public.shifts s
    where s.membership_id = p_membership and s.location_id = p_location and s.status = 'published'
      and s.starts_at between now() - interval '4 hours' and now() + interval '4 hours'
      and not exists (select 1 from public.time_entries t where t.shift_id = s.id)
    order by abs(extract(epoch from s.starts_at - now()))
    limit 1;
    insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method,
      in_latitude, in_longitude, in_accuracy_m, in_distance_m, in_outside)
    values (p_org, p_location, p_membership, v_shift.id, now(), p_method,
      p_lat, p_lng, round(p_accuracy)::int, v_distance, v_outside)
    returning * into v_entry;
    v_late := case when v_shift.id is not null then floor(extract(epoch from now() - v_shift.starts_at) / 60)::int end;
    if v_late is not null and v_late > 5 then
      for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
        perform private.notify(p_org, v_user, 'time.late',
          format('%s clocked in %s minutes late at %s', coalesce(v_name, 'A team member'), v_late, v_place), '', '/rota/timesheets');
      end loop;
    end if;
    if v_outside then
      for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
        perform private.notify(p_org, v_user, 'time.outside',
          format('%s clocked in %s m away from %s', coalesce(v_name, 'A team member'), v_distance, v_place), '', '/rota/timesheets');
      end loop;
    end if;
  elsif p_action in ('break_start', 'break_end', 'out') then
    if v_entry.id is null then
      raise exception 'You are not clocked in.' using errcode = 'P0001';
    end if;
    if v_entry.location_id <> p_location then
      raise exception 'You are clocked in at another property.' using errcode = 'P0001';
    end if;
    if p_action = 'break_start' then
      if exists (select 1 from public.time_breaks where entry_id = v_entry.id and ended_at is null) then
        raise exception 'You are already on a break.' using errcode = 'P0001';
      end if;
      insert into public.time_breaks (organisation_id, entry_id, started_at) values (p_org, v_entry.id, now());
    elsif p_action = 'break_end' then
      update public.time_breaks set ended_at = now() where entry_id = v_entry.id and ended_at is null;
      if not found then
        raise exception 'You are not on a break.' using errcode = 'P0001';
      end if;
    else
      update public.time_breaks set ended_at = now() where entry_id = v_entry.id and ended_at is null;
      update public.time_entries set clock_out_at = now(), status = 'completed',
        out_latitude = p_lat, out_longitude = p_lng, out_accuracy_m = round(p_accuracy)::int,
        out_distance_m = v_distance, out_outside = v_outside
      where id = v_entry.id;
      select coalesce(sum(extract(epoch from b.ended_at - b.started_at)) / 60, 0)::int into v_breaks
        from public.time_breaks b where b.entry_id = v_entry.id;
      v_worked := extract(epoch from now() - v_entry.clock_in_at) / 3600.0;
      if v_worked > 6 and v_breaks < 20 then
        select * into v_shift from public.shifts where id = v_entry.shift_id;
        for v_user in select * from private.members_with_permission_in(p_org, 'time.manage', p_location, v_shift.department_id) loop
          perform private.notify(p_org, v_user, 'time.missed_break',
            format('%s worked %s hours with %s minutes of break at %s', coalesce(v_name, 'A team member'),
                   round(v_worked, 1), v_breaks, v_place), '', '/rota/timesheets');
        end loop;
      end if;
    end if;
  else
    raise exception 'Unknown clock action.' using errcode = 'P0001';
  end if;

  perform set_config('fbhub.clocking', 'off', true);
  return private.clock_state(p_membership)
    || jsonb_build_object('name', v_name, 'distance_m', v_distance, 'outside', v_outside);
end;
$$;

revoke all on function private.distance_m(double precision, double precision, double precision, double precision) from public;
revoke all on function private.clock_state(uuid) from public;
revoke all on function private.clock_do(uuid, uuid, uuid, text, text, double precision, double precision, double precision) from public;

-- QR clocking from the person's own phone ------------------------------------------
create or replace function public.clock_status(p_org uuid, p_location uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(p_org);
  v_settings public.clock_settings;
begin
  if v_me is null or not private.module_enabled(p_org, 'time_attendance') then
    return null;
  end if;
  select * into v_settings from public.clock_settings where location_id = p_location and organisation_id = p_org;
  return private.clock_state(v_me) || jsonb_build_object(
    'method', v_settings.method,
    'configured', v_settings.location_id is not null,
    'has_location', v_settings.latitude is not null,
    'has_pin', exists (select 1 from public.clock_pins where membership_id = v_me));
end;
$$;

create or replace function public.clock_resolve_qr(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('slug', o.slug, 'location_id', c.location_id, 'location', l.name)
  from public.clock_settings c
  join public.organisations o on o.id = c.organisation_id
  join public.locations l on l.id = c.location_id
  where c.qr_token = p_code and c.method = 'qr'
    and private.my_membership(c.organisation_id) is not null;
$$;

create or replace function public.clock_action(
  p_org uuid, p_location uuid, p_action text, p_code text,
  p_lat double precision, p_lng double precision, p_accuracy double precision
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(p_org);
begin
  if v_me is null then
    raise exception 'You are not a member of this business.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clock_settings c
                 where c.location_id = p_location and c.organisation_id = p_org and c.method = 'qr' and c.qr_token = p_code) then
    raise exception 'Scan the QR code at the property to clock in or out.' using errcode = 'P0001';
  end if;
  return private.clock_do(p_org, p_location, v_me, p_action, 'qr', p_lat, p_lng, p_accuracy);
end;
$$;

create or replace function public.set_clock_pin(p_org uuid, p_pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(p_org);
begin
  if v_me is null then
    raise exception 'You are not a member of this business.' using errcode = '42501';
  end if;
  if p_pin !~ '^\d{4,6}$' or p_pin ~ '^(\d)\1+$' or p_pin in ('1234', '12345', '123456', '0123', '4321') then
    raise exception 'Choose a PIN of 4 to 6 digits that is not easy to guess.' using errcode = 'P0001';
  end if;
  insert into public.clock_pins (membership_id, organisation_id, pin_hash)
  values (v_me, p_org, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
  on conflict (membership_id) do update
    set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, updated_at = now();
end;
$$;

-- Managers: new QR code, new tablet link ---------------------------------------------
create or replace function private.require_time_manager(p_location uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select organisation_id into v_org from public.locations where id = p_location;
  if v_org is null or not (private.module_member(v_org, 'time_attendance')
       and private.has_permission(v_org, 'time.manage')
       and private.can_access_location(v_org, p_location)) then
    raise exception 'You cannot set up clocking for this property.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function private.require_time_manager(uuid) from public;

create or replace function public.rotate_clock_qr(p_location uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_time_manager(p_location);
  v_token text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  insert into public.clock_settings (location_id, organisation_id, qr_token) values (p_location, v_org, v_token)
  on conflict (location_id) do update set qr_token = v_token, updated_at = now();
  return v_token;
end;
$$;

create or replace function public.create_kiosk_link(p_location uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_time_manager(p_location);
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_hash text := encode(extensions.digest(v_token, 'sha256'), 'hex');
begin
  insert into public.clock_settings (location_id, organisation_id, method, kiosk_token_hash, kiosk_created_at)
  values (p_location, v_org, 'kiosk', v_hash, now())
  on conflict (location_id) do update set kiosk_token_hash = v_hash, kiosk_created_at = now(), updated_at = now();
  return v_token;
end;
$$;

-- The tablet kiosk (no one is signed in on the tablet; it holds a secret link) ---------
create or replace function private.kiosk_settings(p_token text)
returns public.clock_settings
language sql
stable
security definer
set search_path = ''
as $$
  select c.* from public.clock_settings c
  where c.kiosk_token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and c.method = 'kiosk' and private.module_enabled(c.organisation_id, 'time_attendance');
$$;
revoke all on function private.kiosk_settings(text) from public;

create or replace function public.kiosk_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.clock_settings := private.kiosk_settings(p_token);
begin
  if v_settings.location_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'organisation', (select name from public.organisations where id = v_settings.organisation_id),
    'location', (select name from public.locations where id = v_settings.location_id),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'membership_id', m.id,
               -- First name and initial only: the tablet sits in a shared space.
               'name', split_part(coalesce(p.preferred_name, p.full_name, 'Team member'), ' ', 1)
                       || coalesce(' ' || nullif(left(split_part(coalesce(p.full_name, ''), ' ', 2), 1), '') || '.', ''),
               'state', private.clock_state(m.id) ->> 'state',
               'has_pin', exists (select 1 from public.clock_pins cp where cp.membership_id = m.id))
             order by coalesce(p.preferred_name, p.full_name))
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      where m.organisation_id = v_settings.organisation_id and m.status = 'active'
        and exists (select 1 from public.employee_assignments ea
                    where ea.membership_id = m.id and ea.location_id = v_settings.location_id)
        and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'time.clock')
    ), '[]'::jsonb));
end;
$$;

create or replace function public.kiosk_clock(
  p_token text, p_membership uuid, p_pin text, p_action text,
  p_lat double precision, p_lng double precision, p_accuracy double precision
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.clock_settings := private.kiosk_settings(p_token);
  v_pin public.clock_pins;
begin
  if v_settings.location_id is null then
    raise exception 'This tablet is no longer set up for clocking. Ask a manager.' using errcode = 'P0001';
  end if;
  select * into v_pin from public.clock_pins
    where membership_id = p_membership and organisation_id = v_settings.organisation_id;
  if v_pin.membership_id is null then
    raise exception 'Set your clock-in PIN in My shifts first.' using errcode = 'P0001';
  end if;
  if v_pin.locked_until is not null and v_pin.locked_until > now() then
    raise exception 'Too many wrong PINs. Try again in 15 minutes or ask a manager.' using errcode = 'P0001';
  end if;
  if v_pin.pin_hash <> extensions.crypt(coalesce(p_pin, ''), v_pin.pin_hash) then
    update public.clock_pins
      set failed_attempts = failed_attempts + 1,
          locked_until = case when failed_attempts + 1 >= 5 then now() + interval '15 minutes' end
      where membership_id = p_membership;
    -- Raised as a warning-free return so the failed attempt is kept (an exception would roll it back).
    return jsonb_build_object('error', 'wrong_pin');
  end if;
  update public.clock_pins set failed_attempts = 0, locked_until = null where membership_id = p_membership;
  return private.clock_do(v_settings.organisation_id, v_settings.location_id, p_membership, p_action, 'kiosk',
                          p_lat, p_lng, p_accuracy);
end;
$$;

-- Managers add a missing entry (for example, someone forgot to clock in).
create or replace function public.add_time_entry(
  p_membership uuid, p_location uuid, p_in timestamptz, p_out timestamptz, p_break_minutes int, p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_time_manager(p_location);
  v_id uuid;
begin
  if not private.can_manage_member(p_membership, 'time.manage')
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if p_out <= p_in or p_out - p_in > interval '24 hours' or p_out > now() then
    raise exception 'Check the start and finish times.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.membership_id = p_membership
             and tstzrange(t.clock_in_at, coalesce(t.clock_out_at, now())) && tstzrange(p_in, p_out)) then
    raise exception 'This overlaps time they already have.' using errcode = 'P0001';
  end if;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method,
    status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, p_location, p_membership, p_in, p_out, 'manager', 'completed',
    greatest(0, least(coalesce(p_break_minutes, 0), 600)), nullif(trim(coalesce(p_note, '')), ''),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.clock_status(uuid, uuid) from public, anon;
revoke all on function public.clock_resolve_qr(text) from public, anon;
revoke all on function public.clock_action(uuid, uuid, text, text, double precision, double precision, double precision) from public, anon;
revoke all on function public.set_clock_pin(uuid, text) from public, anon;
revoke all on function public.rotate_clock_qr(uuid) from public, anon;
revoke all on function public.create_kiosk_link(uuid) from public, anon;
revoke all on function public.add_time_entry(uuid, uuid, timestamptz, timestamptz, int, text) from public, anon;
revoke all on function public.kiosk_info(text) from public;
revoke all on function public.kiosk_clock(text, uuid, text, text, double precision, double precision, double precision) from public;
grant execute on function public.clock_status(uuid, uuid) to authenticated;
grant execute on function public.clock_resolve_qr(text) to authenticated;
grant execute on function public.clock_action(uuid, uuid, text, text, double precision, double precision, double precision) to authenticated;
grant execute on function public.set_clock_pin(uuid, text) to authenticated;
grant execute on function public.rotate_clock_qr(uuid) to authenticated;
grant execute on function public.create_kiosk_link(uuid) to authenticated;
grant execute on function public.add_time_entry(uuid, uuid, timestamptz, timestamptz, int, text) to authenticated;
-- Deliberately public: the tablet is not signed in. Both need the secret tablet link,
-- and clocking also needs the person's PIN (locked for 15 minutes after 5 wrong tries).
grant execute on function public.kiosk_info(text) to anon, authenticated;
grant execute on function public.kiosk_clock(text, uuid, text, text, double precision, double precision, double precision) to anon, authenticated;

-- Switch on for existing workspaces and recommend for all business types.
update public.business_templates
  set recommended_modules = array_append(recommended_modules, 'time_attendance')
  where not ('time_attendance' = any (recommended_modules));
insert into public.organisation_modules (organisation_id, module_key)
select o.id, 'time_attendance' from public.organisations o
on conflict do nothing;
