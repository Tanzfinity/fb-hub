-- Taventra Hub · Showcase demo: the Brasserie's bar count is signed off by the General Manager.
--
-- It was signed off by the Brasserie Manager, who runs its front of house. Since 20261222235030 only
-- whole-property people and that property's kitchen or bar managers sign off a stocktake, so
-- building the demo stopped with "You cannot sign off this stocktake". The rule stays as it is.
--
-- Previous definition of private.demo_stock: 20261204194314_p7c_demo_stock.sql.
-- Test: supabase/tests/showcase_demo_test.sql. Roll back: docs/rollback/2026-12-22-department-home-alerts.sql.
do $do$
declare
  v_def text := pg_get_functiondef('private.demo_stock(uuid,uuid,uuid,jsonb,date)'::regprocedure);
  v_old text := $x$counted by the supervisor, signed off by the manager.$x$;
  v_step text := $x$v_take, 'Gin count includes the open bottle on the back bar.');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);$x$;
begin
  if position(v_old in v_def) = 0 or position(v_step in v_def) = 0 then
    raise exception 'demo_stock: the stocktake step was not found';
  end if;
  execute replace(replace(v_def, v_old, 'counted by the supervisor, signed off by the general manager.'),
                  v_step, replace(v_step, 'v_bmgr', 'v_gm'));
end;
$do$;
