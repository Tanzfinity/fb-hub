-- Taventra Hub · Takings, the performance summary and downloads follow the department limits
-- (22/12/2026).
--  * Takings are the whole property's money: takings.manage counts for whole-property and all-access
--    people only (reading sales_records, so sales_daily() too, and takings_save()).
--  * performance_summary(): takings as above; sick days for people who plan the property's whole rota;
--    waste for people who run its stock. Anything else comes back empty, never zero.
--  * log_export(): a download is recorded only for a property (or, for all properties, at least one)
--    whose report the person may see, so a file is never sent without it.
-- Previous definitions: 20261218140000_sales_store (sales_records, takings_save),
-- 20261222140600_performance_summary_departments, 20261218210100_recipe_costing_attention (log_export).
-- Rollback: docs/rollback/2026-12-22-department-home-other-limits.sql.

alter policy "Takings managers see their sites' sales" on public.sales_records using (
  coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('takings.manage')), false)
  and coalesce((organisation_id, location_id) in
        (select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false));

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.takings_save(uuid, uuid, date, text, bigint, integer, text)',
     '  if p_stream is null or p_stream not in',
     '  if not exists (select 1 from private.rls_whole_property_locations() w
                 where w.organisation_id = p_org and w.location_id = p_location) then
    raise exception ''Takings are for the people who run the whole property.'' using errcode = ''42501'';
  end if;
  if p_stream is null or p_stream not in'),
    ('public.performance_summary(uuid, date, date)',
     '  v_sc jsonb := ''{}''::jsonb;',
     '  v_sc jsonb := ''{}''::jsonb;
  v_whole uuid[];
  v_plans uuid[];
  v_stock uuid[];'),
    ('public.performance_summary(uuid, date, date)',
     '  v_complaints := private.module_enabled(p_org, ''incidents'');',
     '  -- Property-wide figures only for the people they belong to: empty for anyone else, not zero.
  v_whole := array(select w.location_id from private.rls_whole_property_locations() w where w.organisation_id = p_org);
  v_plans := array(select w.location_id from private.rota_property_locations() w where w.organisation_id = p_org);
  v_stock := array(select w.location_id from private.rls_stock_locations() w where w.organisation_id = p_org);
  v_complaints := private.module_enabled(p_org, ''incidents'');'),
    ('public.performance_summary(uuid, date, date)',
     'case when v_takings then coalesce(tk.pence, 0) end',
     'case when v_takings and s.id = any (v_whole) then coalesce(tk.pence, 0) end'),
    ('public.performance_summary(uuid, date, date)',
     'case when v_sick then coalesce(sk.days, 0) end',
     'case when v_sick and s.id = any (v_plans) then coalesce(sk.days, 0) end'),
    ('public.performance_summary(uuid, date, date)',
     'case when v_waste then coalesce(ws.pence, 0) end',
     'case when v_waste and s.id = any (v_stock) then coalesce(ws.pence, 0) end'),
    ('public.performance_summary(uuid, date, date)',
     'case when v_waste then coalesce(ws.uncosted, 0) end',
     'case when v_waste and s.id = any (v_stock) then coalesce(ws.uncosted, 0) end'),
    ('public.performance_summary(uuid, date, date)',
     'case when v_waste then coalesce(wt.top, ''[]''::jsonb) end',
     'case when v_waste and s.id = any (v_stock) then coalesce(wt.top, ''[]''::jsonb) end'),
    ('public.log_export(uuid, text, jsonb)',
     '  if not coalesce(v_allowed, false) then',
     '  -- The permission counts only where the person runs that work (the property asked for, or any).
  v_location := private.try_uuid(p_detail ->> ''location_id'');
  v_allowed := coalesce(v_allowed, false) and case p_kind
    when ''maintenance'' then exists (select 1 from private.rls_maintenance_locations() k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when ''stock'' then exists (select 1 from private.rls_stock_locations() k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when ''dish_costing'' then exists (select 1 from private.rls_stock_locations() k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when ''refusals'' then exists (select 1 from private.rls_refusal_locations() k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when ''labour_budget'' then exists (select 1 from private.rota_property_locations() k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when ''events'' then exists (select 1 from private.rls_department_kind_or_absent_locations(''events'') k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when ''housekeeping'' then exists (select 1 from private.rls_department_kind_or_absent_locations(''housekeeping'') k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    when ''spa'' then exists (select 1 from private.rls_spa_locations() k
      where k.organisation_id = p_org and (v_location is null or k.location_id = v_location))
    else true end;
  v_location := null;
  if not coalesce(v_allowed, false) then')
  ) v(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once', r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
