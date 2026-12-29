-- Taventra Hub · Timesheets from the rota are made once, also when two managers press at the same moment (29/12/2026).
-- Both read "no time yet" before either had saved, so a shift got its hours twice and both were paid. The people of
-- the shifts sent are now held first, as adding and correcting time already do, and only then is it worked out what is
-- missing. Always in the same order, so two managers wait for each other and never block each other.
-- Test: scripts/db-local/races.sh (R30, R31). Rollback: docs/rollback/2026-12-29-launch-review.sql.
create or replace function public.create_timesheets_from_shifts(p_location uuid, p_week date, p_shift_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_count integer := 0;
  v_person uuid;
  r record;
begin
  if coalesce(array_length(p_shift_ids, 1), 0) > 500 then
    raise exception 'Choose up to 500 shifts at a time.' using errcode = 'P0001';
  end if;
  for v_person in
    select distinct s.membership_id from public.shifts s
    where s.id = any (p_shift_ids) and s.organisation_id = v_org and s.location_id = p_location and s.membership_id is not null
    order by 1
  loop
    -- The same key as private.time_no_overlap().
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('time:' || v_person::text, 0));
  end loop;
  for r in
    select c.* from public.rota_timesheet_candidates(p_location, p_week) c
    where c.state = 'create' and c.shift_id = any (p_shift_ids)
  loop
    insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at,
      clock_out_at, method, status, break_minutes_override, manager_note, edited_by, edited_at)
    values (v_org, p_location, r.membership_id, r.shift_id, r.starts_at, r.ends_at, 'manager', 'completed',
      r.break_minutes, 'From the published rota', (select auth.uid()), now());
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;
