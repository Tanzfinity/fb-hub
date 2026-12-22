-- Taventra Hub · Opening hours, time bands, blackouts and calendar events are the property's (22/12/2026).
-- Before: anyone with rota.manage at the property changed them, so one department's manager could
-- black out Christmas or move the opening hours for every department.
-- Now they are added, changed and removed by people who plan the whole property
-- (private.rota_property_locations(), the rule for budgets, forecasts and versions). Everyone at the
-- property still reads them.
-- Locking a week (rota_week_locks) is not changed: it needs rota.lock, which only owners,
-- administrators and general managers hold unless a business gives it to a role itself.
-- Previous definitions: 20261203155711_rota_planning_calendar.
-- Rollback: docs/rollback/2026-12-22-department-home-security-fixes.sql.

do $p$
declare
  t text;
  c_rule constant text := 'coalesce((organisation_id, location_id) in (select x.o, x.l from private.rota_property_locations() x(o, l)), false)';
begin
  foreach t in array array['rota_opening_hours', 'rota_time_bands', 'rota_events'] loop
    execute format('alter policy %I on public.%I with check (%s)', 'Rota managers add to ' || t, t, c_rule);
    execute format('alter policy %I on public.%I using (%s) with check (%s)', 'Rota managers change ' || t, t, c_rule, c_rule);
    execute format('alter policy %I on public.%I using (%s)', 'Rota managers remove from ' || t, t, c_rule);
  end loop;
end;
$p$;
