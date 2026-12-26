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
-- Pay privacy (owner, 26/12/2026). private.fin_hide_pay() decides it for each property and month, the same for an open
-- and a locked month and for one property and the whole business:
--  * pay.manage with two-step sign-in reads everything.
--  * Without it and without finance.wage_totals: no wages, employer costs or agency from the clock or the accounts, and no
--    total that holds them. An agency's own bill is a bill, and shows.
--  * With finance.wage_totals: one amount for each part of the business (wages and employer costs together) with at least
--    min_pay_group people, and one amount for all the hidden parts, which needs as many people itself. When it has fewer, the
--    smallest part that could be shown is hidden with them; when there is none, the total is hidden too, and so is the
--    profit. Every amount shown is of different parts, so taking one from another gives no smaller group.
--  * Clocked agency staff are always one of the hidden parts and are never counted beside employees: the agency's bill can
--    tell what they cost, and entering a bill of 1p or choosing another source takes them out of the total. So the total shows
--    only with at least min_pay_group agency workers, or none. Which parts show never depends on them: that would tell the same.
--  * The same rule for every piece that somebody without pay access can add or take away. Everything else that moves pay (the
--    source of wages and agency, the part a department is in, who pays wages, bills for wages, the accounts and their matches)
--    needs pay access. supabase/tests/fin_pay_switches_test.sql tries every one of them.
--  * Typed wages show as one amount for the property, and only when one of them says that it is for enough people
--    (private.fin_typed_people). Known people do not open it: they need not be the ones who were typed.
--  * Wages from accounts show as one amount for the property, and only when the import says that they are for enough people
--    (private.fin_account_people). Known people do not open them either: an account can hold one director. Accounts that
--    nobody has matched could be wages: until they are matched, every total stays hidden.
--  * The business's own pay (its accounts, or wages typed for the whole business) is hidden in every month where a property,
--    or the people without a property, has any pay recorded: shown or not, whatever the limit is, now or in the locked copy.
--    It stays hidden once such a month was worked out (private.fin_pay_months): somebody who can change start dates or hours
--    could otherwise move all of it away, look, and move it back. Nobody can clear that, and pay access never needs to.
--    A pay rate of anybody in the business that was in force by then hides it as well, so moving them away before anybody
--    looks gains nothing.
--    The difference between the two is pay too, and nobody can know that the properties are complete. It cannot depend on
--    what is shown: a reader who raises min_pay_group or removes a shift would change that. The answer is the
--    same whether one property or all of them are asked for, and for open and locked months. The pay of people without a
--    property, worked out by the clock, is one more group and not a total: it keeps the rule for groups.
--  * One property has one source of pay in its total: typed or uploaded wages and clocked ones of the same month are one amount.
--  * NOT covered, and said where the permission is given: comparing months, or one month before and after somebody's hours
--    change; one person who earns most of a group; people who share what they know.
-- Tests: supabase/tests/fin_periods_test.sql, fin_wages_test.sql, src/modules/finance/statement.test.ts.

