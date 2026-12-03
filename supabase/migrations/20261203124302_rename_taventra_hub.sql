-- Product renamed from "F&B Hub" to "Taventra Hub" (owner decision 03/12/2026).
-- Replaces the name in user-visible function text (the platform admin error and
-- the showcase demo builder's procedure and briefing texts) and a comment.
-- Records already written (the current demo's briefing and notifications) are
-- left as they are; the demo gets the new name at its next rebuild.
do $$
declare
  f text;
  v_def text;
begin
  foreach f in array array[
    'private.require_platform_admin()',
    'public.report_operations(uuid, date, date, uuid)',
    'private.build_showcase_demo()'
  ] loop
    v_def := pg_get_functiondef(f::regprocedure);
    if position('F&B Hub' in v_def) > 0 then
      execute replace(v_def, 'F&B Hub', 'Taventra Hub');
    end if;
  end loop;
end;
$$;
