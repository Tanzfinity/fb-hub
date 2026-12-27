-- Taventra Hub · Finance Part 3 (8): downloads of the gross profit are recorded (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 7.
--  * log_export() knows one more kind, gross_profit: how the food and drink margin of a month is worked out, with the rules of key_figures.
-- Previous definition: 20270112100045_fin_capex_export (log_export), patched the same way here.
-- Tests: supabase/tests/fin_export_test.sql.

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('    when ''key_figures'' then private.fin_can(p_org, ''finance.view'')
',
     '    when ''key_figures'' then private.fin_can(p_org, ''finance.view'')
    when ''gross_profit'' then private.fin_can(p_org, ''finance.view'')
'),
    ('    when ''key_figures'' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
',
     '    when ''key_figures'' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
    when ''gross_profit'' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
')
  ) v(old_text, new_text) loop
    v_def := pg_get_functiondef('public.log_export(uuid, text, jsonb)'::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception 'public.log_export: expected text not found once';
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
