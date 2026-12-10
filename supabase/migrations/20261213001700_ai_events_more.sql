-- Taventra Hub · AI readiness sweep, task 5 (10/12/2026): business events for allergens, functions
-- and events, room inspections, PMS sync failures, expiring certificates and approved timesheets.
-- Design: docs/superpowers/specs/2026-12-10-ai-readiness-sweep-design.md §5.3.
--
--   allergen.dish_approved   allergen_dish_versions: inserted (an approved version)   recipe_id, version_no, allergen_count
--   event.confirmed          ev_events: confirmed_at is set      event_id, starts_at, guests, space_id
--   event.cancelled          ev_events: cancelled_at is set      event_id, starts_at
--   room.inspected           hk_room_events: inspected or sent back   room_id, passed
--   pms.sync_failed          private.pms_sync_alerts: inserted (once per failing connection)   connection_id
--   certificate.expiring     daily sweep, once per expiry date   certificate_id, expires_on   (personal)
--   timesheet.approved       time_entries: approved_at is set    entry_id, auto_approved      (personal)
--
-- Payloads hold ids, dates, counts and flags only. The two personal kinds name their subject
-- (subject_membership_id) and are read only by people who may see that record anyway.
-- certificates.expiry_event_sent_on: the day the sweep last told about this certificate; it tells
-- again only when the expiry date has moved on since (sent before the new 30-day window began).
-- No grant: members keep their column-level insert and update rights, which leave this column out.
-- pg_cron job certificate-expiry-sweep, daily at 03:23 UTC.
-- Read policy: extended, not copied (as 20261213001600). Each kind needs its module, and:
--   allergen.dish_approved: allergens.manage, .approve or .assign (dish versions are business-wide)
--   event.*: events.view, at a property I can access
--   room.inspected: housekeeping.view, at a property I can access, in my department (as the rooms)
--   pms.sync_failed: pms.view or pms.manage, at a property I can access
--   certificate.expiring: staff.view (as certificates)
--   timesheet.approved: time.manage, at a property I can access
-- Tests: supabase/tests/ai_readiness_test.sql (E14-E23).

-- Allergens -------------------------------------------------------------------------------------

create function private.allergen_dish_approved_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(new.organisation_id, 'allergen.dish_approved', 'allergen_dish_version', new.id,
    p_occurred_at => coalesce(new.approved_at, now()),
    p_payload => jsonb_build_object('recipe_id', new.recipe_id, 'version_no', new.version_no,
      'allergen_count', case when jsonb_typeof(new.allergens) = 'array' then jsonb_array_length(new.allergens) else 0 end));
  return null;
end;
$$;
revoke all on function private.allergen_dish_approved_event() from public, anon, authenticated;

create trigger allergen_dish_versions_approved_event after insert on public.allergen_dish_versions
  for each row execute function private.allergen_dish_approved_event();

-- Functions and events --------------------------------------------------------------------------

create function private.ev_event_status_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.confirmed_at is null and new.confirmed_at is not null then
    perform private.emit_business_event(new.organisation_id, 'event.confirmed', 'event', new.id,
      p_location_id => new.location_id, p_occurred_at => new.confirmed_at,
      p_payload => jsonb_build_object('event_id', new.id, 'starts_at', new.starts_at, 'guests', new.guests,
                                      'space_id', new.space_id));
  end if;
  if old.cancelled_at is null and new.cancelled_at is not null then
    perform private.emit_business_event(new.organisation_id, 'event.cancelled', 'event', new.id,
      p_location_id => new.location_id, p_occurred_at => new.cancelled_at,
      p_payload => jsonb_build_object('event_id', new.id, 'starts_at', new.starts_at));
  end if;
  return null;
end;
$$;
revoke all on function private.ev_event_status_events() from public, anon, authenticated;

create trigger ev_events_status_events after update of confirmed_at, cancelled_at on public.ev_events
  for each row execute function private.ev_event_status_events();

-- Housekeeping ----------------------------------------------------------------------------------

create function private.hk_room_inspected_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.hk_rooms;
begin
  select * into v_room from public.hk_rooms where id = new.room_id;
  perform private.emit_business_event(new.organisation_id, 'room.inspected', 'room', new.room_id,
    p_location_id => v_room.location_id, p_department_id => v_room.department_id,
    p_occurred_at => coalesce(new.at, now()),
    p_payload => jsonb_build_object('room_id', new.room_id, 'passed', new.kind = 'inspected'));
  return null;
end;
$$;
revoke all on function private.hk_room_inspected_event() from public, anon, authenticated;

create trigger hk_room_events_inspected_event after insert on public.hk_room_events
  for each row when (new.kind in ('inspected', 'sent_back'))
  execute function private.hk_room_inspected_event();

-- PMS -------------------------------------------------------------------------------------------

