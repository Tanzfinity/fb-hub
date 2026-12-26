-- Taventra Hub · Finance Part 1 (8/8): downloads of the profit and loss are recorded (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 8.
--  * log_export() knows one more kind, profit_loss: Finance switched on, finance.view and two-step sign-in, and a property
--    that the person covers. Without a property it is the whole business, or every property they cover.
--  * finance_budget: a yearly budget (migration 090) of a property that the person covers, or of the whole business.
--  * key_figures: the key figures of a month (migration 100), with the rules of profit_loss.
--  * The file is made from public.fin_profit_and_loss(), read as the person who downloads it, so it hides what their
--    screen hides. The log keeps the months, the property, the format and the number of rows; never an amount.
-- Previous definition: 20270103100030_ev_invoice_attention (log_export), patched the same way here.
-- Tests: supabase/tests/fin_export_test.sql.

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('    else false
  end;
  -- The permission counts only where',
     '    when ''profit_loss'' then private.fin_can(p_org, ''finance.view'')
    when ''key_figures'' then private.fin_can(p_org, ''finance.view'')
    when ''finance_budget'' then private.fin_can(p_org, ''finance.view'') or private.fin_can(p_org, ''finance.budget'') or private.fin_can(p_org, ''finance.approve_budget'')
    else false
  end;
  -- The permission counts only where'),
    ('    else true end;
  v_location := null;',
     '    when ''finance_budget'' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
    when ''profit_loss'' then exists (select 1 from private.fin_locations(p_org) f(id)
      where v_location is null or f.id = v_location)
      or (v_location is null and private.fin_whole_business(p_org))
    when ''key_figures'' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
    else true end;
  v_location := null;')
  ) v(old_text, new_text) loop
    v_def := pg_get_functiondef('public.log_export(uuid, text, jsonb)'::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception 'public.log_export: expected text not found once';
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
