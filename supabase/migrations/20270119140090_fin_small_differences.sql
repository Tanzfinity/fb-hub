-- Taventra Hub · Finance Part 4, money review 9: goods that never came, for less than the amount the business wants to be asked about.
-- Nobody is asked, so no credit is asked for and the bill is paid in full; but the goods stayed off the cost for good. They are a cost from the
-- start now, and the line says so. Somebody can still ask for the credit there.
-- Test: supabase/tests/fin_bill_money_test.sql

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('private.fin_put_check(private.fin_bills,jsonb)'::regprocedure);
  o := '    delete from private.fin_bill_links k where k.bill_id = b.id and k.kind = ''delivery'';';
  if position(o in d) = 0 then raise exception 'fin_put_check is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '    insert into private.fin_credits_asked (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by, dropped_reason, dropped_in, dropped_by)
    select b.organisation_id, b.id, l.id, ''short'', c.short_pence, private.org_today(b.organisation_id), (select auth.uid()), ''Less than your business asks about'', private.fin_open_month(b.organisation_id, b.location_id, l.counts_in), (select auth.uid())
    from private.fin_bill_checks(b.id) c join private.fin_bill_lines l on l.id = c.line_id
    where l.missing_pence > 0 and c.short_pence between 1 and (private.fin_bill_settings_of(b.organisation_id)).ask_over_pence
      and not exists (select 1 from private.fin_credits_asked a where a.line_id = l.id and a.part = ''short'');
' || o);
end
$mig$;
