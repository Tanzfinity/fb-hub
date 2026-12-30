-- Taventra Hub · Finance Part 4, money review 8: the credit note of a repair, or of cleaning goods from Stock.
-- Their bill could be typed in since it is joined to the repair or the delivery, its credit note not: "Choose its repair", which a credit note
-- has no choice for. What is owed and the cost stayed too high. A credit note of a supplier with such a bill at the property is taken now, and
-- lowers the figure of its own month. Credit notes that are in already count as they did.
-- Test: supabase/tests/fin_bill_money_test.sql

create function private.fin_has_joined_bill(b private.fin_bills)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_bill_links k join private.fin_bills x on x.id = k.bill_id
    where k.organisation_id = b.organisation_id and k.live and x.voided_at is null and x.location_id = b.location_id and private.fin_line_figure(x.line) = private.fin_line_figure(b.line)
      and (x.supplier_id = b.supplier_id or private.fin_same_words(x.supplier_name) = private.fin_same_words(b.supplier_name)));
$$;
-- as fin_cost_rows() has them: below zero, without what never came
create function private.fin_joined_credits(p_org uuid, p_location uuid, p_month date, p_figure text)
returns table (area text, line text, credit_pence bigint)
language sql stable security definer set search_path = '' as $$
  select b.area, b.line, -sum(s.pence)::bigint from private.fin_bills b
  cross join lateral private.fin_spread(b.net_pence - private.fin_credit_never(b), b.from_month, b.to_month) s
  where b.organisation_id = p_org and b.location_id = p_location and b.is_credit and b.voided_at is null and not b.is_capital and private.fin_line_figure(b.line) = p_figure
    and p_month between b.from_month and b.to_month and s.month = p_month and private.fin_has_joined_bill(b)
  group by b.area, b.line having sum(s.pence) <> 0;
$$;
revoke all on function private.fin_has_joined_bill(private.fin_bills), private.fin_joined_credits(uuid, uuid, date, text) from public, anon, authenticated;

do $mig$
declare d text; o text; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  d := pg_get_functiondef('public.fin_save_bill(uuid,jsonb)'::regprocedure);
  o := 'private.fin_line_figure(n.line) in (''stock'', ''cleaning'') and v_joined = ''delivery'', false),';
  if position(o in d) = 0 or position('n := jsonb_populate_record(' in d) = 0 then raise exception 'fin_save_bill%', v_missing; end if;
  d := replace(d, o, 'private.fin_line_figure(n.line) in (''stock'', ''cleaning'') and v_joined = ''delivery'', false)
    and not coalesce(n.is_credit and private.fin_line_figure(n.line) in (''cleaning'', ''repairs'') and private.fin_has_joined_bill(n), false),');
  o := '  n.supplier_name := btrim(n.supplier_name);';
  if position(o in d) = 0 then raise exception 'fin_save_bill%', v_missing; end if;
  execute replace(d, o, o || E'\n  n.organisation_id := p_org;');

  d := pg_get_functiondef('private.fin_work_out_month(uuid,uuid,date)'::regprocedure);
  o := '                     and not (x.figure = ''stock'' and h.area = ''food_drink'')) k on';
  if position(o in d) = 0 then raise exception 'fin_work_out_month%', v_missing; end if;
  execute replace(d, o, '                     and not (x.figure = ''stock'' and h.area = ''food_drink'')
                   union all select h.area, h.line, h.credit_pence from private.fin_joined_credits(p_org, p_location, m0, x.figure) h where f.chosen and x.figure in (''cleaning'', ''repairs'')) k on');
end
$mig$;
