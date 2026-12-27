-- Taventra Hub · Finance Part 2: downloads of the big purchases and of what the business owns are recorded (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 5.
--  * log_export() knows purchases and owned_items: Finance switched on, two-step sign-in, one of the permissions that open these
--    pages (finance.view, finance.capex, finance.approve_capex), and a property that the person covers. Without a property it is
--    all that they cover. cash_flow: only for people who may open the cash flow. The log keeps the year, the property, the format and the number of rows; never an amount.
-- Previous definition: 20270110100080_fin_report_export (log_export), patched the same way here.
-- Tests: supabase/tests/fin_export_test.sql.

-- The property is one that the caller covers; without one, they cover any.
create function private.fin_covers(p_org uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_locations(p_org) f(id) where p_location is null or f.id = p_location) or (p_location is null and private.fin_whole_business(p_org));
$$;
revoke all on function private.fin_covers(uuid, uuid) from public, anon, authenticated;

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('    when ''profit_loss'' then private.fin_can(p_org, ''finance.view'')
',
     '    when ''profit_loss'' then private.fin_can(p_org, ''finance.view'')
    when ''purchases'' then private.fin_can(p_org, ''finance.view'') or private.fin_can(p_org, ''finance.capex'') or private.fin_can(p_org, ''finance.approve_capex'')
    when ''owned_items'' then private.fin_can(p_org, ''finance.view'') or private.fin_can(p_org, ''finance.capex'') or private.fin_can(p_org, ''finance.approve_capex'')
    when ''cash_flow'' then private.fin_cash_can(p_org)
'),
    ('    when ''profit_loss'' then exists (select 1 from private.fin_locations(p_org) f(id)
',
     '    when ''purchases'' then private.fin_covers(p_org, v_location)
    when ''owned_items'' then private.fin_covers(p_org, v_location)
    when ''cash_flow'' then private.fin_cash_can(p_org)
    when ''profit_loss'' then exists (select 1 from private.fin_locations(p_org) f(id)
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
