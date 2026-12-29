-- Taventra Hub · Roll back of the HR plan step of the example business (20270117090230). Run it before 2027-01-17-hr-demo.sql.
-- A demo that is there keeps its example plan until it is rebuilt.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_from int := position('  -- 40. HR plan (29/12/2026)' in v_def);
  v_end constant text := E'    raise warning ''demo HR plan step skipped: %'', sqlerrm;\n  end;\n\n';
  v_to int := position(v_end in v_def);
begin
  if v_from = 0 or v_to < v_from then raise exception 'demo builder: step 40 was not found'; end if;
  execute left(v_def, v_from - 1) || substr(v_def, v_to + length(v_end));
end;
$$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;
drop function private.demo_hr_plan(uuid);
