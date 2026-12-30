-- Undoes 20270119100080_demo_finance_bills. Nothing is lost: the demo keeps its bills until it is rebuilt without them.
do $$
declare v_def text := pg_get_functiondef('private.demo_checklist_departments(uuid, uuid)'::regprocedure);
  v_new constant text := $q$  begin
    perform private.demo_finance_bills(p_org, v_login);
  exception when others then
    raise warning 'demo finance bills skipped: %', sqlerrm;
  end;
$q$;
begin
  if (length(v_def) - length(replace(v_def, v_new, ''))) / length(v_new) <> 1 then raise exception 'demo_checklist_departments is not as expected'; end if;
  execute replace(v_def, v_new, '');
end $$;
drop function private.demo_finance_bills(uuid, uuid);
