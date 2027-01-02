-- Rollback of 20270210100040_fin_delivery_still_to_pay.sql: a delivery without a bill leaves the cash flow again on the day after it was due.
-- Nothing is stored, so nothing is lost. Roll back 20270211100030 (Xero) first, if it is there.
do $p$
declare s text := pg_get_functiondef('private.fin_cash_moves(uuid,uuid)'::regprocedure); x record;
begin
  for x in select * from (values
    (1, $q$or m.source_kind = 'bill' or m.source_kind = 'delivery' or m.due_on >= v_open or$q$,
        $q$or m.source_kind = 'bill' or m.due_on >= v_open or$q$),
    (2, $q$where u.pence > 0 and (k.due >= v_open or q.day + s.supplier_days >= v_from) and k.due <= e$q$,
        $q$where u.pence > 0 and (k.due >= v_open or v_from is not null) and k.due <= e$q$)
  ) v(n, a, b) order by v.n loop
    -- each text has to be there once, or nothing changes
    if length(s) - length(replace(s, x.a, '')) <> length(x.a) then raise exception 'fin_cash_moves has changed: read it again (%).', x.n; end if;
    s := replace(s, x.a, x.b);
  end loop;
  execute s;
end $p$;
