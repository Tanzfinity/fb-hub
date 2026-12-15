-- Taventra Hub · Spa & Wellness v0 (Task 4): bookings imported from an outside booking system.
--  * public.spa_import(org, connection, property, rows) takes an allow-list only: external id,
--    date, start, minutes, treatment code, status, and optionally therapist and room references.
--    Every other key is dropped before anything is stored (defence in depth: the app's
--    toImportRows drops them too), so a provider's notes, health or contact fields never reach
--    a table, integration_external_refs or the event log.
--  * Each row is linked through integration_external_refs (entity_type 'spa_appointment'), so
--    nothing is imported twice. A changed time, treatment or status updates the booking and
--    logs an event. Imports are never refused for clashes: they are marked instead (Task 2).
--  * Treatment codes match spa_treatments.external_code (trimmed, any case). An unknown code
--    still imports, with unmapped_code set ("needs mapping"). The room reference matches a room
--    name at the property; the therapist reference matches exactly one active therapist's name.
--    Anything that does not match stays empty for staff to assign (spa_assign_import).
-- Tests: supabase/tests/spa_test.sql (I1–I4).

alter table public.spa_appointments
  add column unmapped_code text check (unmapped_code is null or char_length(unmapped_code) between 1 and 40);

-- The allowed part of one provider row, or null when it is not a usable booking.
create or replace function private.spa_import_row(p_row jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  r jsonb;
begin
  if p_row is null or jsonb_typeof(p_row) <> 'object' then
    return null;
  end if;
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into r
  from jsonb_each(p_row) e
  where e.key in ('externalId', 'date', 'start', 'minutes', 'treatmentCode', 'status', 'therapistRef', 'roomRef')
    and jsonb_typeof(e.value) in ('string', 'number');
  if coalesce(char_length(r ->> 'externalId'), 0) not between 1 and 200
     or coalesce(r ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or coalesce(r ->> 'start', '') !~ '^([01]\d|2[0-3]):[0-5]\d$'
     or coalesce(r ->> 'minutes', '') !~ '^\d{1,3}$'
     or (r ->> 'minutes')::int not between 5 and 480
     or coalesce(r ->> 'status', '') not in ('booked', 'checked_in', 'completed', 'cancelled', 'no_show')
     or char_length(coalesce(r ->> 'treatmentCode', '')) > 40
     or char_length(coalesce(r ->> 'therapistRef', '')) > 80
     or char_length(coalesce(r ->> 'roomRef', '')) > 80 then
    return null;
  end if;
  begin
    perform (r ->> 'date')::date;
  exception when others then
    return null;
  end;
  return r;
end;
$$;
revoke all on function private.spa_import_row(jsonb) from public;

create or replace function public.spa_import(p_org uuid, p_connection uuid, p_location uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  r jsonb;
  a public.spa_appointments;
  v_id uuid;
  v_starts timestamptz;
  v_ends timestamptz;
  v_code text;
  v_treatment uuid;
  v_room uuid;
  v_therapist uuid;
  v_provider text;
  v_changed boolean;
  v_ids uuid[] := '{}';
  n_created integer := 0;
  n_updated integer := 0;
  n_unmapped integer := 0;
  n_skipped integer := 0;
begin
  if not (coalesce(private.spa_can(p_org, p_location, 'spa.manage'), false)
          and private.has_permission(p_org, 'integrations.manage')) then
    raise exception 'You cannot import spa bookings.' using errcode = '42501';
  end if;
  select c.provider into v_provider from public.integration_connections c
  where c.id = p_connection and c.organisation_id = p_org and c.kind = 'spa_booking'
    and (c.location_id is null or c.location_id = p_location);
  if v_provider is null then
    raise exception 'Choose a spa booking connection.' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'Import up to 500 bookings at a time.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));

  for v_row in select x from jsonb_array_elements(p_rows) x loop
    r := private.spa_import_row(v_row);
    if r is null then
      n_skipped := n_skipped + 1;
      continue;
    end if;
    v_starts := ((r ->> 'date') || ' ' || (r ->> 'start'))::timestamp at time zone 'Europe/London';
    v_ends := v_starts + make_interval(mins => (r ->> 'minutes')::int);
    v_code := nullif(btrim(coalesce(r ->> 'treatmentCode', '')), '');
    select t.id into v_treatment from public.spa_treatments t
    where t.location_id = p_location and t.organisation_id = p_org and t.archived_at is null
      and v_code is not null and upper(btrim(t.external_code)) = upper(v_code);
    if v_treatment is null then
      n_unmapped := n_unmapped + 1;
    end if;
    select rm.id into v_room from public.spa_rooms rm
    where rm.location_id = p_location and rm.organisation_id = p_org and rm.archived_at is null
      and lower(btrim(rm.name)) = lower(btrim(r ->> 'roomRef'))
    limit 1;
    select min(m.id::text)::uuid into v_therapist
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where m.organisation_id = p_org and m.status = 'active'
      and lower(btrim(p.full_name)) = lower(btrim(r ->> 'therapistRef'))
      and exists (select 1 from public.spa_therapist_treatments l where l.membership_id = m.id)
    having count(*) = 1;

    select a2.* into a from public.integration_external_refs x
    join public.spa_appointments a2 on a2.id = x.entity_id and a2.organisation_id = p_org
    where x.connection_id = p_connection and x.external_type = 'spa_booking' and x.external_id = r ->> 'externalId';

    if a.id is null then
      v_id := private.spa_store_appointment(p_org, p_location, v_treatment, v_therapist, v_room, v_starts, v_ends,
                                            null, null, 'integration', p_connection);
      update public.spa_appointments
      set unmapped_code = case when v_treatment is null then coalesce(v_code, '?') end,
          status = r ->> 'status'
      where id = v_id;
      if r ->> 'status' in ('cancelled', 'no_show') then
        perform private.spa_refresh_clash(p_location, v_starts, v_ends);
      end if;
      insert into public.integration_external_refs (organisation_id, connection_id, provider, external_type,
                                                    external_id, entity_type, entity_id)
      values (p_org, p_connection, v_provider, 'spa_booking', r ->> 'externalId', 'spa_appointment', v_id)
      on conflict (connection_id, external_type, external_id)
        do update set entity_id = excluded.entity_id, last_seen_at = now();
      n_created := n_created + 1;
      v_ids := v_ids || v_id;
      continue;
    end if;

    v_changed := false;
    if a.starts_at <> v_starts or a.ends_at <> v_ends
       or a.treatment_id is distinct from v_treatment
       or a.unmapped_code is distinct from (case when v_treatment is null then coalesce(v_code, '?') end)
       or (v_room is not null and a.room_id is distinct from v_room)
       or (v_therapist is not null and a.therapist_id is distinct from v_therapist) then
      update public.spa_appointments
      set starts_at = v_starts, ends_at = v_ends, treatment_id = v_treatment,
          unmapped_code = case when v_treatment is null then coalesce(v_code, '?') end,
          room_id = coalesce(v_room, room_id), therapist_id = coalesce(v_therapist, therapist_id),
          updated_at = now()
      where id = a.id;
      insert into public.spa_appointment_events (organisation_id, appointment_id, kind, from_value, to_value, actor_id)
      values (p_org, a.id, 'import_update', private.spa_when(a.starts_at), private.spa_when(v_starts), (select auth.uid()));
      v_changed := true;
    end if;
    if a.status <> r ->> 'status' then
      update public.spa_appointments set status = r ->> 'status', updated_at = now() where id = a.id;
      insert into public.spa_appointment_events (organisation_id, appointment_id, kind, from_value, to_value, actor_id)
      values (p_org, a.id, 'status', a.status, r ->> 'status', (select auth.uid()));
      v_changed := true;
    end if;
    if v_changed then
      perform private.spa_refresh_clash(p_location, least(a.starts_at, v_starts), greatest(a.ends_at, v_ends));
      n_updated := n_updated + 1;
    end if;
    update public.integration_external_refs set last_seen_at = now()
    where connection_id = p_connection and external_type = 'spa_booking' and external_id = r ->> 'externalId';
    v_ids := v_ids || a.id;
  end loop;

  return jsonb_build_object(
    'created', n_created, 'updated', n_updated, 'unmapped', n_unmapped, 'skipped', n_skipped,
    'clashes', (select count(*) from public.spa_appointments x where x.id = any (v_ids) and x.clash));
end;
$$;

-- Staff fill a therapist or room the booking system did not send; never overwrite one.
create or replace function public.spa_assign_import(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.book']);
  if a.source <> 'integration' then
    raise exception 'Change this booking from the diary.' using errcode = '55000';
  end if;
  if p_therapist is null and p_room is null then
    raise exception 'Choose a therapist or a room.' using errcode = '22023';
  end if;
  if (p_therapist is not null and a.therapist_id is not null) or (p_room is not null and a.room_id is not null) then
    raise exception 'That is already set; the booking system changes it.' using errcode = '55000';
  end if;
  if p_room is not null and not exists (select 1 from public.spa_rooms r where r.id = p_room and r.organisation_id = p_org
                                        and r.location_id = a.location_id and r.archived_at is null) then
    raise exception 'Choose a room.' using errcode = '22023';
  end if;
  if p_therapist is not null and not exists (select 1 from public.memberships m
                                             where m.id = p_therapist and m.organisation_id = p_org and m.status = 'active') then
    raise exception 'Choose a therapist.' using errcode = '22023';
  end if;
  update public.spa_appointments
  set therapist_id = coalesce(p_therapist, therapist_id), room_id = coalesce(p_room, room_id), updated_at = now()
  where id = a.id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, actor_id)
  values (p_org, a.id, 'assigned', (select auth.uid()));
  perform private.spa_refresh_clash(a.location_id, a.starts_at, a.ends_at);
end;
$$;

do $g$
declare
  f text;
begin
  foreach f in array array[
    'public.spa_import(uuid, uuid, uuid, jsonb)',
    'public.spa_assign_import(uuid, uuid, uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$g$;
