-- Taventra Hub · Labour report: say when a budget or forecast is not the person's to see.
-- Previous definition: 20261204031426_p6c_reports.
-- report_labour() runs as the person, so budgets and forecasts now come back empty for someone who
-- plans one department (20261222210030). `property_totals` says whether the person may see them, so
-- the page can tell "you cannot see this" from "nobody set one". Nothing else changes.
do $patch$
declare
  v_def text := pg_get_functiondef('public.report_labour(uuid, date, date, uuid)'::regprocedure);
  v_old constant text := '''forecast_days'', coalesce(fc.days, 0)';
  v_new constant text := '''forecast_days'', coalesce(fc.days, 0),
             ''property_totals'', (p_org, l.id) in (select w.organisation_id, w.location_id from private.rota_property_locations() w)';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'report_labour(): expected text not found once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;
