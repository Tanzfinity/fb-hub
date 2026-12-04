-- Bug fix: a QR clock-in without a location skipped the geofence.
-- clock_do only measures the distance when coordinates are sent, so leaving
-- them out left in_outside/out_outside false and the entry could be approved
-- automatically. Where the property has a location set, a QR entry with no
-- measured distance at either end now always goes to a manager to approve.
-- (Kiosk entries are made on the venue's own device and are unchanged.)

create or replace function private.auto_approvable(e public.time_entries)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tol int;
  v_has_location boolean;
  v_shift public.shifts;
  v_breaks int;
  v_worked int;
begin
  select case when cs.auto_approve then cs.auto_approve_minutes end, cs.latitude is not null
    into v_tol, v_has_location
    from public.clock_settings cs where cs.location_id = e.location_id;
  if v_tol is null or e.shift_id is null or e.clock_out_at is null or e.in_outside or e.out_outside then
    return false;
  end if;
  if v_has_location and e.method = 'qr' and (e.in_distance_m is null or e.out_distance_m is null) then
    return false;
  end if;
  select * into v_shift from public.shifts s where s.id = e.shift_id and s.status = 'published';
  if v_shift.id is null or v_shift.membership_id is distinct from e.membership_id then
    return false;
  end if;
  v_breaks := coalesce(e.break_minutes_override,
    (select coalesce(sum(round(extract(epoch from b.ended_at - b.started_at) / 60)), 0)::int
       from public.time_breaks b where b.entry_id = e.id and b.ended_at is not null));
  v_worked := round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int;
  return abs(extract(epoch from e.clock_in_at - v_shift.starts_at) / 60) <= v_tol
    and abs(extract(epoch from e.clock_out_at - v_shift.ends_at) / 60) <= v_tol
    and abs((v_worked - v_breaks)
            - (round(extract(epoch from v_shift.ends_at - v_shift.starts_at) / 60)::int - v_shift.break_minutes)) <= v_tol
    and (v_worked <= 360 or v_breaks >= 20);
end;
$$;
revoke all on function private.auto_approvable(public.time_entries) from public, anon, authenticated;
