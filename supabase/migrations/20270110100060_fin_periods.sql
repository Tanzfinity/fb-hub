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
--    makes it, in the same transaction. When somebody without pay access closed the month, public.fin_release_wages() makes it later, from
--    what the month was closed with. Until then every place and month has the same row, "not_released", whether it has pay or not.
--  * Nothing works a release out again. A month that has one is reopened, and closed again, with pay access only. While it is open there is none.
--
-- What a release tells is decided once, by private.fin_release(), for one property (or the business itself) and month:
--  * One amount for each part of the business (wages and employer costs together), and one for all the hidden parts and the clocked agency
--    staff. private.fin_few() looks at every sum that can be made of them: any two may only differ by the pay of nobody or of min_pay_group
--    people or more. The parts with the fewest people are hidden first; then the total. What is hidden is stored without its amount.
--  * Only people whose pay is in the amount count. Agency staff are never counted beside employees: the agency's bill can tell what they cost.
--  * The same rule against everything that was ever released for that month, here or at a property that shares a person with this one: a
--    release made again tells what changed only when the pay of enough people did. People who only moved to another property don't make up the number.
--  * Wages typed or taken from accounts are one amount, told only when the entry says that it is for enough people (private.fin_typed_people,
--    private.fin_account_people). Nobody knows whose pay changes in them, so another amount later stays hidden.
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
  pay jsonb,                              -- whose pay is in the rows, without amounts: private.fin_pay_copy() when it was locked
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

