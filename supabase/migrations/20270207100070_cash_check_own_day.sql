-- Taventra Hub · The low-cash check counts 60 days from the day at the business, as the rest of the function does, not from the day of the server.
-- Roll back: docs/rollback/2027-02-07-cash-check-own-day.sql
do $p$
declare
  d text := pg_get_functiondef('private.fin_cash_check()'::regprocedure);
  was1 constant text := $q$b.on_day > current_date - 60$q$;
  now1 constant text := $q$b.on_day > private.org_today(x.organisation_id) - 60$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.fin_cash_check has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;
