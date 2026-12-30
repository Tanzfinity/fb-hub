-- Taventra Hub · Finance Part 4, money review 2: rounded once.
-- A delivery of 3 at 33.5p is £1.005. The month rounded it, and the bill's difference of 0.5p again: a bill of £1.01 cost £1.02.
-- The difference stays exact until it is added to the delivery, and is rounded then. A month without joined bills is the same as before.
-- Test: supabase/tests/fin_bill_money_test.sql

do $mig$
declare d text; s text; f text; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  f := pg_get_functiondef('private.fin_billed_more(uuid,uuid,date)'::regprocedure);
  d := replace(replace(f, 'TABLE(line text, pence bigint, late bigint)', 'TABLE(line text, pence numeric, late bigint)'), 'round(sum(x.pence))::bigint, coalesce', 'sum(x.pence), coalesce');
  if position('pence numeric' in d) = 0 or position('sum(x.pence), coalesce' in d) = 0 then raise exception 'fin_billed_more%', v_missing; end if;
  drop function private.fin_billed_more(uuid, uuid, date);
  execute d;
  revoke all on function private.fin_billed_more(uuid, uuid, date) from public, anon, authenticated;

  d := pg_get_functiondef('private.fin_stock_used(uuid,uuid,date,text)'::regprocedure);
  foreach s in array array['round(sum(k.pence) filter (where k.what = ''bought'')) as bought', 'x(bought bigint, back bigint',
    'bought_pence := q.bought + coalesce((v_more ->> v_line)::bigint, 0)', 'or coalesce((v_more ->> v_line)::bigint, 0) <> 0'] loop
    if position(s in d) = 0 then raise exception 'fin_stock_used%', v_missing; end if;
  end loop;
  d := replace(d, 'round(sum(k.pence) filter (where k.what = ''bought'')) as bought', 'sum(k.pence) filter (where k.what = ''bought'') as bought');
  d := replace(d, 'x(bought bigint, back bigint', 'x(bought numeric, back bigint');
  d := replace(d, 'bought_pence := q.bought + coalesce((v_more ->> v_line)::bigint, 0)', 'bought_pence := round(q.bought + coalesce((v_more ->> v_line)::numeric, 0))::bigint');
  d := replace(d, 'or coalesce((v_more ->> v_line)::bigint, 0) <> 0', 'or coalesce((v_more ->> v_line)::numeric, 0) <> 0');
  execute d;
end
$mig$;
