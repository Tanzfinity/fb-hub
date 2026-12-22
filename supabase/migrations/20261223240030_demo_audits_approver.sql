-- Taventra Hub · Showcase demo: the Brasserie's audits are approved by the General Manager.
--
-- They were approved by the Brasserie Manager, who runs its front of house. Since 20261223240020 another
-- person's audit is approved by people who cover the whole property, so building the demo stopped with
-- "You cannot approve this audit". The rule stays as it is.
--
-- Previous definition of private.demo_audits: 20261204182855_p7b_showcase_demo_audits.sql.
-- Test: supabase/tests/showcase_demo_test.sql.
-- Rollback: docs/rollback/2026-12-22-department-home-audits-food-safety.sql.
do $do$
declare
  v_def text := pg_get_functiondef('private.demo_audits(uuid,uuid,uuid,jsonb,date)'::regprocedure);
  c_old constant text := ', v_bsup, v_bmgr, ';
begin
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 5 then
    raise exception 'demo_audits: the five audits approved by the Brasserie Manager were not found';
  end if;
  execute replace(v_def, c_old, ', v_bsup, v_gm, ');
end;
$do$;
