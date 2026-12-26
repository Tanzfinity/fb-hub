-- Taventra Hub · Finance Part 1: what the key figures count (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 12.
--  * public.fin_key_counts(): rooms sold, covers and hours clocked of one month, for each property the person asked for. The money
--    comes from public.fin_profit_and_loss(), as this person may see it, and the app divides one by the other.
--  * Every count says whether it is whole. A count with a day missing is never divided: rooms sold on 20 days beside the sales of 30
--    would make a room rate that nobody charged.
--  * A closed month keeps its counts, like its amounts (private.fin_months.counts): a day entered later, another source of wages or
--    another number of rooms changes nothing until the month is reopened.
--  * Rooms to sell have a start date (private.fin_rooms_to_sell). A month that is not closed keeps, for each day, the number of then.
--  * Hours are given to somebody who can see pay, and with finance.wage_totals for a closed month whose release tells the wage total of the
--    property: the hours that the month was closed with. For everybody else they stay "hidden".
--  * No amounts and no names.
-- Tests: supabase/tests/fin_key_figures_test.sql.

-- How many rooms a property could sell, from a day on. The Hotel page keeps the number of today; this keeps the ones before it.
create table private.fin_rooms_to_sell (
  location_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  from_day date not null,
  rooms integer check (rooms between 1 and 5000),   -- null: not known from then on
  primary key (location_id, from_day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_rooms_to_sell_location_idx on private.fin_rooms_to_sell (location_id, organisation_id);
create index fin_rooms_to_sell_org_idx on private.fin_rooms_to_sell (organisation_id);
alter table private.fin_rooms_to_sell enable row level security;
revoke all on private.fin_rooms_to_sell from public, anon, authenticated;

insert into private.fin_rooms_to_sell (location_id, organisation_id, from_day, rooms)
select c.location_id, c.organisation_id, '2000-01-01', c.rooms_to_sell from public.pms_connections c where c.rooms_to_sell is not null and c.mode = 'live';

create function private.fin_keep_rooms_to_sell()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- practice figures are made up, and so may their number of rooms be
  if new.mode <> 'live' then return new; end if;
  -- the first number is the number of every day before it; a later one counts from today
  if not exists (select 1 from private.fin_rooms_to_sell h where h.location_id = new.location_id and h.rooms is not null) then
    delete from private.fin_rooms_to_sell h where h.location_id = new.location_id;
    if new.rooms_to_sell is not null then
      insert into private.fin_rooms_to_sell (location_id, organisation_id, from_day, rooms) values (new.location_id, new.organisation_id, '2000-01-01', new.rooms_to_sell);
    end if;
  elsif new.rooms_to_sell is distinct from (select h.rooms from private.fin_rooms_to_sell h where h.location_id = new.location_id order by h.from_day desc limit 1) then
    insert into private.fin_rooms_to_sell (location_id, organisation_id, from_day, rooms)
    values (new.location_id, new.organisation_id, private.org_today(new.organisation_id), new.rooms_to_sell)
    on conflict (location_id, from_day) do update set rooms = excluded.rooms;
  end if;
  return new;
end;
$$;
create trigger fin_keep_rooms_to_sell after insert or update of rooms_to_sell, mode on public.pms_connections
  for each row execute function private.fin_keep_rooms_to_sell();

-- The number of rooms from a day on, today or earlier. Numbers that start later stay as they are: each date is changed or taken away
-- by itself, on purpose. The connection holds the last one, which is today's.
create function public.pms_set_rooms_from(p_location uuid, p_rooms integer, p_from date)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.require_pms_manage(p_location);
begin
  if p_from is null or p_from < date '2000-01-01' or p_from > private.org_today(v_org) then
    raise exception 'Choose the day it starts: today or earlier.' using errcode = 'P0001';
  end if;
  if p_rooms not between 1 and 5000 then raise exception 'Rooms to sell must be between 1 and 5,000.' using errcode = 'P0001'; end if;
  -- practice figures keep no dates, and the first number is the number of every day
  if not exists (select 1 from public.pms_connections c where c.location_id = p_location and c.mode = 'live')
     or not exists (select 1 from private.fin_rooms_to_sell h where h.location_id = p_location and h.rooms is not null) then
    perform public.pms_set_rooms(p_location, p_rooms);
    return;
  end if;
  insert into private.fin_rooms_to_sell (location_id, organisation_id, from_day, rooms) values (p_location, v_org, p_from, p_rooms)
  on conflict (location_id, from_day) do update set rooms = excluded.rooms;
  perform private.pms_rooms_changed(v_org, p_location, jsonb_build_object('what', 'rooms_from', 'location_id', p_location, 'from', p_from, 'rooms_to_sell', p_rooms));
end;
$$;

create function public.pms_remove_rooms_from(p_location uuid, p_from date)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.require_pms_manage(p_location);
begin
  if not exists (select 1 from private.fin_rooms_to_sell h where h.location_id = p_location and h.from_day < p_from) then
    raise exception 'The first number of rooms can be changed, not taken away.' using errcode = 'P0001';
  end if;
  delete from private.fin_rooms_to_sell h where h.location_id = p_location and h.from_day = p_from;
  if not found then raise exception 'This date was changed or taken away already. Look at the list again.' using errcode = 'P0001'; end if;
  perform private.pms_rooms_changed(v_org, p_location, jsonb_build_object('what', 'rooms_from_removed', 'location_id', p_location, 'from', p_from));
end;
$$;

-- Today's number follows the dates, and the audit log says what was done.
create function private.pms_rooms_changed(p_org uuid, p_location uuid, p_changes jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.pms_connections;
  v_last integer := (select h.rooms from private.fin_rooms_to_sell h where h.location_id = p_location order by h.from_day desc limit 1);
begin
  select * into c from public.pms_connections x where x.location_id = p_location;
  if c.mode = 'live' and c.rooms_to_sell is distinct from v_last then perform public.pms_set_rooms(p_location, v_last); end if;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'pms_connection', c.id, p_changes);
end;
$$;

-- The saved numbers and the day each starts. The first one counts for every day before the second.
create function public.pms_rooms_dates(p_location uuid)
returns table (from_day date, rooms integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_pms_manage(p_location);
  return query select h.from_day, h.rooms from private.fin_rooms_to_sell h where h.location_id = p_location order by h.from_day;
end;
$$;

create or replace function private.fin_count_month(p_org uuid, p_location uuid, p_month date)
returns jsonb
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  v_m0 constant date := date_trunc('month', p_month)::date;
  -- today is not over
  v_last constant date := least((v_m0 + interval '1 month - 1 day')::date, private.org_today(p_org) - 1);
  v_ends constant time := (private.fin_settings_of(p_org)).day_ends_at;
begin
  return (
    select jsonb_build_object(
      'days', greatest(0, v_last - v_m0 + 1),
      -- practice data is made up, so it is no record
      'rooms_state', case when c.id is null then 'not_connected' when s.unknown then 'no_rooms_to_sell' else 'known' end,
      'rooms_available', case when c.id is not null and not s.unknown then s.rooms end,
      'rooms_sold', case when c.id is not null then r.sold end, 'rooms_missing', case when c.id is not null then greatest(0, v_last - v_m0 + 1) - r.days end,
      'covers_state', case when not f.takings then 'not_takings' when k.days = 0 then 'none' else 'known' end,
      'covers', case when f.takings and k.days > 0 then k.covers end, 'covers_missing', case when f.takings then k.without + gaps.days end,
      'hours_state', case when w.owner = 'clock' and w.connected then 'known' else 'not_clocked' end,
      'minutes', case when w.owner = 'clock' and w.connected
                      then (select coalesce(sum(x.minutes), 0)::bigint from private.fin_wage_people(p_org, p_location, v_m0) x) end)
    from (select 1) one
    left join public.pms_connections c on c.location_id = p_location and c.organisation_id = p_org and c.mode = 'live' and private.module_enabled(p_org, 'pms')
    -- the number of each day; in a month that has not had a day yet, the one of its first
    cross join lateral (select coalesce(sum(h.rooms) filter (where d.day <= v_last), 0)::bigint as rooms, bool_or(h.rooms is null) as unknown
                        from (select g::date as day from generate_series(v_m0, greatest(v_last, v_m0), interval '1 day') g) d
                        left join lateral (select x.rooms from private.fin_rooms_to_sell x where x.location_id = p_location and x.from_day <= d.day
                                           order by x.from_day desc limit 1) h on true) s
    cross join lateral (select coalesce(sum(d.inhouse_rooms), 0)::bigint as sold, count(*)::integer as days from public.pms_daily_figures d
                        where d.organisation_id = p_org and d.location_id = p_location and d.source <> 'practice' and d.day between v_m0 and v_last) r
    -- covers come with the takings. Sales typed for a month have none, and takings beside them could be a few days only.
    cross join lateral (select (s.owner = 'takings' or (s.owner = 'typed' and not s.chosen))
                          and (s.chosen or not exists (select 1 from private.fin_sales y where y.location_id = p_location and y.figure = 'sales_food_drink' and y.month = v_m0)) as takings
                        from private.fin_source(p_org, p_location, 'sales_food_drink', v_m0) s) f
    cross join lateral (
      -- a day counts only from one system, and when all of its sales have covers
      select count(*)::integer as days, coalesce(sum(g.covers), 0)::bigint as covers, count(*) filter (where g.part)::integer as without
      from (select t.day, sum(t.covers) as covers, bool_or(t.covers is null and t.net_pence <> 0) or count(distinct t.source) > 1 as part
            from private.fin_takings(p_org, p_location, 'food_drink', v_m0, v_last, v_ends) t group by t.day) g) k
    cross join lateral (select count(*)::integer as days from private.fin_days_without_takings(p_org, p_location, v_m0) d where 'sales_food_drink' = any (d.sales)) gaps
    cross join lateral private.fin_source(p_org, p_location, 'wages', v_m0) w);
end;
$$;

create function public.fin_key_counts(p_org uuid, p_location uuid, p_month date)
returns table (location_id uuid, days integer,
               rooms_state text, rooms_available bigint, rooms_sold bigint, rooms_missing integer,
               covers_state text, covers bigint, covers_missing integer,
               hours_state text, minutes bigint)
language plpgsql security definer set search_path = '' set jit = 'off' as $$
#variable_conflict use_column
declare
  v_m0 constant date := date_trunc('month', p_month)::date;
  v_pay boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_month, p_month, 1);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return query
  select z.location_id, x.days, x.rooms_state, x.rooms_available, x.rooms_sold, x.rooms_missing, x.covers_state, x.covers, x.covers_missing,
    case when v_pay or h.shown then x.hours_state else 'hidden' end, case when v_pay or h.shown then x.minutes end
  from private.fin_scope(p_org, p_location, v_m0, v_m0) z
  left join private.fin_latest_months(p_org) m on m.location_id = z.location_id and m.month = z.month and m.status = 'locked'
  -- the amounts together are the total when the row for the rest is not hidden. Without wages the hours are those of agency staff: never beside their bill
  cross join lateral (select exists (select 1 from private.fin_releases r cross join lateral jsonb_populate_recordset(null::private.fin_row, r.cells) k
                                     where r.month_id = m.id having count(k.amount_pence) > 0 and not bool_or(k.area = 'all' and k.status = 'hidden') and not bool_or(k.source = 'nothing_spent'))
                        and m.counts is not null and coalesce(private.fin_sees_wage_totals(p_org), false) as shown) h
  cross join lateral jsonb_to_record(coalesce(m.counts, private.fin_count_month(p_org, z.location_id, v_m0)))
    as x(days integer, rooms_state text, rooms_available bigint, rooms_sold bigint, rooms_missing integer, covers_state text, covers bigint, covers_missing integer,
         hours_state text, minutes bigint)
  where z.location_id is not null
  order by z.location_id;
end;
$$;

revoke all on function public.fin_key_counts(uuid, uuid, date), public.pms_set_rooms_from(uuid, integer, date), public.pms_remove_rooms_from(uuid, date), public.pms_rooms_dates(uuid), private.pms_rooms_changed(uuid, uuid, jsonb), private.fin_count_month(uuid, uuid, date),
  private.fin_keep_rooms_to_sell() from public, anon, authenticated;
grant execute on function public.fin_key_counts(uuid, uuid, date), public.pms_set_rooms_from(uuid, integer, date), public.pms_remove_rooms_from(uuid, date), public.pms_rooms_dates(uuid) to authenticated;
