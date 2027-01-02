-- Taventra Hub · Finance: a delivery without a bill stays in the cash flow until its bill is in (02/01/2027).
--
-- 20270119100050 meant a delivery that is past the supplier's days to stay, counted today, where the business records payments. The last filter of
-- private.fin_cash_moves() let only bills and event money of before the balance through, so the delivery left the forecast on the day after it was due, and the
-- bank looked fuller than it is. Its part of the budget was taken off already, so nothing stood for it.
--  * It now stays, as an unpaid bill does, for the 90 days that Bills lists it under "Delivered, no bill yet" (private.fin_unbilled). The page says when it was due.
--  * Due before the first day from which payments are recorded: taken as paid, as a bill of then is (private.fin_bill_state). The day is the one before it is moved to a working day, as there.
--  * A business that doesn't record payments sees what it saw: what is past its day was probably paid.
-- Undo: docs/rollback/2027-02-10-fin-delivery-still-to-pay.sql. Tests: supabase/tests/fin_bill_once_test.sql (N9).

do $p$
declare s text := pg_get_functiondef('private.fin_cash_moves(uuid,uuid)'::regprocedure); x record;
begin
  for x in select * from (values
    (1, $q$where u.pence > 0 and (k.due >= v_open or v_from is not null) and k.due <= e$q$,
        $q$where u.pence > 0 and (k.due >= v_open or q.day + s.supplier_days >= v_from) and k.due <= e$q$),
    (2, $q$or m.source_kind = 'bill' or m.due_on >= v_open or$q$,
        $q$or m.source_kind = 'bill' or m.source_kind = 'delivery' or m.due_on >= v_open or$q$)
  ) v(n, a, b) order by v.n loop
    -- each text has to be there once, or nothing changes
    if length(s) - length(replace(s, x.a, '')) <> length(x.a) then raise exception 'fin_cash_moves has changed: read it again (%).', x.n; end if;
    s := replace(s, x.a, x.b);
  end loop;
  execute s;
end $p$;
