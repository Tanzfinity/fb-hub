-- Taventra Hub · Finance Part 1: what the key figures count (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 12.
--  * public.fin_key_counts(): rooms sold, covers and hours clocked of one month, for each property the person asked for. The money
--    comes from public.fin_profit_and_loss(), as this person may see it, and the app divides one by the other.
--  * Every count says whether it is whole. A count with a day missing is never divided: rooms sold on 20 days beside the sales of 30
--    would make a room rate that nobody charged.
--  * Hours are given to somebody who can see pay, and for a property whose wage total this person is shown in that month. For
--    everybody else they stay "hidden".
--  * No amounts and no names. Nothing is stored.
-- Tests: supabase/tests/fin_key_figures_test.sql.

create function public.fin_key_counts(p_org uuid, p_location uuid, p_month date)
returns table (location_id uuid, days integer,
               rooms_state text, rooms_to_sell integer, rooms_sold bigint, rooms_missing integer,
               covers_state text, covers bigint, covers_missing integer,
               hours_state text, minutes bigint)
language plpgsql security definer set search_path = '' set jit = 'off' as $$
#variable_conflict use_column
declare
  v_m0 constant date := date_trunc('month', p_month)::date;
  -- today is not over
  v_last date;
  v_ends time;
  v_pay boolean;
  v_shown uuid[];
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_month, p_month, 1);
  v_last := least((v_m0 + interval '1 month - 1 day')::date, private.org_today(p_org) - 1);
  v_ends := (private.fin_settings_of(p_org)).day_ends_at;
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  if not v_pay and coalesce(private.fin_sees_wage_totals(p_org), false) then
    -- by the profit and loss itself, so that the two never differ
    v_shown := array(select r.location_id from public.fin_profit_and_loss(p_org, p_location, v_m0, v_m0) r
                     where r.location_id is not null and r.line in ('wages', 'employer_costs', 'accounts_not_matched')
                     group by r.location_id having count(r.amount_pence) > 0 and not bool_or(r.area = 'all' and r.status = 'hidden'));
  end if;
  return query
  select z.location_id, greatest(0, v_last - v_m0 + 1),
    -- practice data is made up, so it is no record
    case when c.id is null then 'not_connected' when c.rooms_to_sell is null then 'no_rooms_to_sell' else 'known' end,
    c.rooms_to_sell, case when c.id is not null then r.sold end, case when c.id is not null then greatest(0, v_last - v_m0 + 1) - r.days end,
    case when not f.takings then 'not_takings' when k.days = 0 then 'none' else 'known' end,
    case when f.takings and k.days > 0 then k.covers end, case when f.takings then k.without + gaps.days end,
    case when not (v_pay or z.location_id = any (coalesce(v_shown, '{}'))) then 'hidden' when w.owner = 'clock' and w.connected then 'known' else 'not_clocked' end,
    case when (v_pay or z.location_id = any (coalesce(v_shown, '{}'))) and w.owner = 'clock' and w.connected
         then (select coalesce(sum(x.minutes), 0)::bigint from private.fin_wage_people(p_org, z.location_id, v_m0) x) end
  from private.fin_scope(p_org, p_location, v_m0, v_m0) z
  left join public.pms_connections c on c.location_id = z.location_id and c.organisation_id = p_org and c.mode = 'live' and private.module_enabled(p_org, 'pms')
  cross join lateral (select coalesce(sum(d.inhouse_rooms), 0)::bigint as sold, count(*)::integer as days from public.pms_daily_figures d
                      where d.organisation_id = p_org and d.location_id = z.location_id and d.source <> 'practice' and d.day between v_m0 and v_last) r
  -- covers come with the takings. Sales typed for a month have none, and takings beside them could be a few days only.
  cross join lateral (select (s.owner = 'takings' or (s.owner = 'typed' and not s.chosen))
                        and (s.chosen or not exists (select 1 from private.fin_sales y where y.location_id = z.location_id and y.figure = 'sales_food_drink' and y.month = v_m0)) as takings
                      from private.fin_source(p_org, z.location_id, 'sales_food_drink', v_m0) s) f
  cross join lateral (
    -- a day counts only from one system, and when all of its sales have covers
    select count(*)::integer as days, coalesce(sum(g.covers), 0)::bigint as covers, count(*) filter (where g.part)::integer as without
    from (select t.day, sum(t.covers) as covers, bool_or(t.covers is null and t.net_pence <> 0) or count(distinct t.source) > 1 as part
          from private.fin_takings(p_org, z.location_id, 'food_drink', v_m0, v_last, v_ends) t group by t.day) g) k
  cross join lateral (select count(*)::integer as days from private.fin_days_without_takings(p_org, z.location_id, v_m0) d where 'sales_food_drink' = any (d.sales)) gaps
  cross join lateral private.fin_source(p_org, z.location_id, 'wages', v_m0) w
  where z.location_id is not null
  order by z.location_id;
end;
$$;

revoke all on function public.fin_key_counts(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.fin_key_counts(uuid, uuid, date) to authenticated;