create function private.pms_sync_failed_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn public.pms_connections;
begin
  select * into v_conn from public.pms_connections where id = new.connection_id;
  if found then
    perform private.emit_business_event(v_conn.organisation_id, 'pms.sync_failed', 'pms_connection', v_conn.id,
      p_location_id => v_conn.location_id, p_occurred_at => coalesce(new.alerted_at, now()),
      p_payload => jsonb_build_object('connection_id', v_conn.id));
  end if;
  return null;
end;
$$;
revoke all on function private.pms_sync_failed_event() from public, anon, authenticated;

create trigger pms_sync_alerts_failed_event after insert on private.pms_sync_alerts
  for each row execute function private.pms_sync_failed_event();

-- Certificates: the expiry sweep ----------------------------------------------------------------

alter table public.certificates add column expiry_event_sent_on date;
comment on column public.certificates.expiry_event_sent_on is
  'The day private.certificate_expiry_sweep() last emitted certificate.expiring for this certificate.';

create function private.certificate_expiry_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    update public.certificates c set expiry_event_sent_on = current_date
    where c.expires_on is not null
      and c.expires_on between current_date and current_date + 30
      and (c.expiry_event_sent_on is null or c.expiry_event_sent_on < c.expires_on - 30)
    returning c.id, c.organisation_id, c.membership_id, c.expires_on
  loop
    perform private.emit_business_event(r.organisation_id, 'certificate.expiring', 'certificate', r.id,
      p_payload => jsonb_build_object('certificate_id', r.id, 'expires_on', r.expires_on),
      p_sensitivity => 'personal', p_subject_membership_id => r.membership_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.certificate_expiry_sweep() from public, anon, authenticated;

select cron.schedule('certificate-expiry-sweep', '23 3 * * *', 'select private.certificate_expiry_sweep()');

-- Time and attendance ---------------------------------------------------------------------------

create function private.time_entry_approved_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(new.organisation_id, 'timesheet.approved', 'time_entry', new.id,
    p_location_id => new.location_id, p_occurred_at => new.approved_at,
    p_payload => jsonb_build_object('entry_id', new.id, 'auto_approved', coalesce(new.auto_approved, false)),
    p_sensitivity => 'personal', p_subject_membership_id => new.membership_id);
  return null;
end;
$$;
revoke all on function private.time_entry_approved_event() from public, anon, authenticated;

create trigger time_entries_approved_event after update of approved_at on public.time_entries
  for each row when (old.approved_at is null and new.approved_at is not null)
  execute function private.time_entry_approved_event();

-- Business events: who can read the new kinds ---------------------------------------------------

do $$
declare
  v_qual text;
  v_prop constant text := $q$(organisation_id in (select private.rls_permission_orgs('locations.access_all'))
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))$q$;
  v_dept constant text := $q$(department_id is null
              or organisation_id in (select private.rls_all_department_orgs())
              or (organisation_id, location_id) in
                 (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                  where a.department_id is null)
              or (organisation_id, location_id, department_id) in
                 (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a))$q$;
begin
  select qual into v_qual from pg_policies
  where schemaname = 'public' and tablename = 'business_events' and policyname = 'business_events_read';
  if v_qual is null then
    raise exception 'ai_events_more: business_events_read policy not found';
  end if;
  execute 'drop policy business_events_read on public.business_events';
  execute format($p$
    create policy business_events_read on public.business_events for select to authenticated
    using ((%1$s)
      or (sensitivity <> 'restricted'
          and organisation_id in (select private.rls_member_orgs())
          and ((kind = 'allergen.dish_approved'
                and organisation_id in (select private.rls_module_orgs('allergens'))
                and (organisation_id in (select private.rls_permission_orgs('allergens.manage'))
                     or organisation_id in (select private.rls_permission_orgs('allergens.approve'))
                     or organisation_id in (select private.rls_permission_orgs('allergens.assign'))))
               or (kind in ('event.confirmed', 'event.cancelled')
                   and organisation_id in (select private.rls_module_orgs('events'))
                   and organisation_id in (select private.rls_permission_orgs('events.view'))
                   and %2$s)
               or (kind = 'room.inspected'
                   and organisation_id in (select private.rls_module_orgs('housekeeping'))
                   and organisation_id in (select private.rls_permission_orgs('housekeeping.view'))
                   and %2$s
                   and %3$s)
               or (kind = 'pms.sync_failed'
                   and organisation_id in (select private.rls_module_orgs('pms'))
                   and (organisation_id in (select private.rls_permission_orgs('pms.view'))
                        or organisation_id in (select private.rls_permission_orgs('pms.manage')))
                   and %2$s)
               or (kind = 'certificate.expiring'
                   and organisation_id in (select private.rls_module_orgs('staff'))
                   and organisation_id in (select private.rls_permission_orgs('staff.view')))
               or (kind = 'timesheet.approved'
                   and organisation_id in (select private.rls_module_orgs('time_attendance'))
                   and organisation_id in (select private.rls_permission_orgs('time.manage'))
                   and %2$s))))
  $p$, v_qual, v_prop, v_dept);
end;
$$;
