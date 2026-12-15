-- Taventra Hub · Spa & Wellness v0 (2/2 of Task 2): booking, clash and rota checks, status,
-- consent. Design: docs/superpowers/specs/2026-12-15-spa-wellness-design.md §4 and §6.
--
--  * A booking made here is refused when it overlaps a live appointment (booked or checked
--    in) in the same room or for the same therapist, when the therapist has published
--    shifts that London day and none covers it, or when they are on approved leave that
--    day. With no published shift that day the rota is not in use for them and nothing is
--    refused on that ground.
--  * Bookings from an outside system are never refused (private.spa_store_appointment);
--    private.spa_refresh_clash marks every live overlap clash = true, and a manual future
--    booking that lost its therapist (person removed) too.
--  * Imported bookings change only through the import, apart from checking in, completing
--    and no-show on the day; cancelling comes from the booking system.
-- Tests: supabase/tests/spa_test.sql (S5–S12).

create or replace function private.spa_can_at(p_org uuid, p_location uuid, p_department uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_org is not null and p_location is not null
    and private.module_member(p_org, 'spa')
    and private.has_permission(p_org, p_perm)
    and private.can_access_location(p_org, p_location)
    and private.can_access_department(p_org, p_location, p_department);
$$;
revoke all on function private.spa_can_at(uuid, uuid, uuid, text) from public;

-- The appointment, if the caller holds one of p_perms where it is; otherwise 42501.
create or replace function private.require_spa_appt(p_org uuid, p_appt uuid, p_perms text[])
returns public.spa_appointments
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  select * into a from public.spa_appointments x where x.id = p_appt and x.organisation_id = p_org;
  if a.id is null or not exists (select 1 from unnest(p_perms) p
                                 where private.spa_can_at(p_org, a.location_id, a.department_id, p)) then
    raise exception 'You cannot change this appointment.' using errcode = '42501';
  end if;
  return a;
end;
$$;
revoke all on function private.require_spa_appt(uuid, uuid, text[]) from public;

create or replace function private.spa_when(p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(p_at at time zone 'Europe/London', 'DD/MM/YYYY HH24:MI');
$$;
revoke all on function private.spa_when(timestamptz) from public;

create or replace function private.spa_refresh_clash(p_location uuid, p_from timestamptz, p_to timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.spa_appointments a
  set clash = v.should, updated_at = now()
  from (
    select x.id,
           x.status in ('booked', 'checked_in') and (
             (x.source = 'manual' and x.therapist_id is null and x.ends_at > now())
             or exists (
               select 1 from public.spa_appointments b
               where b.location_id = x.location_id and b.id <> x.id
                 and b.status in ('booked', 'checked_in')
                 and b.starts_at < x.ends_at and b.ends_at > x.starts_at
                 and ((x.room_id is not null and b.room_id = x.room_id)
                      or (x.therapist_id is not null and b.therapist_id = x.therapist_id)))) as should
    from public.spa_appointments x
    where x.location_id = p_location and x.starts_at < p_to and x.ends_at > p_from
  ) v
  where a.id = v.id and a.clash is distinct from v.should;
end;
$$;
revoke all on function private.spa_refresh_clash(uuid, timestamptz, timestamptz) from public;

-- A person removed from the business: their future manual bookings keep the row, lose the
-- therapist (foreign key) and are marked for someone to rebook.
create or replace function private.spa_therapist_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source = 'manual' and new.status in ('booked', 'checked_in') and new.ends_at > now() then
    new.clash := true;
  end if;
  return new;
end;
$$;
revoke all on function private.spa_therapist_removed() from public;
create trigger spa_appointments_therapist_removed
  before update of therapist_id on public.spa_appointments
  for each row when (old.therapist_id is not null and new.therapist_id is null)
  execute function private.spa_therapist_removed();

-- The checks for a booking made in Taventra (p_except: the appointment being moved).
create or replace function private.spa_check_slot(p_org uuid, p_location uuid, p_except uuid, p_therapist uuid,
  p_room uuid, p_starts timestamptz, p_ends timestamptz)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date := (p_starts at time zone 'Europe/London')::date;
begin
  if exists (
    select 1 from public.spa_appointments b
    where b.location_id = p_location and b.id is distinct from p_except
      and b.status in ('booked', 'checked_in')
      and b.starts_at < p_ends and b.ends_at > p_starts
      and ((p_room is not null and b.room_id = p_room) or (p_therapist is not null and b.therapist_id = p_therapist))) then
    raise exception 'That clashes with another booking.' using errcode = '23P01';
  end if;
  if p_therapist is null then
    return;
  end if;
  if exists (select 1 from public.leave_requests l
             where l.organisation_id = p_org and l.membership_id = p_therapist and l.status = 'approved'
               and v_day between l.starts_on and l.ends_on) then
    raise exception 'They are on leave that day.' using errcode = '22023';
  end if;
  if exists (select 1 from public.shifts s
             where s.organisation_id = p_org and s.membership_id = p_therapist and s.status = 'published'
               and (s.starts_at at time zone 'Europe/London')::date = v_day)
     and not exists (select 1 from public.shifts s
                     where s.organisation_id = p_org and s.membership_id = p_therapist and s.status = 'published'
                       and s.starts_at <= p_starts and s.ends_at >= p_ends) then
    raise exception 'Outside their shift.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.spa_check_slot(uuid, uuid, uuid, uuid, uuid, timestamptz, timestamptz) from public;

-- Stores an appointment without refusing it (imports) or after the checks (manual).
create or replace function private.spa_store_appointment(p_org uuid, p_location uuid, p_treatment uuid,
  p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_guest_name text, p_stay_ref text,
  p_source text, p_connection uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id, room_id,
    starts_at, ends_at, guest_name, guest_stay_ref, source, connection_id, created_by)
  values (p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org),
          p_treatment, p_therapist, p_room, p_starts, p_ends, nullif(btrim(p_guest_name), ''),
          nullif(btrim(p_stay_ref), ''), p_source, p_connection, (select auth.uid()))
  returning id into v_id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, to_value, actor_id)
  values (p_org, v_id, case when p_source = 'integration' then 'imported' else 'created' end,
          private.spa_when(p_starts), (select auth.uid()));
  perform private.spa_refresh_clash(p_location, p_starts, p_ends);
  return v_id;
end;
$$;
revoke all on function private.spa_store_appointment(uuid, uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, text,
  text, uuid) from public;

create or replace function private.spa_apply_status(p_appt uuid, p_status text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  select * into a from public.spa_appointments where id = p_appt for update;
  if a.id is null then
    raise exception 'Appointment not found.' using errcode = 'P0002';
  end if;
  if a.status = p_status then
    return;
  end if;
  if not ((a.status = 'booked' and p_status in ('checked_in', 'cancelled', 'no_show'))
          or (a.status = 'checked_in' and p_status in ('completed', 'cancelled'))) then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  update public.spa_appointments set status = p_status, updated_at = now() where id = p_appt;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, from_value, to_value, actor_id)
  values (a.organisation_id, p_appt, 'status', a.status, p_status, p_actor);
  perform private.spa_refresh_clash(a.location_id, a.starts_at, a.ends_at);
end;
$$;
revoke all on function private.spa_apply_status(uuid, text, uuid) from public;

-- Treatment at the property, therapist who does it, room at the property (manual bookings).
create or replace function private.spa_check_booking_parts(p_org uuid, p_location uuid, p_treatment uuid,
  p_therapist uuid, p_room uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_minutes integer;
begin
  select t.minutes into v_minutes from public.spa_treatments t
  where t.id = p_treatment and t.organisation_id = p_org and t.location_id = p_location and t.archived_at is null;
  if v_minutes is null then
    raise exception 'Choose a treatment.' using errcode = '22023';
  end if;
  if p_therapist is null then
    raise exception 'Choose a therapist.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.spa_therapist_treatments l
                 join public.memberships m on m.id = l.membership_id and m.status = 'active'
                 where l.membership_id = p_therapist and l.treatment_id = p_treatment and l.organisation_id = p_org) then
    raise exception 'They do not do this treatment.' using errcode = '22023';
  end if;
  if p_room is null or not exists (select 1 from public.spa_rooms r where r.id = p_room and r.organisation_id = p_org
                                   and r.location_id = p_location and r.archived_at is null) then
    raise exception 'Choose a room.' using errcode = '22023';
  end if;
  return v_minutes;
end;
$$;
revoke all on function private.spa_check_booking_parts(uuid, uuid, uuid, uuid, uuid) from public;

create or replace function public.spa_book(p_org uuid, p_location uuid, p_treatment uuid, p_therapist uuid,
  p_room uuid, p_starts_at timestamptz, p_guest_name text, p_guest_stay_ref text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_minutes integer;
  v_ends timestamptz;
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  v_minutes := private.spa_check_booking_parts(p_org, p_location, p_treatment, p_therapist, p_room);
  if p_starts_at is null then
    raise exception 'Choose a start time.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_guest_name, ''))) not between 1 and 80 then
    raise exception 'Give the guest''s name (up to 80 characters).' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_guest_stay_ref, ''))) > 20 then
    raise exception 'The room number or stay reference is up to 20 characters.' using errcode = '22023';
  end if;
  v_ends := p_starts_at + make_interval(mins => v_minutes);
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));
  perform private.spa_check_slot(p_org, p_location, null, p_therapist, p_room, p_starts_at, v_ends);
  return private.spa_store_appointment(p_org, p_location, p_treatment, p_therapist, p_room, p_starts_at, v_ends,
    p_guest_name, p_guest_stay_ref, 'manual', null);
