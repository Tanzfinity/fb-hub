-- F&B Hub · Showcase demo: absence notes carry no reason (03/12/2026).
-- The product asks managers to record only the type of absence, never the reason (COMPLIANCE 5.1),
-- so the demo should not show a health reason either. Rebuild the demo afterwards
-- (select private.build_showcase_demo();) to refresh its data.
do $do$
declare s text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  s := replace(s, $q$'Unwell, called in at 07:00'$q$, $q$'Called in at 07:00'$q$);
  execute s;
end $do$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;
