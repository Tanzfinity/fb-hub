-- Roll back 20270211100050_demo_finance_xero.sql. Do this before the other parts of Finance Part 5 are rolled back.
-- Demos that were built meanwhile keep their practice connection, and its books are gone: with the Edge Function still there, the next night reads
-- the small practice company instead. Rebuild those demos, or disconnect it in them. No real business is touched.
do $$
declare v_def text := pg_get_functiondef('private.demo_checklist_departments(uuid, uuid)'::regprocedure);
  v_new constant text := $q$  begin
    perform private.demo_finance_xero(p_org, v_login);
  exception when others then
    raise warning 'demo finance Xero skipped: %', sqlerrm;
  end;
$q$;
begin
  if (length(v_def) - length(replace(v_def, v_new, ''))) / length(v_new) <> 1 then raise exception 'demo_checklist_departments is not as expected'; end if;
  execute replace(v_def, v_new, '');
end $$;
drop function private.demo_finance_xero(uuid, uuid);
drop function private.demo_xero_accounts(uuid, uuid, date);
drop function public.fin_link_practice_books(uuid);
alter table private.fin_links drop column practice_books;
