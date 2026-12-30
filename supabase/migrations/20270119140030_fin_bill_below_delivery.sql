-- Taventra Hub · Finance Part 4, money review 3: a bill for less than its delivery can be typed in.
--  * Where Stock counts the purchases a bill needs its delivery, and joining filled in every line at the ordered price: a cheaper bill, or one
--    for a part of the delivery, was refused before anybody could change a line. It is saved now, its page says how much the lines are over,
--    and the lines are changed there. Until then the bill costs what the bill says. It can't be approved while its lines come to more.
--  * Lines rounded one by one may come to a penny more than a bill that is rounded in total: the smaller of the two counts.
-- Test: supabase/tests/fin_bill_money_test.sql

create function private.fin_lines_total(p_bill uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(least(sum(l.net_pence), round(sum(l.quantity * l.unit_cost_exact))), 0)::bigint from private.fin_bill_lines l where l.bill_id = p_bill and l.live;
$$;
revoke all on function private.fin_lines_total(uuid) from public, anon, authenticated;

do $mig$
declare d text; o text; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  d := pg_get_functiondef('private.fin_put_check(private.fin_bills,jsonb)'::regprocedure);
  o := '    select sum(l.net_pence) into v_sum from private.fin_bill_lines l where l.bill_id = b.id;
    if v_sum > b.net_pence then';
  if position(o in d) = 0 then raise exception 'fin_put_check%', v_missing; end if;
  execute replace(d, o, '    -- just joined: nobody has said yet what the bill has for each line
    v_sum := private.fin_lines_total(b.id);
    if v_sum > b.net_pence and not p ? ''deliveries'' then');

  d := pg_get_functiondef('public.fin_save_bill(uuid,jsonb)'::regprocedure);
  o := 'if n.net_pence < (select sum(l.net_pence) from private.fin_bill_lines l where l.bill_id = o.id and l.live) then';
  if position(o in d) = 0 then raise exception 'fin_save_bill%', v_missing; end if;
  execute replace(d, o, 'if n.net_pence < o.net_pence and n.net_pence < private.fin_lines_total(o.id) then');

  d := pg_get_functiondef('public.fin_decide_bill(uuid,uuid,text,text,text)'::regprocedure);
  o := '      if a.why = ''alone'' then v_fields :=';
  if position(o in d) = 0 then raise exception 'fin_decide_bill%', v_missing; end if;
  execute replace(d, o, '      if private.fin_lines_total(b.id) > b.net_pence then
        raise exception ''The lines beside the delivery come to more than the bill. Change the lines first.'' using errcode = ''22023'';
      end if;
' || o);
end
$mig$;
