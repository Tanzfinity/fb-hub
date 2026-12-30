-- Taventra Hub · Finance Part 4, money review 5: a bill is for a purchase or for a delivery, never both.
-- A bill that was joined to its delivery or repair could still be added to a large purchase: Stock went on counting it as a cost, and the
-- purchase had it as well. The same for a credit note that closes credits.
-- Test: supabase/tests/fin_bill_money_test.sql

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.fin_link_bill(uuid,uuid,uuid,uuid)'::regprocedure);
  o := '    if b.location_id is distinct from p.location_id then raise exception ''This bill belongs to another property.''';
  if position(o in d) = 0 then raise exception 'fin_link_bill is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '    if exists (select 1 from private.fin_bill_links k where k.bill_id = b.id and k.live) then raise exception ''This bill is joined to a delivery or a repair. Take that off first.'' using errcode = ''22023''; end if;
    if exists (select 1 from private.fin_credits_asked a where a.credit_bill_id = b.id) then raise exception ''This credit note closes credits that were asked for. Take them off first.'' using errcode = ''22023''; end if;
' || o);
end
$mig$;
