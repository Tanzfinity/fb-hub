-- Taventra Hub · The events of the last 400 days in the cash flow count from the day at the business, as the rest of it does.
-- Roll back: docs/rollback/2027-02-07-cash-events-own-day.sql
do $p$
declare
  d text := pg_get_functiondef('private.fin_cash_events(uuid, uuid)'::regprocedure);
  was1 constant text := $q$v.starts_at > now() - interval '400 days'$q$;
  now1 constant text := $q$v.starts_at > private.org_today(p_org) - 400$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.fin_cash_events has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;
