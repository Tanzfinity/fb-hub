-- F&B Hub · Phase 5c · Readings and cleaning sign-offs recorded without a connection.
--
-- The app keeps entries made offline on the device and sends them when the connection
-- returns, with the time they were made. As for checklist answers (Phase 3), the server
-- accepts that time if it is no more than 5 minutes ahead and no more than 72 hours old;
-- otherwise the entry is refused. Who made it is still the signed-in person.
-- A sign-off sent later counts for the day it was made: late only if that day was
-- after the period ended.

grant insert (recorded_at) on public.fs_temperature_logs to authenticated;
grant insert (signed_at) on public.fs_cleaning_signoffs to authenticated;

create or replace function private.fs_device_time(p_at timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_at is null then
    return now();
  end if;
  if p_at > now() + interval '5 minutes' then
    raise exception 'This device''s clock is ahead. Check the date and time, then try again.' using errcode = 'P0001';
  end if;
  if p_at < now() - interval '72 hours' then
    raise exception 'Entries more than 72 hours old cannot be added.' using errcode = 'P0001';
  end if;
  return least(p_at, now());
end;
$$;
revoke all on function private.fs_device_time(timestamptz) from public;

create or replace function private.fs_temperature_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.fs_equipment;
  v_range text;
begin
  select * into e from public.fs_equipment
  where id = new.equipment_id and organisation_id = new.organisation_id;
  if e.id is null or e.archived_at is not null then
    raise exception 'That equipment is not in use.' using errcode = 'P0001';
  end if;
  new.location_id := e.location_id;
  new.min_c := e.min_c;
  new.max_c := e.max_c;
  new.in_range := (e.min_c is null or new.reading_c >= e.min_c) and (e.max_c is null or new.reading_c <= e.max_c);
  new.recorded_by := (select auth.uid());
  new.recorded_at := private.fs_device_time(new.recorded_at);
  new.corrective_action_id := null;
  new.note := nullif(btrim(new.note), '');
  new.action_taken := nullif(btrim(new.action_taken), '');
  if not new.in_range then
    v_range := case
      when e.min_c is not null and e.max_c is not null then format('%s°C to %s°C', e.min_c, e.max_c)
      when e.max_c is not null then format('%s°C or below', e.max_c)
      else format('%s°C or above', e.min_c) end;
    new.corrective_action_id := private.fs_open_action(new.organisation_id, e.location_id, 'temperature', new.id,
      format('%s: %s°C (limit %s)', e.name, new.reading_c, v_range),
      concat_ws(' ', 'Equipment temperature outside its limits.',
                case when new.action_taken is not null then 'Action taken: ' || new.action_taken end,
                new.note));
  end if;
  return new;
end;
$$;

create or replace function private.fs_signoff_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.fs_cleaning_tasks;
  v_today date;
  v_day date;
  v_end date;
begin
  select * into t from public.fs_cleaning_tasks
  where id = new.task_id and organisation_id = new.organisation_id;
  if t.id is null or t.archived_at is not null then
    raise exception 'That cleaning task is no longer in use.' using errcode = 'P0001';
  end if;
  new.signed_at := private.fs_device_time(new.signed_at);
  v_today := private.org_today(new.organisation_id);
  -- The day the sign-off was made, in the organisation's time zone.
  select (new.signed_at at time zone coalesce(o.timezone, 'Europe/London'))::date into v_day
  from public.organisations o where o.id = new.organisation_id;
  if new.period_start is null then
    new.period_start := private.fs_period_start(t.frequency, v_day);
  end if;
  if new.period_start <> private.fs_period_start(t.frequency, new.period_start) then
    raise exception 'That date does not match the cleaning schedule.' using errcode = 'P0001';
  end if;
  v_end := private.fs_period_end(t.frequency, new.period_start);
  if new.period_start > v_day or v_end < private.fs_period_start(t.frequency, t.starts_on)
     or v_end < v_today - 7 then
    raise exception 'That cleaning can no longer be signed off.' using errcode = 'P0001';
  end if;
  new.location_id := t.location_id;
  new.late := v_end < v_day;
  new.note := nullif(btrim(new.note), '');
  if new.late and new.note is null then
    raise exception 'Add a note to explain the late sign-off.' using errcode = 'P0001';
  end if;
  new.signed_by := (select auth.uid());
  return new;
end;
$$;
