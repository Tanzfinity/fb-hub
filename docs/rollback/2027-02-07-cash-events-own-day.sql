-- Rollback of 20270207100080_cash_events_own_day.sql: the 400 days count from the moment of the server again.
do $p$
declare
  d text := pg_get_functiondef('private.fin_cash_events(uuid, uuid)'::regprocedure);
  was1 constant text := $q$v.starts_at > private.org_today(p_org) - 400$q$;
  now1 constant text := $q$v.starts_at > now() - interval '400 days'$q$;
begin
  if (length(d) - length(replace(d, was1, ''))) / length(was1) <> 1 then raise exception 'private.fin_cash_events has changed: read it again.'; end if;
  d := replace(d, was1, now1);
  execute d;
end $p$;