create table private.fin_months (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself
  month date not null check (extract(day from month) = 1),
  version integer not null check (version >= 1),
  status text not null check (status in ('open', 'provisional', 'locked')),
  rows jsonb,
  pay_people integer[],                   -- private.fin_pay_people() when it was locked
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

alter table private.fin_months enable row level security;
revoke all on private.fin_months from public, anon, authenticated;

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

-- The rows of one property and month as somebody without pay access reads them (see the header). p_people: fin_pay_people().
-- p_totals: they have finance.wage_totals. p_beside: a property has pay recorded in this month, so the business's own stays hidden.
-- Hidden amounts come back without an amount, with the reason as their source, and one row (area "all") for all of them.
create function private.fin_hide_pay(p_rows private.fin_row[], p_people integer[], p_limit integer, p_totals boolean, p_beside boolean)
returns setof private.fin_row
language plpgsql immutable set search_path = '' as $$
declare
  v_parts constant text[] := array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared'];
  v_unmatched boolean; v_wages boolean; v_accounts boolean; v_typed boolean; v_clocked boolean; v_business boolean;
  v_shown integer := 0; v_hidden integer := 0; v_people integer; v_smallest integer;
  v_total boolean; v_why text;
begin
  select bool_or(u.line = 'accounts_not_matched'), bool_or(u.line in ('wages', 'employer_costs')), bool_or(u.source like 'accounts%'), bool_or(u.line <> 'agency' and u.source not like 'clock%'),
    bool_or(u.line = 'agency' and u.source like 'clock%'), bool_or(u.location_id is null),
    coalesce(bit_or(1 << (array_position(v_parts, u.area) - 1)) filter (where u.line in ('wages', 'employer_costs')), 0)
  into v_unmatched, v_wages, v_accounts, v_typed, v_clocked, v_business, v_hidden
  from unnest(p_rows) u where private.fin_is_pay(u);
  if v_unmatched is null then return query select * from unnest(p_rows); return; end if;

  if not p_totals then
    v_total := false; v_why := 'no_wage_totals';
  elsif v_unmatched then
    v_total := false; v_why := 'accounts_not_matched';
  elsif v_accounts then
    v_total := v_wages and coalesce(p_people[65] >= p_limit, false);
    v_why := case when not v_wages then 'accounts_agency' when p_people[65] is null then 'people_not_entered' else 'few_people' end;
  elsif v_typed then
    v_total := coalesce(p_people[66] >= p_limit, false);
    v_why := case when p_people[66] is null then 'people_not_typed' else 'few_people' end;
  else
    select coalesce(bit_or(b.b), 0) into v_shown from generate_series(0, 5) g cross join lateral (select 1 << g.g) b(b)
    where v_hidden & b.b <> 0 and p_people[b.b] >= p_limit;
    v_hidden := v_hidden & ~v_shown;
    v_people := case when v_hidden > 0 then p_people[v_hidden] else p_limit end;
    if coalesce(v_people, 0) < p_limit and v_shown > 0 then
      select b.b into v_smallest from generate_series(0, 5) g cross join lateral (select 1 << g.g) b(b)
      where v_shown & b.b <> 0 order by p_people[b.b], g.g limit 1;
      v_shown := v_shown & ~v_smallest; v_hidden := v_hidden | v_smallest; v_people := p_people[v_hidden];
    end if;
    v_total := coalesce(v_people >= p_limit, false); v_why := 'few_people';
  end if;

  if v_total and v_clocked and coalesce(p_people[64], 0) < p_limit then v_total := false; v_why := 'few_agency'; end if;
  if v_total and v_business and (v_accounts or v_typed) and p_beside is not false then v_total := false; v_why := 'property_pay_recorded'; end if;

  return query
  with r as (
    select u.*, private.fin_is_pay(u) as pay, 1 << (array_position(v_parts, u.area) - 1) as bit from unnest(p_rows) u
  ), g as (
    select r.location_id, r.month, r.area, case when r.line in ('agency', 'accounts_not_matched') then r.line else 'wages' end as line,
      sum(r.amount_pence)::bigint as pence, bool_or(r.status = 'estimate') as estimate, r.line not in ('agency', 'accounts_not_matched') and r.bit & v_shown <> 0 as shown, min(r.bit) as bit
    from r where r.pay group by 1, 2, 3, 4, 7
  )
  select r.location_id, r.month, r.area, r.line, r.amount_pence, r.status, r.source from r where not r.pay
  union all
  select g.location_id, g.month, g.area, g.line, case when g.shown then g.pence end,
    case when not g.shown then 'hidden' when g.estimate then 'estimate' else 'ok' end,
    case when g.shown then 'pay_combined' when g.line = 'accounts_not_matched' then 'accounts_not_matched' when v_why in ('no_wage_totals', 'accounts_not_matched') then v_why
         when v_accounts then 'accounts_pay' when v_typed then 'typed_pay' when g.line = 'agency' then 'clocked_agency'
         when p_people[g.bit] >= p_limit then 'hidden_with_others' else 'few_people' end
  from g
  union all
  select g.location_id, g.month, 'all', 'wages', case when v_total then sum(g.pence)::bigint end,
    case when not v_total then 'hidden' when bool_or(g.estimate) then 'estimate' else 'ok' end,
    case when not v_total then v_why when v_accounts then 'accounts_combined' when v_typed then 'typed_combined' else 'pay_combined' end
  from g where not g.shown group by g.location_id, g.month;
end;
$$;

-- p_location null: the business itself and every property, for somebody who covers them all.
-- source says where an amount comes from, or why there is none. month_status and the columns after it are the same on every row of a property and month.
-- worked_out_at: when the amounts were taken from the records (for a locked month: when it was locked).
-- lock_missing_days: how many days without takings were confirmed when the month was locked. Null for a month that is not
-- locked (ask fin_missing_days) and for the business itself, which has no takings.
create function public.fin_profit_and_loss(p_org uuid, p_location uuid default null, p_from date default null, p_to date default null)
returns table (location_id uuid, month date, area text, line text, amount_pence bigint, status text, source text,
               month_status text, changed_since_lock boolean, worked_out_at timestamptz, lock_missing_days integer)
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
#variable_conflict use_column
declare
  v_pay boolean;
  v_totals boolean;
  v_limit integer;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  v_totals := coalesce(private.fin_sees_wage_totals(p_org), false);
  v_limit := (private.fin_settings_of(p_org)).min_pay_group;
  begin
    perform private.fin_ensure(p_org, p_location, p_from, p_to, null);
  exception when lock_not_available then
    raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
  end;

  return query
  with z as (
    select x.location_id, x.month, coalesce(m.status, 'open') as status, m.rows, m.closed_at, m.missing_days, run.worked_out_at as run_at,
      case when m.status = 'locked' then m.pay_people else run.pay_people end as people, run.pay_people as run_people
    from private.fin_scope(p_org, p_location, p_from, p_to) x
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from x.location_id and m.month = x.month
    left join private.fin_month_runs run on run.organisation_id = p_org and run.location_id is not distinct from x.location_id and run.month = x.month
  ), w as materialized (
    select z.*, case when z.status = 'locked' then array(select k from jsonb_populate_recordset(null::private.fin_row, z.rows) k) end as kept,
      array(select l from private.fin_rows_of(p_org, z.location_id, z.month) l) as live
    from z
  ), c as materialized (
    select w.*,
      -- a property, or the people without one, has pay recorded in this month: ever, now or in the locked copy, shown or not
      -- or somebody has a rate that was in force by then, whenever they started or left: those dates can be moved, a rate only with pay access
      exists (select 1 from private.fin_pay_months pm where pm.organisation_id = p_org and pm.month = w.month)
        or exists (select 1 from private.pay_rates pr where pr.organisation_id = p_org and pr.effective_from < (w.month + interval '1 month')::date) or bool_or(w.people[67] > 0 or w.run_people[67] > 0 or (w.location_id is not null and exists (select 1 from unnest(w.kept || w.live) a where private.fin_is_pay(a))))
        over (partition by w.month) as beside,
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
    case when c.status = 'locked' and c.location_id is not null then coalesce(cardinality(c.missing_days), 0) end
  from c cross join lateral (
    select a.* from unnest(coalesce(c.kept, c.live)) a where v_pay
    union all
    select b.* from private.fin_hide_pay(coalesce(c.kept, c.live), c.people, v_limit, v_totals,
      c.beside) b where not v_pay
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
  v_people integer[];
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
    select run.pay_people into v_people from private.fin_month_runs run
    where run.organisation_id = p_org and run.location_id is not distinct from p_location and run.month = m0;
    v_counts := case when p_location is not null then private.fin_count_month(p_org, p_location, m0) end;
  end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, pay_people, counts, missing_days, closed_by, reason)
  values (p_org, p_location, m0, coalesce(o.version, 0) + 1, p_status, v_rows, v_people, v_counts, v_days,
          (select auth.uid()), v_reason);
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['status'] || case when v_days is not null then array['missing_days'] end);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$$;

revoke all on function private.fin_count_month(uuid, uuid, date), private.fin_latest_months(uuid), private.fin_month_locked(uuid, uuid, date, date), private.fin_rows_of(uuid, uuid, date),
  private.fin_hide_pay(private.fin_row[], integer[], integer, boolean, boolean), public.fin_profit_and_loss(uuid, uuid, date, date),
  public.fin_set_month_status(uuid, uuid, date, text, text, boolean) from public, anon, authenticated;
grant execute on function public.fin_profit_and_loss(uuid, uuid, date, date), public.fin_set_month_status(uuid, uuid, date, text, text, boolean) to authenticated;
