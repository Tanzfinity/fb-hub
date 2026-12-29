-- Taventra Hub · "They worked it": one answer for a shift that does not exist and one the caller may not manage (29/12/2026).
-- A shift nobody has said "Not allowed"; a real one of another business or property said "You cannot manage time at this
-- property.", which told a stranger that the id was real. Only that wording changes; the rest is 20270115200060.
-- Test: supabase/tests/launch_review_test.sql. Rollback: docs/rollback/2026-12-29-launch-review.sql.
do $p$
declare
  v_def text := pg_get_functiondef('public.add_time_for_shift(uuid, text)'::regprocedure);
  c_place constant text := '    raise exception ''Not allowed'' using errcode = ''42501'';';
begin
  if (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.add_time_for_shift has changed: the place for the change was not found once';
  end if;
  execute replace(v_def, c_place, '    raise exception ''You cannot manage time at this property.'' using errcode = ''42501'';');
end;
$p$;
