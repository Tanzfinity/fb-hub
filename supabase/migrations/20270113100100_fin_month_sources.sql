-- Taventra Hub · Finance Part 3 (10): faster months, and months that follow the modules they are worked out from (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, stage 3B leftovers.
--  * What moved in Stock is added up by item and kind once for a month, and only the sums are asked which line they belong to. It was asked for every movement, three times. The figures are the same.
--  * A month remembers which modules it was worked out from. When one of them is switched on or off, or its plan ends, an open month is worked out again; a closed month stays as it is.
--  * The last item of a line archived (or moved to another line) during a month: nothing of it was there at the end, which is a count of £0 for that month. Only where the line was counted before.
-- Tests: supabase/tests/fin_month_sources_test.sql, fin_stock_used_test.sql, fin_gross_profit_fixes_test.sql

alter table private.fin_month_runs add column modules text not null default '';   -- private.fin_modules_on() when it was worked out

-- The modules that Finance reads from and that are on, with a plan that covers them.
create function private.fin_modules_on(p_org uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(string_agg(o.module_key, ',' order by o.module_key), '') from public.organisation_modules o
  where o.organisation_id = p_org and o.disabled_at is null and o.module_key in ('rota', 'events', 'spa', 'stock', 'maintenance', 'hr_pay', 'time_attendance')
    and o.module_key in (select private.org_granted_modules(p_org));
$$;
revoke all on function private.fin_modules_on(uuid) from public, anon, authenticated;

create or replace function private.fin_is_fresh(p_org uuid, p_location uuid, p_month date, p_older interval)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.fin_month_runs r
    where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = p_month
      and (p_older is null or (r.worked_out_at > now() - p_older and r.records = private.fin_records_stamp(p_org, p_location, p_month)))
      and not exists (select 1 from private.fin_month_changes c
                      where c.organisation_id = p_org and c.number > r.seen and p_month between c.from_month and c.to_month
                        and (c.everywhere or c.location_id is not distinct from p_location))
      -- a closed month doesn't follow a module that is switched on or off
      and (r.modules = private.fin_modules_on(p_org)
           or exists (select 1 from private.fin_latest_months(p_org) m where m.location_id is not distinct from p_location and m.month = p_month and m.status = 'locked')));
$$;

do $patch$
declare
  r record;
  v_fn text; v_def text;
begin
  -- all the changes of one function, then the function
  for r in select * from (values
    -- what moved, once for the month
    ('private.fin_stock_used(uuid, uuid, date, text)', $a$  v_kept jsonb;$a$, $b$  v_kept jsonb; v_moves jsonb; v_credits jsonb;$b$),
    ('private.fin_stock_used(uuid, uuid, date, text)', $a$  foreach v_line in array array['stock_food', 'stock_drink', 'stock_other'] loop$a$, $b$  if v_stock then
    with c as materialized (
      -- each item with the category it had, from one change to the next
      select h.item_id as id, h.category, coalesce(lag(h.until) over (partition by h.item_id order by h.until), '-infinity') as since, h.until
      from private.st_item_categories h join public.st_items i on i.id = h.item_id where i.organisation_id = p_org and i.location_id = p_location
      union all
      select i.id, i.category, coalesce((select max(h.until) from private.st_item_categories h where h.item_id = i.id), '-infinity'), 'infinity'
      from public.st_items i where i.organisation_id = p_org and i.location_id = p_location
    ), g as materialized (   -- or the lines would be asked for every movement after all
      select c.category, m.kind, m.reason, sum(m.quantity_change * m.unit_cost_exact) as pence, bool_or(m.unit_cost_exact = 0) as no_cost, count(*) as n
      from public.st_movements m join c on c.id = m.item_id and m.occurred_at >= c.since and m.occurred_at < c.until
      where m.organisation_id = p_org and m.location_id = p_location and (m.kind <> 'opening' or m.quantity_change <> 0)
        and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < m1::timestamp at time zone 'Europe/London'
      group by c.category, m.kind, m.reason
    ), k as (
      select private.fin_stock_line(g.category) as line, g.pence, g.no_cost, g.n,
        case when g.kind = 'delivery' then 'bought' when g.kind = 'opening' then 'added' when g.reason = 'transfer' then 'moved' else 'returned' end as what
      from g where private.st_is_bought(g.kind, g.reason) or g.kind = 'opening'
    )
    select jsonb_object_agg(x.line, to_jsonb(x)) into v_moves from (
      select k.line, round(sum(k.pence) filter (where k.what = 'bought')) as bought, round(-sum(k.pence) filter (where k.what = 'returned')) as back,
        round(sum(k.pence) filter (where k.what = 'moved')) as moved, round(sum(k.pence) filter (where k.what = 'added')) as opened,
        array_agg(distinct k.what) filter (where k.no_cost) as no_cost, sum(k.n) filter (where k.what = 'bought') as deliveries, sum(k.n) filter (where k.what in ('returned', 'moved')) as moves
      from k group by k.line) x;
  end if;
  select jsonb_object_agg(c.line, c.pence) into v_credits from private.fin_credit_left(p_org, p_location, m0) c;
  foreach v_line in array array['stock_food', 'stock_drink', 'stock_other'] loop$b$),
    ('private.fin_stock_used(uuid, uuid, date, text)', $a$    select coalesce(sum(c.pence), 0)::bigint into v_credit from private.fin_credit_left(p_org, p_location, m0) c where c.line = v_line;$a$, $b$    v_credit := coalesce((v_credits ->> v_line)::bigint, 0);$b$),
    ('private.fin_stock_ends(uuid, uuid, text, date)', $a$  if state <> 'counted' then
    opened_pence := 0;$a$, $b$  -- the last of the line was put away in this month: nothing was there at the end. Said only of a line that has been counted
  if state = 'no_count' and v_stock
    and not exists (select 1 from public.st_items i where i.organisation_id = p_org and i.location_id = p_location and i.created_at <= t and (i.archived_at is null or i.archived_at > t)
                      and private.fin_stock_line(private.st_category_at(i.id, i.category, t)) = p_line)
    and exists (
      select 1 from public.st_items i cross join lateral (
        select i.archived_at as at, private.st_category_at(i.id, i.category, i.archived_at) as category where i.archived_at is not null
        union all select h.until, h.category from private.st_item_categories h where h.item_id = i.id) g
      where i.organisation_id = p_org and i.location_id = p_location and g.at > date_trunc('month', p_on)::date::timestamp at time zone 'Europe/London' and g.at <= t
        and private.fin_stock_line(g.category) = p_line
        and exists (select 1 from public.st_stocktake_counts n join public.st_stocktakes k on k.id = n.stocktake_id where n.item_id = i.id and k.status = 'approved' and n.counted_at <= g.at)) then
    state := 'counted'; pence := 0; counted_on := p_on; signed_alone := false; opened_pence := 0;
  end if;
  if state <> 'counted' then
    opened_pence := 0;$b$),
    ('private.fin_module_rows(uuid, uuid, date, text)', $a$    from (select sum(m.quantity_change * m.unit_cost_exact) as pence, coalesce(sum(m.quantity_change * m.unit_cost_exact) filter (where m.kind = 'delivery'), 0) as bought,
                 coalesce(bool_or(m.unit_cost_exact = 0 and m.kind = 'delivery'), false) as no_cost
          from public.st_movements m join public.st_items i on i.id = m.item_id
          where m.organisation_id = p_org and m.location_id = p_location and private.st_is_bought(m.kind, m.reason) and m.occurred_at >= t0 and m.occurred_at < t1
            and i.category = 'cleaning'$a$, $b$    from (with g as materialized (
            select m.kind, m.reason, sum(m.quantity_change * m.unit_cost_exact) as pence, bool_or(m.unit_cost_exact = 0) as no_cost
            from public.st_movements m join public.st_items i on i.id = m.item_id
            where m.organisation_id = p_org and m.location_id = p_location and m.occurred_at >= t0 and m.occurred_at < t1 and i.category = 'cleaning' group by m.kind, m.reason)
          select sum(g.pence) as pence, coalesce(sum(g.pence) filter (where g.kind = 'delivery'), 0) as bought, coalesce(bool_or(g.no_cost and g.kind = 'delivery'), false) as no_cost
          from g where private.st_is_bought(g.kind, g.reason)$b$),
    ('private.fin_stock_month(uuid, uuid, date)', $a$    select private.fin_stock_line(i.category) as line, coalesce(round(sum(-x.quantity_change * x.unit_cost_exact) filter (where private.st_is_waste(x.kind, x.reason))), 0)::bigint as waste,
           coalesce(round(sum(-x.quantity_change * x.unit_cost_exact) filter (where not private.st_is_waste(x.kind, x.reason))), 0)::bigint as given
    from m join$a$, $b$    select private.fin_stock_line(g.category) as line, coalesce(round(sum(g.pence) filter (where private.st_is_waste(g.kind, g.reason))), 0)::bigint as waste,
           coalesce(round(sum(g.pence) filter (where not private.st_is_waste(g.kind, g.reason))), 0)::bigint as given
    from (select i.category, x.kind, x.reason, sum(-x.quantity_change * x.unit_cost_exact) as pence from m join$b$),
    ('private.fin_stock_month(uuid, uuid, date)', $a$where private.module_enabled(p_org, 'stock') group by 1$a$, $b$where private.module_enabled(p_org, 'stock') group by i.category, x.kind, x.reason) g group by 1$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$      from (select sum(-m.quantity_change * m.unit_cost_exact) as pence from public.st_movements m
            where m.organisation_id = p_org and m.location_id = p_location and private.st_is_waste(m.kind, m.reason)
              and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < (m1 + 1)::timestamp at time zone 'Europe/London') w$a$, $b$      from (with g as materialized (
              select m.kind, m.reason, sum(-m.quantity_change * m.unit_cost_exact) as pence from public.st_movements m
              where m.organisation_id = p_org and m.location_id = p_location
                and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < (m1 + 1)::timestamp at time zone 'Europe/London' group by m.kind, m.reason)
            select sum(g.pence) as pence from g where private.st_is_waste(g.kind, g.reason)) w$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$  v_records text;$a$, $b$  v_records text; v_modules text;$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$  v_records := private.fin_records_stamp(p_org, p_location, m0);$a$, $b$  v_modules := private.fin_modules_on(p_org);
  v_records := private.fin_records_stamp(p_org, p_location, m0);$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$(organisation_id, location_id, month, seen, records)$a$, $b$(organisation_id, location_id, month, seen, records, modules)$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$m0, v_seen, v_records)$a$, $b$m0, v_seen, v_records, v_modules)$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$records = excluded.records;$a$, $b$records = excluded.records, modules = excluded.modules;$b$)
  ) v(fn, old_text, new_text) loop
    if r.fn is distinct from v_fn then
      if v_fn is not null then execute v_def; end if;
      v_fn := r.fn; v_def := pg_get_functiondef(r.fn::regprocedure);
    end if;
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once: %', r.fn, left(r.old_text, 80);
    end if;
    v_def := replace(v_def, r.old_text, r.new_text);
  end loop;
  execute v_def;

  -- the movements of a line, from the sums
  v_def := pg_get_functiondef('private.fin_stock_used(uuid, uuid, date, text)'::regprocedure);
  if v_def !~ 'select coalesce\(round\(sum\(m\.quantity_change \* m\.unit_cost_exact\) filter \(where m\.kind = ''delivery''\)\), 0\)::bigint as bought,.*?-- an item that changed its category' then raise exception 'fin_stock_used: the movements were not found'; end if;
  v_def := regexp_replace(v_def, 'select coalesce\(round\(sum\(m\.quantity_change \* m\.unit_cost_exact\) filter \(where m\.kind = ''delivery''\)\), 0\)::bigint as bought,.*?-- an item that changed its category',
    $b$select coalesce(x.bought, 0) as bought, coalesce(x.back, 0) as back, coalesce(x.moved, 0) as moved, coalesce(x.opened, 0) as opened, coalesce(x.deliveries, 0) as deliveries, coalesce(x.moves, 0) as moves,
           array(select u.k from unnest(array['bought', 'returned', 'moved', 'added']) with ordinality u(k, n) where u.k = any (x.no_cost) order by u.n) as no_cost
      into q
    from jsonb_to_record(coalesce(v_moves -> v_line, '{}')) x(bought bigint, back bigint, moved bigint, opened bigint, deliveries bigint, moves bigint, no_cost text[]);
    -- an item that changed its category$b$);
  execute v_def;
end;
$patch$;

-- Open months are worked out again when somebody looks (their modules are '' until then); closed ones are left alone.
update private.fin_month_runs r set modules = private.fin_modules_on(r.organisation_id)
where exists (select 1 from private.fin_latest_months(r.organisation_id) m where m.location_id is not distinct from r.location_id and m.month = r.month and m.status = 'locked');