-- What readers with finance.wage_totals and without pay access are told about the pay of a closed month. Written once, never changed.
create table private.fin_releases (
  month_id uuid primary key references private.fin_months (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  cells jsonb not null,                   -- private.fin_row, as they read it: a hidden one has a reason and no amount
  pieces integer[],                       -- the sets of parts whose pay it tells (private.fin_few); null: one sum from bills or accounts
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

-- Whose pay is in the rows of a month, for private.fin_release(). No amounts: a fingerprint says whether the pay of somebody is the same as in another
-- copy. people: p; a: the parts (rooms 1, food_drink 2, events 4, spa 8, other 16, shared 32, agency staff 64; 0: paid elsewhere in the business);
-- h: a fingerprint of their pay in each set of their parts; g: of all their pay in the business. typed, accounts: how many people somebody entered.
create function private.fin_pay_copy(p_org uuid, p_location uuid, p_month date)
returns jsonb
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with clocked as (
    select coalesce(bool_or(r.line = 'wages'), false) as wages, coalesce(bool_or(r.line = 'agency'), false) as agency
    from private.fin_rows_of(p_org, p_location, p_month) r where r.source like 'clock%' and r.amount_pence is not null
  ), w as materialized (
    select x.membership_id as p, coalesce(x.wages_pence, 0) + coalesce(x.employer_pence, 0) as pay,
      case when x.location_id is not distinct from p_location and case when x.agency then c.agency else c.wages end
           then case when x.agency then 64 else 1 << (array_position(array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared'], x.area) - 1) end else 0 end as bit
    from clocked c cross join private.fin_wage_parts(p_org, p_month) x where coalesce(x.wages_pence, 0) + coalesce(x.employer_pence, 0) > 0
  ), one as (
    select w.p, bit_or(w.bit) as a, md5(w.p::text || round(sum(w.pay), 2)) as g from w group by w.p
  )
  select jsonb_build_object('typed', private.fin_typed_people(p_org, p_location, p_month), 'accounts', private.fin_account_people(p_org, p_location, p_month),
    'people', coalesce((select jsonb_agg(jsonb_build_object('p', o.p, 'a', o.a, 'g', o.g, 'h',
        (select coalesce(jsonb_object_agg(s.s, (select md5(o.p::text || round(sum(w.pay), 2)) from w where w.p = o.p and w.bit & s.s <> 0)), '{}') from generate_series(1, 127) s(s) where s.s & ~o.a = 0))) from one o), '[]'));
$$;

-- Whether two sums of the amounts of p_pieces and p_other_pieces differ by the pay of somebody, and of fewer than p_limit people. A sum of nothing
-- is one of them, so an amount for too few people is too few as well. Everything that the business shows of one person's pay counts together.
-- p_same: two copies of one place. Then those whose pay in the whole business changed are counted alone too: people who only moved cancel out in
-- the sum of two properties.
create function private.fin_few(p_people jsonb, p_pieces integer[], p_other jsonb, p_other_pieces integer[], p_limit integer, p_same boolean)
returns boolean
language sql immutable set search_path = '' set jit = 'off' as $$
  with sums as materialized (
    select k.k, u.u from (values (1, p_pieces), (2, p_other_pieces)) k(k, pieces) cross join lateral (
      select distinct coalesce(bit_or(k.pieces[i]), 0) as u from generate_series(0, (1 << cardinality(k.pieces)) - 1) s left join generate_subscripts(k.pieces, 1) i on s >> (i - 1) & 1 = 1 group by s) u
  ), who as materialized (
    select coalesce(a.p, b.p) as p, coalesce(a.a, 0) as a1, coalesce(b.a, 0) as a2, a.h as h1, b.h as h2, a.g is distinct from b.g as changed
    from jsonb_to_recordset(p_people) a(p uuid, a integer, g text, h jsonb) full join jsonb_to_recordset(p_other) b(p uuid, a integer, g text, h jsonb) on b.p = a.p
  ), x as (
    select x.u as u1, y.u as u2, count(*) as n, count(*) filter (where w.changed) as changed
    from sums x cross join sums y cross join who w
    where x.k = 1 and y.k = 2 and w.h1 ->> (w.a1 & x.u)::text is distinct from w.h2 ->> (w.a2 & y.u)::text group by x.u, y.u
  )
  select exists (select 1 from x where x.n < p_limit or (p_same and x.changed between 1 and p_limit - 1));
$$;

-- The amounts that a release tells, as text; null when it tells none.
create function private.fin_told(p_cells jsonb)
returns text
language sql immutable set search_path = '' as $$
  select string_agg(c.area || ' ' || c.amount_pence, ', ' order by c.area, c.line) from jsonb_populate_recordset(null::private.fin_row, p_cells) c where c.amount_pence is not null;
$$;

-- Makes the release of one closed month (see the header), from the copy that it was closed with. The caller has checked for pay access and holds private.fin_lock.
create function private.fin_release(p_id uuid)
returns void
language plpgsql security definer set search_path = '' set jit = 'off' as $$
declare
  v_parts constant text[] := array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared'];
  m private.fin_months;
  v_rows private.fin_row[];
  v_limit integer; v_people jsonb; v_agency integer; v_n integer[]; v_typed boolean; v_wages boolean; v_accounts boolean; v_clocked boolean;
  v_all integer; v_shown integer := 0; v_total boolean := false; v_why text; v_cells jsonb; v_pieces integer[]; v_own boolean := false; v_beside boolean; c record;
begin
  select * into strict m from private.fin_months x where x.id = p_id;
  v_limit := (private.fin_settings_of(m.organisation_id)).min_pay_group;
  v_rows := array(select r from jsonb_populate_recordset(null::private.fin_row, m.rows) r where private.fin_is_pay(r));
  v_people := m.pay -> 'people';
  select coalesce(bool_or(u.line <> 'agency' and u.source not like 'clock%'), false), coalesce(bool_or(u.line in ('wages', 'employer_costs')), false), coalesce(bool_or(u.source like 'accounts%'), false),
    coalesce(bool_or(u.line = 'agency' and u.source like 'clock%'), false), coalesce(bit_or(1 << (array_position(v_parts, u.area) - 1)) filter (where u.line in ('wages', 'employer_costs')), 0)
  into v_typed, v_wages, v_accounts, v_clocked, v_all from unnest(v_rows) u;
  v_agency := (select count(*) from jsonb_array_elements(v_people) p where (p ->> 'a')::integer = 64);
  v_n := array(select (select count(*) from jsonb_array_elements(v_people) p where (p ->> 'a')::integer & (1 << g) <> 0)::integer from generate_series(0, 5) g order by g);

  -- the business's own pay is told as one sum, which could hold this property's
  v_beside := m.location_id is not null and exists (select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id
    where o.organisation_id = m.organisation_id and o.month = m.month and o.location_id is null and r.pieces is null and private.fin_told(r.cells) is not null);

  if v_accounts or v_typed then
    v_why := case when v_accounts and not v_wages then 'accounts_agency' when (m.pay ->> case when v_accounts then 'accounts' else 'typed' end) is null then case when v_accounts then 'people_not_entered' else 'people_not_typed' end
      when (m.pay ->> case when v_accounts then 'accounts' else 'typed' end)::integer < v_limit then 'few_people'
      when v_clocked and v_agency < v_limit then 'few_agency'
      when m.location_id is null and exists (select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id
        where o.organisation_id = m.organisation_id and o.month = m.month and o.location_id is not null and private.fin_told(r.cells) is not null) then 'property_pay_recorded'
      when v_beside then 'business_pay_shown' end;
    v_total := v_why is null;
  elsif cardinality(v_rows) > 0 then
    v_pieces := '{}';
    if v_beside then
      v_why := 'business_pay_shown';
    else
      -- the first that is safe: with the total, with as many parts as possible, and without the smallest ones
      for c in
        select s.s as shown, t.t as total,
          array(select 1 << g from generate_series(0, 5) g where s.s & (1 << g) <> 0) || case when t.t and v_all & ~s.s <> 0 then array[v_all & ~s.s] end || case when t.t and v_clocked then 64 end as pieces
        from generate_series(0, 63) s(s) cross join unnest(array[true, false]) t(t)
        where s.s & ~v_all = 0 and (t.t or s.s <> 0) and not exists (select 1 from generate_series(0, 5) g where s.s & (1 << g) <> 0 and v_n[g + 1] < v_limit)
        order by t.t desc, bit_count(s.s::bit(6)) desc, (select sum(v_n[g + 1]) from generate_series(0, 5) g where s.s & (1 << g) <> 0) desc, s.s desc
      loop
        c.pieces := array_remove(c.pieces, null);
        continue when private.fin_few(v_people, c.pieces, v_people, c.pieces, v_limit, false);
        v_own := v_own or c.total;
        if not exists (
          select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id
          where o.organisation_id = m.organisation_id and o.month = m.month and cardinality(r.pieces) > 0
            and (o.location_id is not distinct from m.location_id
                 or exists (select 1 from jsonb_array_elements(v_people) a join jsonb_array_elements(o.pay -> 'people') b on b ->> 'p' = a ->> 'p' where a ->> 'a' <> '0' and b ->> 'a' <> '0'))
            and private.fin_few(v_people, c.pieces, o.pay -> 'people', r.pieces, v_limit, o.location_id is not distinct from m.location_id)) then
          v_shown := c.shown; v_total := c.total; v_pieces := c.pieces;
          exit;
        end if;
      end loop;
      v_why := case when v_own then 'pay_changed' when v_clocked and v_agency < v_limit then 'few_agency' else 'few_people' end;
    end if;
  end if;

  for i in 1..2 loop
    with r as (
      select u.*, 1 << (array_position(v_parts, u.area) - 1) as bit from unnest(v_rows) u
    ), g as (
      select r.area, case when r.line = 'agency' then r.line else 'wages' end as line, sum(r.amount_pence)::bigint as pence, bool_or(r.status = 'estimate') as estimate,
        r.line <> 'agency' and r.bit & v_shown <> 0 as shown, min(r.bit) as bit
      from r group by 1, 2, 5
    ), f as (
      select g.area, g.line, case when g.shown then g.pence end as pence, case when not g.shown then 'hidden' when g.estimate then 'estimate' else 'ok' end as status,
        case when g.shown then 'pay_combined' when v_accounts then 'accounts_pay' when v_typed then 'typed_pay' when g.line = 'agency' then 'clocked_agency'
             when v_n[array_position(v_parts, g.area)] < v_limit then 'few_people' when v_total then 'hidden_with_others' else v_why end as source
      from g
      union all
      select 'all', 'wages', case when v_total then sum(g.pence)::bigint end, case when not v_total then 'hidden' when bool_or(g.estimate) then 'estimate' else 'ok' end,
        case when not v_total then v_why when v_accounts then 'accounts_combined' when v_typed then 'typed_combined' else 'pay_combined' end
      from g where not g.shown having count(*) > 0
    )
    select coalesce(jsonb_agg(to_jsonb(row(m.location_id, m.month, f.area, f.line, f.pence, f.status, f.source)::private.fin_row)), '[]') into v_cells from f;
    -- one sum without names is compared by its amount
    exit when private.fin_told(v_cells) is null or not exists (
      select 1 from private.fin_releases r join private.fin_months o on o.id = r.month_id
      where o.organisation_id = m.organisation_id and o.month = m.month and o.location_id is not distinct from m.location_id
        and (v_pieces is null or r.pieces is null) and private.fin_told(r.cells) <> private.fin_told(v_cells));
    v_total := false; v_shown := 0; v_why := 'pay_changed'; v_pieces := '{}';
  end loop;
  insert into private.fin_releases (month_id, organisation_id, cells, pieces, released_by) values (m.id, m.organisation_id, v_cells, v_pieces, (select auth.uid()));
end;
$$;

-- p_location null: the business itself and every property, for somebody who covers them all.
-- source says where an amount comes from, or why there is none. month_status and the columns after it are the same on every row of a property and month.
-- worked_out_at: when the amounts were taken from the records (for a locked month: when it was locked).
-- lock_missing_days: how many days without takings were confirmed when the month was locked. Null for a month that is not
-- locked (ask fin_missing_days) and for the business itself, which has no takings.
-- wages_released: whether a locked month has a release for readers with finance.wage_totals; null for a month that is not locked.
create function public.fin_profit_and_loss(p_org uuid, p_location uuid default null, p_from date default null, p_to date default null)
returns table (location_id uuid, month date, area text, line text, amount_pence bigint, status text, source text,
               month_status text, changed_since_lock boolean, worked_out_at timestamptz, lock_missing_days integer, wages_released boolean)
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
    select x.location_id, x.month, coalesce(m.status, 'open') as status, m.rows, m.closed_at, m.missing_days, run.worked_out_at as run_at, m.status = 'locked' and w.month_id is not null as released, w.cells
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
    case when c.status = 'locked' and c.location_id is not null then coalesce(cardinality(c.missing_days), 0) end, case when c.status = 'locked' then c.released end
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
    -- no release: the same for every place and month. The parts are those with something else in them, so that none shows a profit without wages.
    select c.location_id, c.month, a.a, 'wages', null, 'hidden', 'not_released'
    from (select 'all' as a union (select b.area from unnest(coalesce(c.kept, c.live)) b where not private.fin_is_pay(b) and b.line !~ '^memo'
          except select b.area from unnest(coalesce(c.kept, c.live)) b where b.line = 'wages' and b.amount_pence is null)) a where not v_pay and v_totals and not c.released
    union all
    select c.location_id, c.month, a.a, 'wages', null, 'hidden', 'no_wage_totals'
    from (select b.area as a from unnest(coalesce(c.kept, c.live)) b where private.fin_is_pay(b) union select 'all' from unnest(coalesce(c.kept, c.live)) b where private.fin_is_pay(b)) a where not v_pay and not v_totals
  ) f
  left join private.fin_lines l on l.key = f.line
  -- the accounts of the whole business are the whole business: nothing of its properties is added
  where p_location is not null or c.location_id is null or not exists (select 1 from c b where b.location_id is null and b.month = c.month and b.accounts)
  order by c.month, c.location_id nulls last, l.sort, f.area;
end;
$$;

-- p_confirm_missing_days: needed to lock a month with days without takings that are not marked closed. The error's detail lists them.
create function public.fin_set_month_status(p_org uuid, p_location uuid, p_month date, p_status text, p_reason text, p_confirm_missing_days boolean default false)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  o private.fin_months;
  v_from text;
  v_missing text;
  v_rows jsonb;
  v_days date[];
  v_id uuid;
  v_counts jsonb;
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
    raise exception 'The wage totals of this month were given out. Only somebody who can see pay can reopen or close it.' using errcode = '42501';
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
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_rows from private.fin_rows_of(p_org, p_location, m0) r;
    v_counts := case when p_location is not null then private.fin_count_month(p_org, p_location, m0) end;
  end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, pay, counts, missing_days, closed_by, reason)
  values (p_org, p_location, m0, coalesce(o.version, 0) + 1, p_status, v_rows, case when p_status = 'locked' then private.fin_pay_copy(p_org, p_location, m0) end, v_counts, v_days,
          (select auth.uid()), v_reason) returning id into v_id;
  if p_status = 'locked' and private.fin_sees_pay(p_org) then perform private.fin_release(v_id); end if;
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['status'] || case when v_days is not null then array['missing_days'] end);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$$;

-- Gives the wage totals of a closed month to readers with finance.wage_totals, when somebody without pay access closed it.
create function public.fin_release_wages(p_org uuid, p_location uuid, p_month date)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare v_id uuid;
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if not coalesce(private.fin_sees_pay(p_org), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_lock(p_org);
  select m.id into v_id from private.fin_latest_months(p_org) m
  where m.location_id is not distinct from p_location and m.month = date_trunc('month', p_month)::date and m.status = 'locked';
  if v_id is null then raise exception 'Close the month first.' using errcode = '22023'; end if;
  if exists (select 1 from private.fin_releases r where r.month_id = v_id) then raise exception 'The wage totals of this month are given out already.' using errcode = '22023'; end if;
  perform private.fin_release(v_id);
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['wages_released']);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$$;

revoke all on function private.fin_count_month(uuid, uuid, date), private.fin_latest_months(uuid), private.fin_month_locked(uuid, uuid, date, date), private.fin_rows_of(uuid, uuid, date),
  private.fin_pay_copy(uuid, uuid, date), private.fin_few(jsonb, integer[], jsonb, integer[], integer, boolean), private.fin_told(jsonb), private.fin_release(uuid),
  public.fin_release_wages(uuid, uuid, date), public.fin_profit_and_loss(uuid, uuid, date, date),
  public.fin_set_month_status(uuid, uuid, date, text, text, boolean) from public, anon, authenticated;
grant execute on function public.fin_profit_and_loss(uuid, uuid, date, date), public.fin_set_month_status(uuid, uuid, date, text, text, boolean), public.fin_release_wages(uuid, uuid, date) to authenticated;
