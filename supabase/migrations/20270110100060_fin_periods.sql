-- Taventra Hub · Finance Part 1 (6/8): closing a month, pay privacy, and reading the profit and loss (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 6. Rulings: 2026-12-26-finance-part-1-review.md.
--
--  * public.fin_profit_and_loss() is the only way out for the monthly rows. It works out any month that was never
--    worked out or is out of date before it answers, so an empty answer never looks like £0, and says when each month was
--    worked out. A first read of many months takes a while: a page should call fin_refresh() a month at a time first.
--  * A month is open, provisional or locked. Locking keeps a copy of the rows; the month then shows that copy, and
--    "changed since locking" if its records would now give something else. A month with something missing or not connected,
--    with a source still to choose, or that has not ended cannot be locked. Days without takings of a type of sales that is
--    normally sold on them must be confirmed, and are kept with the lock. Reopening needs finance.manage and a reason. Every change is a new version; none is removed.
--    The business's own costs are locked apart from the properties'.
--  * The database returns at most 1,000 rows at a time to a browser: a year for several properties can pass that, so
--    callers read it in pages. The order is fixed (month, property, line, part of the business).
--
-- Pay privacy (owner, 26/12/2026). Somebody without pay access never gets a figure worked out from pay as it is now:
--  * pay.manage with two-step sign-in reads everything.
--  * Without it and without finance.wage_totals: no wages, employer costs or agency from the clock or the accounts, and no
--    total that holds them. An agency's own bill is a bill, and shows.
--  * With finance.wage_totals: the release of a closed month (private.fin_releases) and nothing else. Closing a month with pay access
--    makes it, in the same transaction. When somebody without pay access closed the month, public.fin_release_wages() makes it later.
--    Until then every place and month has the same rows, "not_released", for the whole and for every part, whether it has pay or not.
--  * One release for each place and month, for ever. Once that month is reopened, its wages stay hidden from these readers, also after it is
--    closed again ("reopened"): two totals of the same month, before and after a change, give away whose pay changed. Only somebody with pay access can
--    reopen or close such a month. Releases are never removed, so archiving, other sources and switching the module off start nothing afresh.
--
-- What a release tells is decided once, by private.fin_release(), for one property (or the business itself) and month:
--  * One amount for each part of the business (wages and employer costs together), and one for all the hidden parts and the clocked agency
--    staff. Every amount needs min_pay_group people who are paid in that amount and nowhere else in the business that month. So whatever is added
--    or subtracted, those people stay in the result. The parts with the fewest people are hidden first; then the total. What is hidden is
--    stored without its amount. Agency staff are a sum of their own: the agency's bill can tell what they cost.
--  * That holds only when all releases of a month tell the same records. So a place whose month is released later stays hidden ("pay_changed") when the
--    clocked pay of a place released before is not what it was: people who were moved in between would be in both. No list of people is kept for this:
--    the closed amounts are compared with the records, with the pension percentage they were closed with: another one in the settings is nobody's pay.
--  * People and amounts are read by one statement, so a change saved at that moment is in both or in none.
--  * Wages typed or taken from accounts are one amount, told only when the entry says that it is for enough people (private.fin_typed_people,
--    private.fin_account_people).
--  * The business's own typed wages or accounts could hold the pay of its properties too. So a month tells either that amount or
--    amounts of properties, whichever was released first.
--  * NOT covered, and said where the permission is given: comparing months; one person who earns most of a group; people who share what they know.
-- Tests: supabase/tests/fin_periods_test.sql, fin_wages_test.sql, fin_pay_switches_test.sql, src/modules/finance/statement.test.ts.

create table private.fin_months (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself
  month date not null check (extract(day from month) = 1),
  version integer not null check (version >= 1),
  status text not null check (status in ('open', 'provisional', 'locked')),
  rows jsonb,
  typed_people integer,                   -- for how many people somebody said that the typed wages are, when it was locked (private.fin_typed_people)
  account_people integer,                 -- the same for the wages in the accounts (private.fin_account_people)
  pension_bp integer,                     -- the pension percentage that its employer costs were worked out with
  missing_days date[],                    -- days without takings that closed_by confirmed when locking
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz not null default now(),
  reason text check (char_length(btrim(reason)) between 2 and 300),
  constraint fin_months_once unique nulls not distinct (organisation_id, location_id, month, version),
  counts jsonb,                           -- private.fin_count_month() when it was locked; holds hours, so it follows the wages (100)
  constraint fin_months_rows_check check ((status = 'locked') = (rows is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_months_location_idx on private.fin_months (location_id, organisation_id);
create index fin_months_closed_by_idx on private.fin_months (closed_by);

-- What readers with finance.wage_totals and without pay access are told about the pay of a closed month. Written once for each place and month, never changed
-- or removed: it also says that the month was given out.
create table private.fin_releases (
  month_id uuid primary key references private.fin_months (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  cells jsonb not null,                   -- private.fin_row, as they read it: a hidden one has a reason and no amount
  released_by uuid references public.profiles (id) on delete set null,
  released_at timestamptz not null default now()
);
create index fin_releases_organisation_idx on private.fin_releases (organisation_id);
create index fin_releases_released_by_idx on private.fin_releases (released_by);

alter table private.fin_months enable row level security;
alter table private.fin_releases enable row level security;
revoke all on private.fin_months, private.fin_releases from public, anon, authenticated;

-- Rooms, covers and hours of one month at a property, as jsonb: kept with a closed month, like its amounts. Completed in 100.
create function private.fin_count_month(p_org uuid, p_location uuid, p_month date)
returns jsonb
language sql stable security definer set search_path = '' as $$ select null::jsonb; $$;

create function private.fin_latest_months(p_org uuid)
returns setof private.fin_months
language sql stable security definer set search_path = '' as $$
  select distinct on (m.location_id, m.month) m.* from private.fin_months m
  where m.organisation_id = p_org order by m.location_id, m.month, m.version desc;
$$;

create or replace function private.fin_month_locked(p_org uuid, p_location uuid, p_from date, p_to date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_latest_months(p_org) m
                 where m.location_id is not distinct from p_location and m.status = 'locked'
                   and m.month between date_trunc('month', p_from)::date and p_to);
$$;

create function private.fin_rows_of(p_org uuid, p_location uuid, p_month date)
returns setof private.fin_row
language sql stable security definer set search_path = '' as $$
  select r.location_id, r.month, r.area, r.line, r.amount_pence, r.status, r.source
  from private.fin_month_rows r
  where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = p_month;
$$;

-- The clocked pay of a place and month as private.fin_work_out_month() stores it, from the records as they are, with this pension percentage (null: the one in the settings).
create function private.fin_clock_pay(p_org uuid, p_location uuid, p_month date, p_pension_bp integer)
returns table (area text, line text, pence bigint)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  select coalesce(w.area, k.area), coalesce(w.line, k.line), coalesce(w.pence, 0) + coalesce(k.credit_pence, 0)
  from private.fin_wage_rows(p_org, p_location, p_month, p_pension_bp) w
  full join (select c.* from private.fin_cost_rows(p_org, p_location, p_month) c cross join lateral private.fin_source(p_org, p_location, private.fin_line_figure(c.line), p_month) f
             where private.fin_line_figure(c.line) in ('wages', 'agency') and c.credit_pence <> 0 and f.owner = 'clock' and f.connected and not f.chosen) k on k.area = w.area and k.line = w.line;
$$;

-- Whether the clocked pay in the rows of a month is what the records say now. p_pension_bp: the percentage the rows were made with. Another one in the settings
-- is nobody's pay, and must not look like a change of it.
create function private.fin_clock_same(p_org uuid, p_location uuid, p_month date, p_rows jsonb, p_pension_bp integer default null)
returns boolean
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with a as materialized (select r.area, r.line, r.amount_pence as pence, r.source from jsonb_populate_recordset(null::private.fin_row, p_rows) r),
  k as (select a.area, a.line, a.pence from a where a.line in ('wages', 'employer_costs', 'agency') and a.source like 'clock%'),
  l as materialized (select * from private.fin_clock_pay(p_org, p_location, p_month, p_pension_bp))
  select exists (select 1 from a where a.source ~ '^accounts' or a.source = 'not_in_accounts')
      or not exists ((select * from k except select * from l) union all (select * from l except select * from k));
$$;

-- How many people have clocked pay in which parts (a) of a place: rooms 1, food_drink 2, events 4, spa 8, other 16, shared 32, agency staff 64;
-- 128: somewhere else in the business too, or in an amount that somebody typed.
create function private.fin_pay_groups(p_org uuid, p_location uuid, p_month date, p_rows jsonb)
returns table (a integer, n integer)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with clocked as (
    select coalesce(bool_or(r.line = 'wages'), false) as wages, coalesce(bool_or(r.line = 'agency'), false) as agency
    from jsonb_populate_recordset(null::private.fin_row, p_rows) r where r.source like 'clock%' and r.amount_pence is not null
  ), one as (
    select bit_or(case when x.location_id is not distinct from p_location and case when x.agency then c.agency else c.wages end
      then case when x.agency then 64 else 1 << (array_position(array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared'], x.area) - 1) end else 128 end) as a
    from clocked c cross join private.fin_wage_parts(p_org, p_month) x where coalesce(x.wages_pence, 0) + coalesce(x.employer_pence, 0) > 0 group by x.membership_id
  )
  select one.a, count(*)::integer from one group by one.a;
$$;

-- Which amounts can be told: the parts in shown each on its own, and with total the rest in one amount (all the hidden parts, and agency staff). Every amount
-- needs p_limit people who are in no other one. The first that is safe: with the total, with as many parts as possible, and without the smallest ones.
create function private.fin_choose(p_groups jsonb, p_all integer, p_clocked boolean, p_limit integer, out shown integer, out total boolean)
language sql immutable set search_path = '' set jit = 'off' as $$
  with g as materialized (select x.a, x.n from jsonb_to_recordset(p_groups) x(a integer, n integer)), c as (
    select s.s as shown, t.t as total,
      array_remove(array(select 1 << b from generate_series(0, 5) b where s.s & (1 << b) <> 0) || case when t.t and p_all & ~s.s <> 0 then p_all & ~s.s end || case when t.t and p_clocked then 64 end, null) as pieces
    from generate_series(0, 63) s(s) cross join unnest(array[true, false]) t(t) where s.s & ~p_all = 0 and (t.t or s.s <> 0)
  )
  select coalesce(max(x.shown), 0), coalesce(bool_or(x.total), false) from (
    select c.shown, c.total from c
    where not exists (select 1 from unnest(c.pieces) p where (select coalesce(sum(g.n), 0) from g where g.a & p <> 0 and g.a & ((select bit_or(y) from unnest(c.pieces) y) | 128) & ~p = 0) < p_limit)
    order by c.total desc, bit_count(c.shown::bit(6)) desc, (select sum(g.n) from g where g.a & c.shown <> 0) desc, c.shown desc limit 1) x;
$$;

-- What a release tells in one word, from the cells: 'shown', or 'hidden' or 'partly' (the total of all wages is hidden, and some part shows) and why.
create function private.fin_release_says(p_cells jsonb)
returns text
language sql immutable set search_path = '' as $$
  select coalesce((select case when exists (select 1 from jsonb_array_elements(p_cells) y where y ->> 'amount_pence' is not null) then 'partly ' else 'hidden ' end || (x ->> 'source')
                   from jsonb_array_elements(p_cells) x where x ->> 'area' = 'all' and x ->> 'amount_pence' is null), 'shown');
$$;

-- Makes the release of one closed month (see the header). The caller has checked for pay access and holds private.fin_lock. Returns what it tells
-- (private.fin_release_says), or 'given': there is one already. Null, and nothing is made: the records are not what the month was closed with.
create function private.fin_release(p_id uuid)
returns text
language plpgsql security definer set search_path = '' set jit = 'off' as $$
declare
  v_parts constant text[] := array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared'];
  m private.fin_months;
  v_rows private.fin_row[]; v_nothing boolean;
  v_limit integer; v_groups jsonb; v_same boolean; v_others boolean; v_agency integer; v_n integer[]; v_typed boolean; v_wages boolean; v_accounts boolean; v_clocked boolean;
  v_all integer; v_shown integer := 0; v_total boolean := false; v_why text; v_cells jsonb; v_beside boolean;
begin
  select * into strict m from private.fin_months x where x.id = p_id;
  if exists (select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id
             where o.organisation_id = m.organisation_id and o.month = m.month and o.location_id is not distinct from m.location_id) then return 'given'; end if;
  v_limit := (private.fin_settings_of(m.organisation_id)).min_pay_group;

  -- one statement, so one moment: the people, and whether every amount told for this month is still theirs
  select private.fin_clock_same(m.organisation_id, m.location_id, m.month, m.rows, m.pension_bp),
    not exists (select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id
                where o.organisation_id = m.organisation_id and o.month = m.month and not private.fin_clock_same(o.organisation_id, o.location_id, o.month, o.rows, o.pension_bp)),
    (select coalesce(jsonb_agg(g), '[]') from private.fin_pay_groups(m.organisation_id, m.location_id, m.month, m.rows) g)
  into v_same, v_others, v_groups;
  if not v_same then return null; end if;

  -- wages that somebody said were nothing are nobody's pay
  v_rows := array(select r from jsonb_populate_recordset(null::private.fin_row, m.rows) r where private.fin_is_pay(r) and r.source <> 'nothing_spent');
  v_nothing := exists (select 1 from jsonb_populate_recordset(null::private.fin_row, m.rows) r where r.line = 'wages' and r.source = 'nothing_spent');
  select coalesce(bool_or(u.line <> 'agency' and u.source not like 'clock%'), false), coalesce(bool_or(u.line in ('wages', 'employer_costs')), false), coalesce(bool_or(u.source like 'accounts%'), false),
    coalesce(bool_or(u.line = 'agency' and u.source like 'clock%'), false), coalesce(bit_or(1 << (array_position(v_parts, u.area) - 1)) filter (where u.line in ('wages', 'employer_costs')), 0)
  into v_typed, v_wages, v_accounts, v_clocked, v_all from unnest(v_rows) u;
  v_agency := (select coalesce(sum(p.n), 0) from jsonb_to_recordset(v_groups) p(a integer, n integer) where p.a = 64);
  v_n := array(select (select coalesce(sum(p.n), 0) from jsonb_to_recordset(v_groups) p(a integer, n integer) where p.a & (1 << g) <> 0)::integer from generate_series(0, 5) g order by g);

  -- the business's own pay is told as one sum, which could hold this property's
  v_beside := m.location_id is not null and exists (select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id cross join lateral jsonb_populate_recordset(null::private.fin_row, r.cells) k
    where o.organisation_id = m.organisation_id and o.month = m.month and o.location_id is null and k.amount_pence is not null and k.source in ('typed_combined', 'accounts_combined'));

  if v_accounts or v_typed then
    v_why := case when v_accounts and not v_wages then 'accounts_agency' when case when v_accounts then m.account_people else m.typed_people end is null then case when v_accounts then 'people_not_entered' else 'people_not_typed' end
      when case when v_accounts then m.account_people else m.typed_people end < v_limit then 'few_people'
      when v_clocked and v_agency < v_limit then 'few_agency'
      when v_clocked and not v_others then 'pay_changed'
      when m.location_id is null and exists (select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id cross join lateral jsonb_populate_recordset(null::private.fin_row, r.cells) k
        where o.organisation_id = m.organisation_id and o.month = m.month and o.location_id is not null and k.amount_pence is not null and k.source <> 'nothing_spent') then 'property_pay_recorded'
      when v_beside then 'business_pay_shown' end;
    v_total := v_why is null;
  elsif cardinality(v_rows) > 0 then
    v_why := case when v_beside then 'business_pay_shown' when not v_others then 'pay_changed' when v_clocked and v_agency < v_limit then 'few_agency' else 'few_people' end;
    if not v_beside and v_others then
      select q.shown, q.total into v_shown, v_total from private.fin_choose(v_groups, v_all, v_clocked, v_limit) q;
    end if;
  end if;

  with g as (
    select r.area, case when r.line = 'agency' then r.line else 'wages' end as line, sum(r.amount_pence)::bigint as pence, bool_or(r.status = 'estimate') as estimate,
      r.line <> 'agency' and (1 << (array_position(v_parts, r.area) - 1)) & v_shown <> 0 as shown
    from unnest(v_rows) r group by 1, 2, 5
  ), f as (
    select g.area, g.line, case when g.shown then g.pence end as pence, case when not g.shown then 'hidden' when g.estimate then 'estimate' else 'ok' end as status,
      case when g.shown then 'pay_combined' when v_accounts then 'accounts_pay' when v_typed then 'typed_pay' when g.line = 'agency' then 'clocked_agency'
           when v_n[array_position(v_parts, g.area)] < v_limit then 'few_people' when v_total then 'hidden_with_others' else v_why end as source
    from g
    union all
    select 'all', 'wages', case when v_total then sum(g.pence)::bigint end, case when not v_total then 'hidden' when bool_or(g.estimate) then 'estimate' else 'ok' end,
      case when not v_total then v_why when v_accounts then 'accounts_combined' when v_typed then 'typed_combined' else 'pay_combined' end
    from g where not g.shown having count(*) > 0
    union all
    select 'all', 'wages', 0, 'ok', 'nothing_spent' where v_nothing and cardinality(v_rows) = 0
  )
  select coalesce(jsonb_agg(to_jsonb(row(m.location_id, m.month, f.area, f.line, f.pence, f.status, f.source)::private.fin_row)), '[]') into v_cells from f;
  insert into private.fin_releases (month_id, organisation_id, cells, released_by) values (m.id, m.organisation_id, v_cells, (select auth.uid()));
  return private.fin_release_says(v_cells);
end;
$$;

-- p_location null: the business itself and every property, for somebody who covers them all.
-- source says where an amount comes from, or why there is none. month_status and the columns after it are the same on every row of a property and month.
-- worked_out_at: when the amounts were taken from the records (for a locked month: when it was locked).
-- lock_missing_days: how many days without takings were confirmed when the month was locked. Null for a month that is not
-- locked (ask fin_missing_days) and for the business itself, which has no takings.
-- wage_totals: whether readers with finance.wage_totals were given the wages of this month: "none" (never), "shown" (they read them now), "partly" (some parts, not
-- the total), "hidden" (they were told that all are hidden), or "ended" (the month was reopened after that, so they are hidden for good). Without either permission
-- the middle ones say "shown".
create function public.fin_profit_and_loss(p_org uuid, p_location uuid default null, p_from date default null, p_to date default null)
returns table (location_id uuid, month date, area text, line text, amount_pence bigint, status text, source text,
               month_status text, changed_since_lock boolean, worked_out_at timestamptz, lock_missing_days integer, wage_totals text)
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
#variable_conflict use_column
declare
  v_pay boolean;
  v_totals boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  v_totals := coalesce(private.fin_sees_wage_totals(p_org), false);
  begin
    perform private.fin_ensure(p_org, p_location, p_from, p_to, null);
  exception when lock_not_available then
    raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
  end;

  return query
  with z as (
    select x.location_id, x.month, coalesce(m.status, 'open') as status, m.rows, m.closed_at, m.missing_days, run.worked_out_at as run_at, m.status = 'locked' and w.month_id is not null as released, w.cells,
      exists (select 1 from private.fin_releases g join private.fin_months h on h.id = g.month_id where h.organisation_id = p_org and h.location_id is not distinct from x.location_id and h.month = x.month) as given_out
    from private.fin_scope(p_org, p_location, p_from, p_to) x
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from x.location_id and m.month = x.month
    left join private.fin_releases w on w.month_id = m.id
    left join private.fin_month_runs run on run.organisation_id = p_org and run.location_id is not distinct from x.location_id and run.month = x.month
  ), w as materialized (
    select z.*, case when z.status = 'locked' then array(select k from jsonb_populate_recordset(null::private.fin_row, z.rows) k) end as kept,
      array(select l from private.fin_rows_of(p_org, z.location_id, z.month) l) as live
    from z
  ), c as materialized (
    select w.*,
      exists (select 1 from unnest(coalesce(w.kept, w.live)) a where a.source ~ '^accounts' or a.source = 'not_in_accounts') as accounts, w.status = 'locked' and exists (
        -- pay is left out for readers who cannot see it: "nothing has changed" could confirm a guess
        (select a.area, a.line, a.amount_pence, a.status from unnest(w.kept) a where v_pay or a.line not in ('wages', 'employer_costs', 'agency', 'accounts_not_matched')
         except select b.area, b.line, b.amount_pence, b.status from unnest(w.live) b)
        union all
        (select b.area, b.line, b.amount_pence, b.status from unnest(w.live) b where v_pay or b.line not in ('wages', 'employer_costs', 'agency', 'accounts_not_matched')
         except select a.area, a.line, a.amount_pence, a.status from unnest(w.kept) a)) as changed
    from w
  )
  select c.location_id, c.month, f.area, f.line, f.amount_pence, f.status, f.source, c.status, c.changed,
    case when c.status = 'locked' then c.closed_at else c.run_at end,
    case when c.status = 'locked' and c.location_id is not null then coalesce(cardinality(c.missing_days), 0) end, case when c.released then case when v_pay or v_totals then split_part(private.fin_release_says(c.cells), ' ', 1) else 'shown' end when c.given_out then 'ended' else 'none' end
  from c cross join lateral (
    select a.* from unnest(coalesce(c.kept, c.live)) a where v_pay
    union all
    select b.* from unnest(coalesce(c.kept, c.live)) b where not v_pay and not private.fin_is_pay(b)
    union all
    -- accounts that nobody has matched could be wages
    select b.location_id, b.month, b.area, b.line, null, 'hidden', b.line from unnest(coalesce(c.kept, c.live)) b where not v_pay and b.line = 'accounts_not_matched'
    union all
    select k.* from jsonb_populate_recordset(null::private.fin_row, c.cells) k where not v_pay and v_totals and c.released
    union all
    -- no release: the whole and every part are hidden, by place and month alone. Never by what is in them: a part with wages and nothing else would seem to have none.
    select c.location_id, c.month, a.a, 'wages', null, 'hidden', case when c.given_out then 'reopened' else 'not_released' end
    from unnest(array['all', 'rooms', 'food_drink', 'events', 'spa', 'other', 'shared']) a(a) where not v_pay and v_totals and not c.released
    union all
    select c.location_id, c.month, a.a, 'wages', null, 'hidden', 'no_wage_totals'
    from (select b.area as a from unnest(coalesce(c.kept, c.live)) b where private.fin_is_pay(b) union select 'all' from unnest(coalesce(c.kept, c.live)) b where private.fin_is_pay(b)) a where not v_pay and not v_totals
  ) f
  left join private.fin_lines l on l.key = f.line
  -- the accounts of the whole business are the whole business: nothing of its properties is added
  where p_location is not null or c.location_id is null or not exists (select 1 from c b where b.location_id is null and b.month = c.month and b.accounts)
  order by c.month, c.location_id nulls last, l.sort, f.area, f.status;
end;
$$;

-- What a release tells is for good. When it would hide the wages, or their total, the person is told first, and nothing is changed. p_hidden: what they were told.
create function private.fin_accept_hidden(p_says text, p_hidden text)
returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_says ~ '^(hidden|partly) ' and p_says is distinct from p_hidden then
    raise exception 'The wages of this month would stay hidden from people with "See wage totals", for good. Confirm that first.' using errcode = '22023', detail = 'wages_hidden:' || p_says;
  end if;
end;
$$;

-- p_confirm_missing_days: needed to lock a month with days without takings that are not marked closed. The error's detail lists them.
-- p_hidden: see private.fin_accept_hidden(). The error's detail is "wages_hidden:" and what to send.
create function public.fin_set_month_status(p_org uuid, p_location uuid, p_month date, p_status text, p_reason text, p_confirm_missing_days boolean default false, p_hidden text default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  o private.fin_months;
  v_from text;
  v_missing text;
  v_rows jsonb; v_counts jsonb; v_typed integer; v_accounts integer; v_pension integer; v_same boolean := false;
  v_days date[];
  v_id uuid; v_says text;
  v_reason constant text := nullif(btrim(p_reason), '');
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if m0 is null or p_status is null or p_status not in ('open', 'provisional', 'locked') then
    raise exception 'Choose a month, and open, provisional or closed.' using errcode = '22023';
  end if;
  perform private.fin_check_months(p_org, m0, m0, 1);
  -- always in this order: working months out, then saving
  perform pg_advisory_xact_lock(private.fin_refresh_key(p_org));
  perform private.fin_lock(p_org);
  select * into o from private.fin_latest_months(p_org) m where m.location_id is not distinct from p_location and m.month = m0;
  v_from := coalesce(o.status, 'open');
  if exists (select 1 from private.fin_releases r join private.fin_months m on m.id = r.month_id where m.organisation_id = p_org and m.location_id is not distinct from p_location and m.month = m0)
     and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'The wage totals of this month were decided. Only somebody who can see pay can reopen or close it.' using errcode = '42501';
  end if;
  if v_from = p_status then raise exception 'The month already has this status.' using errcode = '22023'; end if;
  if v_from = 'locked' then
    perform private.require_finance(p_org, 'finance.manage', p_location);
    if v_reason is null then raise exception 'Say why the month is reopened.' using errcode = '22023'; end if;
  end if;
  if char_length(v_reason) < 2 then raise exception 'Give a reason of at least 2 letters.' using errcode = '22023'; end if;
  if char_length(v_reason) > 300 then raise exception 'The reason can have up to 300 letters.' using errcode = '22023'; end if;
  if p_status = 'locked' then
    if m0 >= date_trunc('month', private.org_today(p_org)) then
      raise exception 'A month can be closed once it has ended.' using errcode = '22023';
    end if;
    -- again when hours or pay were changed at that moment: everything that is kept comes from one statement
    for i in 1..3 loop
      perform private.fin_work_out_month(p_org, p_location, m0);
      select string_agg(distinct r.line, ', ') into v_missing from private.fin_rows_of(p_org, p_location, m0) r where r.status in ('choose_source', 'missing', 'not_connected') or r.line = 'accounts_not_matched';
      if v_missing is not null then
        raise exception 'This month cannot be closed yet: some figures are missing, not connected or need a choice.' using errcode = '22023', detail = v_missing;
      end if;
      if p_location is not null and not private.fin_has_accounts(p_org, p_location, m0) then
        v_days := nullif(array(select d.day from private.fin_days_without_takings(p_org, p_location, m0) d), '{}');
        if v_days is not null and not coalesce(p_confirm_missing_days, false) then
          raise exception 'Some days have no takings for sales that are usually made on them. Add them, mark the days as closed, or confirm that the month is right without them.'
            using errcode = '22023', detail = array_to_string(v_days, ', ');
        end if;
      end if;
      select k.k, private.fin_clock_same(p_org, p_location, m0, k.k), case when p_location is not null then private.fin_count_month(p_org, p_location, m0) end,
        private.fin_typed_people(p_org, p_location, m0), private.fin_account_people(p_org, p_location, m0), (private.fin_settings_of(p_org)).pension_bp
      into v_rows, v_same, v_counts, v_typed, v_accounts, v_pension from (select coalesce(jsonb_agg(to_jsonb(r)), '[]') as k from private.fin_rows_of(p_org, p_location, m0) r offset 0) k;
      exit when v_same;
    end loop;
    if not v_same then raise lock_not_available; end if;
  end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, typed_people, account_people, pension_bp, counts, missing_days, closed_by, reason)
  values (p_org, p_location, m0, coalesce(o.version, 0) + 1, p_status, v_rows, v_typed, v_accounts, v_pension, v_counts, v_days,
          (select auth.uid()), v_reason) returning id into v_id;
  if p_status = 'locked' and private.fin_sees_pay(p_org) then
    v_says := private.fin_release(v_id);
    if v_says is null then raise lock_not_available; end if;
    perform private.fin_accept_hidden(v_says, p_hidden);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['status'] || case when v_days is not null then array['missing_days'] end);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$$;

-- Gives the wage totals of a closed month to readers with finance.wage_totals, when somebody without pay access closed it.
create function public.fin_release_wages(p_org uuid, p_location uuid, p_month date, p_hidden text default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare v_id uuid; v_says text;
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if not coalesce(private.fin_sees_pay(p_org), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_lock(p_org);
  select m.id into v_id from private.fin_latest_months(p_org) m
  where m.location_id is not distinct from p_location and m.month = date_trunc('month', p_month)::date and m.status = 'locked';
  if v_id is null then raise exception 'Close the month first.' using errcode = '22023'; end if;
  if exists (select 1 from private.fin_releases r join private.fin_months m on m.id = r.month_id
             where m.organisation_id = p_org and m.location_id is not distinct from p_location and m.month = date_trunc('month', p_month)::date) then raise exception 'The wage totals of this month are given out already.' using errcode = '22023'; end if;
  v_says := private.fin_release(v_id);
  if v_says is null then
    raise exception 'Hours or pay have changed since this month was closed. Reopen it and close it again: the wage totals are given out then.' using errcode = '22023';
  end if;
  perform private.fin_accept_hidden(v_says, p_hidden);
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['wages_released']);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$$;

revoke all on function private.fin_count_month(uuid, uuid, date), private.fin_latest_months(uuid), private.fin_month_locked(uuid, uuid, date, date), private.fin_rows_of(uuid, uuid, date),
  private.fin_clock_pay(uuid, uuid, date, integer), private.fin_clock_same(uuid, uuid, date, jsonb, integer), private.fin_pay_groups(uuid, uuid, date, jsonb), private.fin_choose(jsonb, integer, boolean, integer), private.fin_release(uuid), private.fin_release_says(jsonb), private.fin_accept_hidden(text, text),
  public.fin_release_wages(uuid, uuid, date, text), public.fin_profit_and_loss(uuid, uuid, date, date),
  public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.fin_profit_and_loss(uuid, uuid, date, date), public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text), public.fin_release_wages(uuid, uuid, date, text) to authenticated;