end;
$$;

create or replace function public.spa_move(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid,
  p_starts_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
  v_ends timestamptz;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.book']);
  if a.source <> 'manual' then
    raise exception 'Bookings from the booking system are changed there.' using errcode = '55000';
  end if;
  if a.status not in ('booked', 'checked_in') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  perform private.spa_check_booking_parts(p_org, a.location_id, a.treatment_id, p_therapist, p_room);
  if p_starts_at is null then
    raise exception 'Choose a start time.' using errcode = '22023';
  end if;
  v_ends := p_starts_at + (a.ends_at - a.starts_at);
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || a.location_id::text, 0));
  perform private.spa_check_slot(p_org, a.location_id, a.id, p_therapist, p_room, p_starts_at, v_ends);
  update public.spa_appointments set therapist_id = p_therapist, room_id = p_room, starts_at = p_starts_at,
    ends_at = v_ends, updated_at = now()
  where id = a.id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, from_value, to_value, actor_id)
  values (p_org, a.id, 'moved', private.spa_when(a.starts_at), private.spa_when(p_starts_at), (select auth.uid()));
  perform private.spa_refresh_clash(a.location_id, least(a.starts_at, p_starts_at), greatest(a.ends_at, v_ends));
end;
$$;

create or replace function public.spa_set_status(p_org uuid, p_appointment uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.book']);
  if coalesce(p_status, '') not in ('booked', 'checked_in', 'completed', 'cancelled', 'no_show') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  if a.source = 'integration' and p_status not in ('checked_in', 'completed', 'no_show') then
    raise exception 'Bookings from the booking system are changed there.' using errcode = '55000';
  end if;
  perform private.spa_apply_status(a.id, p_status, (select auth.uid()));
end;
$$;

create or replace function public.spa_record_consent(p_org uuid, p_appointment uuid, p_given boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
  v_form uuid;
  v_id uuid;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.book']);
  if p_given is null then
    raise exception 'Say whether the guest gave consent.' using errcode = '22023';
  end if;
  select f.id into v_form from public.spa_consent_form_versions f
  where f.location_id = a.location_id and f.organisation_id = p_org order by f.version desc limit 1;
  if v_form is null then
    raise exception 'Publish a consent form first.' using errcode = '55000';
  end if;
  insert into public.spa_consents (organisation_id, appointment_id, form_version_id, given, recorded_by)
  values (p_org, a.id, v_form, p_given, (select auth.uid()))
  returning id into v_id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, to_value, actor_id)
  values (p_org, a.id, 'consent', case when p_given then 'given' else 'withdrawn' end, (select auth.uid()));
  return v_id;
end;
$$;

-- Status only, never answers: not_needed, not_started (entered and decided come with the
-- protected store, Task 3).
create or replace function public.spa_consult_status(p_org uuid, p_appointment uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.view', 'spa.book', 'spa.manage', 'spa.consult']);
  if a.treatment_id is null or not exists (select 1 from public.spa_treatments t
                                           where t.id = a.treatment_id and t.needs_consultation) then
    return 'not_needed';
  end if;
  return 'not_started';
end;
$$;

do $g$
declare
  f text;
begin
  foreach f in array array[
    'public.spa_book(uuid, uuid, uuid, uuid, uuid, timestamptz, text, text)',
    'public.spa_move(uuid, uuid, uuid, uuid, timestamptz)',
    'public.spa_set_status(uuid, uuid, text)',
    'public.spa_record_consent(uuid, uuid, boolean)',
    'public.spa_consult_status(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$g$;
