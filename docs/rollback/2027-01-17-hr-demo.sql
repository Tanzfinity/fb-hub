-- Taventra Hub · Roll back of the HR step of the example business (20270117090210).
-- Takes step 39 out of the builder. A demo that is there keeps its HR examples until it is rebuilt.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_from int := position('  -- 39. HR & Payroll (29/12/2026)' in v_def);
  v_end constant text := E'    raise warning ''demo HR step skipped: %'', sqlerrm;\n  end;\n\n';
  v_to int := position(v_end in v_def);
begin
  if v_from = 0 or v_to < v_from then raise exception 'demo builder: step 39 was not found'; end if;
  execute left(v_def, v_from - 1) || substr(v_def, v_to + length(v_end));
end;
$$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;
drop function private.demo_hr(uuid, uuid);
