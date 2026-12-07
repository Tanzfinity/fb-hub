-- Taventra Hub · Escalation sweep reads only the kinds it alerts on (07/12/2026).
--
-- private.action_escalation_sweep() (pg_cron, every 15 minutes) read each person's whole Action
-- Centre (all 37 parts) and then kept only urgent items of the operational kinds. It now reads
-- private.action_centre_for(org, private.action_operational_kinds()), which works out only
-- those parts, and skips at once any part the person has no permission or module for. Every
-- other line is unchanged: it still switches to that person (authenticated role and claims), so
-- RLS and permissions apply, and the same filter (severity 1, not snoozed, open long enough)
-- picks the same items. The migration stops if the expected line is not found.
-- Test: action_centre_test.sql (sweep alerts once, resets the role) and action_sweep_test.sql.
do $m$
declare
  d text;
  old_line text := 'from public.action_centre(r.id) c';
  new_line text := 'from private.action_centre_for(r.id, private.action_operational_kinds()) c';
begin
  d := pg_get_functiondef('private.action_escalation_sweep()'::regprocedure);
  if position(old_line in d) = 0 then
    raise exception 'action_escalation_sweep: expected line not found';
  end if;
  if (length(d) - length(replace(d, old_line, ''))) / length(old_line) <> 1 then
    raise exception 'action_escalation_sweep: expected line found more than once';
  end if;
  execute replace(d, old_line, new_line);
end;
$m$;
