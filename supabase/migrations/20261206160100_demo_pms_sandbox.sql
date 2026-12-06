-- /demo sandbox: hotel figures in practice mode (PMS Task 8, ruling R8, 06/12/2026).
--
-- private.seed_demo (run by public.start_demo for each anonymous visitor) now also calls
-- private.demo_pms (20261206160000): the pms module is switched on through the normal module
-- trigger, which gives a demo organisation a trial grant, and the visitor's main hotel gets a
-- practice connection with 14 days of practice figures. The call acts as the visitor (the
-- workspace owner), so pms_save_connection's permission check applies.
--
-- The call is wrapped in its own block: if it fails, it is skipped with a warning
-- ("demo pms step skipped: ...") and the sandbox is still created without hotel figures.

do $$
declare
  v_def text := pg_get_functiondef('private.seed_demo(uuid, uuid)'::regprocedure);
  v_old text := E'  perform private.seed_demo_base(p_org, p_user);\n';
  v_new text := E'  perform private.seed_demo_base(p_org, p_user);\n'
    || E'  -- Hotel figures in practice mode (PMS, 06/12/2026). A failure never stops the sandbox.\n'
    || E'  begin\n'
    || E'    perform private.demo_pms(p_org);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo pms step skipped: %'', sqlerrm;\n'
    || E'  end;\n';
begin
  if position('demo pms step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'demo sandbox: seed_demo_base call not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
