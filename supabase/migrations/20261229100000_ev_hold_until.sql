-- Taventra Hub · Events calendar 1/2: how long a provisional booking is held.
-- Plan: docs/superpowers/plans/2026-12-25-events-calendar.md. Tests: supabase/tests/events_calendar_test.sql.
--  * ev_events.hold_until: the London day by which a manager confirms or releases the booking.
--    It never releases a room by itself, is cleared when the booking stops being
--    provisional, and never falls after the event (moving the event earlier brings it forward).
--  * ev_set_hold (events.manage at the property): sets or clears it.

alter table public.ev_events add column hold_until date;
comment on column public.ev_events.hold_until is
  'Provisional bookings only: the day by which a manager confirms or releases the booking. Reminds; never releases.';

create or replace function private.ev_keep_hold()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.hold_until := case when new.status = 'provisional'
    then least(new.hold_until, (new.starts_at at time zone 'Europe/London')::date) end;
  return new;
end;
$$;
revoke all on function private.ev_keep_hold() from public;

create trigger ev_events_clear_hold before insert or update on public.ev_events
  for each row when (new.hold_until is not null)
  execute function private.ev_keep_hold();

drop trigger ev_events_audit on public.ev_events;
create trigger ev_events_audit after insert or update of location_id, space_id, title, event_type, status,
  starts_at, ends_at, guests, final_guests, final_numbers_due, coordinator_id, sheet_version, cancelled_reason, hold_until
  on public.ev_events
  for each row execute function private.audit_row_change('organisation_id');

create or replace function public.ev_set_hold(p_organisation_id uuid, p_event_id uuid, p_hold_until date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status <> 'provisional' then
    raise exception 'Only a provisional booking can be held.' using errcode = 'P0001';
  end if;
  if p_hold_until < private.org_today(p_organisation_id) then
    raise exception 'Choose today or a later date.' using errcode = 'P0001';
  end if;
  if p_hold_until > (e.starts_at at time zone 'Europe/London')::date then
    raise exception 'The hold must end by the day of the event.' using errcode = 'P0001';
  end if;
  update public.ev_events set hold_until = p_hold_until, updated_at = now() where id = e.id;
end;
$$;
revoke all on function public.ev_set_hold(uuid, uuid, date) from public, anon;
grant execute on function public.ev_set_hold(uuid, uuid, date) to authenticated;
