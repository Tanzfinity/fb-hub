-- Taventra Hub · Finance Part 4, money review 1: a joined bill is always counted somewhere.
--  * A repair's bill left the bills even where bills are what counts repairs, or where Maintenance only counts from a later month: its cost was
--    nowhere. It now counts in the repair's month where Maintenance counts that, else in its own month, and in the bills where those are counted.
--    The estimate comes off only when Maintenance counted it in the closed month.
--  * A delivery of a closed month whose bill comes when bills are counted: only the difference with what the closed month has is left to count.
-- Test: supabase/tests/fin_bill_money_test.sql

create function private.fin_repair_month(p_org uuid, p_location uuid, p_counts_in date, p_from date)
returns date
language sql stable security definer set search_path = '' as $$
  select case when private.fin_counted(p_org, p_location, 'repairs', p_counts_in) then p_counts_in else p_from end;
$$;
revoke all on function private.fin_repair_month(uuid, uuid, date, date) from public, anon, authenticated;

create or replace function private.fin_joined(p_org uuid, p_location uuid, p_month date)
returns table (bill_id uuid, whole boolean, pence bigint)
language sql stable security definer set search_path = '' as $$
  with k as materialized (
    select b.id, b.line, b.from_month, b.net_pence, min(q.kind) as kind, min(q.counts_in) as counts_in, sum(q.estimate_pence) as estimate
    from private.fin_bill_links q join private.fin_bills b on b.id = q.bill_id
    where q.organisation_id = p_org and q.live and b.location_id = p_location and b.voided_at is null and p_month between b.from_month and b.to_month group by b.id)
  select k.id, w.whole, case when k.kind <> 'repair' then coalesce(c.pence, 0) when w.whole then k.net_pence else coalesce(k.estimate, 0) end::bigint
  from k
  cross join lateral (select private.fin_counted(p_org, p_location, private.fin_line_figure(k.line), case k.kind when 'repair' then private.fin_repair_month(p_org, p_location, k.counts_in, k.from_month) else k.from_month end) as whole) w
  left join (
    -- what Stock counts of it: all of a line, or, when the difference would count in a month in which bills are counted, only what the closed month has
    select x.bill_id, sum(case when x.here then x.net_pence else round(x.booked_pence) + x.missing_pence end - x.dropped) as pence
    from (select l.*, l.counts_in = l.delivered_in or private.fin_counted(p_org, p_location, private.fin_line_figure(l.line), l.counts_in) as here,
            coalesce((select sum(a.pence) from private.fin_credits_asked a where a.line_id = l.line_id and a.dropped_in is not null
                      and a.dropped_in <> l.delivered_in and not private.fin_counted(p_org, p_location, private.fin_line_figure(l.line), a.dropped_in)), 0) as dropped
          from private.fin_counted_lines(p_org, p_location, array(select k.id from k)) l) x group by 1) c on c.bill_id = k.id
  union all
  select b.id, false, private.fin_credit_never(b) from private.fin_bills b
  where b.organisation_id = p_org and b.location_id = p_location and b.is_credit and b.voided_at is null and p_month between b.from_month and b.to_month
    and exists (select 1 from private.fin_credits_asked a where a.credit_bill_id = b.id);
$$;

do $mig$
declare d text; o text; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  d := pg_get_functiondef('private.fin_module_rows(uuid,uuid,date,text)'::regprocedure);
  o := 'k.counts_in = p_month';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 2 then raise exception 'fin_module_rows%', v_missing; end if;
  execute replace(d, o, 'private.fin_repair_month(p_org, p_location, k.counts_in, b.from_month) = p_month');

  d := pg_get_functiondef('private.fin_put_check(private.fin_bills,jsonb)'::regprocedure);
  o := 'if v_month is not null and private.fin_month_locked(b.organisation_id, b.location_id, v_month, v_month)';
  if position(o in d) = 0 then raise exception 'fin_put_check%', v_missing; end if;
  execute replace(d, o, o || ' and private.fin_counted(b.organisation_id, b.location_id, ''repairs'', v_month)');

  d := pg_get_functiondef('private.fin_bill_checked(private.fin_bills)'::regprocedure);
  o := '''counts_in'', k.counts_in, ''fixed_at''';
  if position(o in d) = 0 then raise exception 'fin_bill_checked%', v_missing; end if;
  execute replace(d, o, '''counts_in'', private.fin_repair_month(b.organisation_id, b.location_id, k.counts_in, b.from_month), ''fixed_at''');
end
$mig$;
