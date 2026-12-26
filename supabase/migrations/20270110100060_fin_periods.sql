-- Taventra Hub · Finance Part 1 (6/7): closing a month, pay privacy, and reading the profit and loss (26/12/2026).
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
-- Pay privacy, for readers who cannot see pay.
--  * An open month shows no wages, employer costs or clocked agency, and no total that holds them: whoever can change an
--    hour, a department or a date and read the total again would learn one person's pay. A locked month never changes.
--    A month that was reopened stays hidden until somebody who can see pay locks it again.
--  * What a locked month shows is decided once, when it is locked, for every reader, and kept with it (pay_shown). The
--    decision needs each person's cost that month: private.fin_lock_people. It is never returned.
--  * A group is one part of one property (wages and employer costs as one amount). Everything that can be worked out from
--    what is shown is a sum of groups, or the total of the hidden ones. Such a sum is refused when it covers fewer people
--    than the limit (people with less than 5% of an equal share do not count), or one person is over 40% of it.
--  * The same goes for the difference between any such sum and any such sum of every month of this property shown before,
--    earlier or later: refused when fewer people than the limit make the difference; and when people joined, left or moved
--    (too few of them, or one is over 40% of their cost) and the rest changed by less than 15% of their cost.
--  * Groups that fail are hidden. If the total of the hidden groups fails, more groups are hidden with them, smallest
--    first; if nothing helps, the total is hidden too, and only groups that pass alone are shown.
--  * Clocked agency is always one of the hidden groups. Typed wages are always hidden with every total that holds
--    them: Taventra does not know who they are for.
--  * Pay from the accounts (wages, employer costs, agency) is always hidden, like typed wages. So are accounts that nobody
--    has matched, because they could be wages, and with them every total.
--  * NOT covered: sums over several properties, or combining three or more locked months; people who share what they know.
-- Tests: supabase/tests/fin_periods_test.sql, fin_wages_test.sql, src/modules/finance/statement.test.ts.

create table private.fin_months (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself
  month date not null check (extract(day from month) = 1),
  version integer not null check (version >= 1),
  status text not null check (status in ('open', 'provisional', 'locked')),
  rows jsonb,
  pay_shown jsonb,                        -- what readers without pay access may see of a locked month
  missing_days date[],                    -- days without takings that closed_by confirmed when locking
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz not null default now(),
  reason text check (char_length(btrim(reason)) between 2 and 300),
  constraint fin_months_once unique nulls not distinct (organisation_id, location_id, month, version),
  constraint fin_months_rows_check check ((status = 'locked') = (rows is not null) and (status = 'locked') = (pay_shown is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_months_location_idx on private.fin_months (location_id, organisation_id);
create index fin_months_closed_by_idx on private.fin_months (closed_by);

-- What each person cost in a locked month. person_id is their membership, on purpose without a foreign key: when somebody
-- is removed for good, their amounts must stay, or the next month would show the difference they make.
create table private.fin_lock_people (
  month_id uuid not null references private.fin_months (id) on delete cascade,
  person_id uuid not null,
  part text not null check (part in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared', 'agency')),
  cost_pence bigint not null,
  primary key (month_id, person_id, part)
);
alter table private.fin_months enable row level security;
alter table private.fin_lock_people enable row level security;
revoke all on private.fin_months, private.fin_lock_people from public, anon, authenticated;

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

-- Sets of parts as one number: rooms 1, food_drink 2, events 4, spa 8, other 16, shared 32, agency 64.
create function private.fin_part_bits(p_parts text[])
returns integer
language sql immutable set search_path = '' as $$
  select coalesce(bit_or(1 << (array_position(array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared', 'agency'], p) - 1)), 0) from unnest(p_parts) p;
$$;

-- The sums of parts of this locked month that must not be worked out. alone: too few people in the sum itself (else: in
-- the difference with a month shown before).
-- p_whole: only the sum of everything is looked at.
create function private.fin_unsafe_sums(p_month_id uuid, p_limit integer, p_whole boolean default false)
returns table (bits integer, alone boolean)
language sql stable security definer set search_path = '' set jit = 'off' set work_mem = '64MB' as $$
  with me as (
    select * from private.fin_months m where m.id = p_month_id
  ), sub as materialized (
    select m, s from generate_series(0, 127) m cross join generate_series(0, 127) s where s & ~m = 0
  ), old as materialized (
    -- the months shown before; of several that are the same in every way, one is enough. One made-up month with nobody in
    -- it stands for "no other month": the difference with it is the sum itself.
    select (row_number() over ())::integer as no, o.* from (
    select distinct on (o.print, o.shown, o.hidden, o.total) o.id, o.shown, o.hidden, o.total
    from (
      select m.id, private.fin_part_bits(array(select jsonb_array_elements_text(m.pay_shown -> 'shown'))) as shown,
        private.fin_part_bits(array(select jsonb_array_elements_text(m.pay_shown -> 'hidden'))) as hidden, (m.pay_shown ->> 'total')::boolean as total,
        (select md5(string_agg(p.person_id || p.part || p.cost_pence, ',' order by p.person_id, p.part)) from private.fin_lock_people p where p.month_id = m.id) as print
      from me join private.fin_months m on m.organisation_id = me.organisation_id and m.location_id is not distinct from me.location_id
        and m.id <> me.id and m.status = 'locked' and (m.pay_shown -> 'shown' <> '[]' or (m.pay_shown ->> 'total')::boolean)
      union all select null, 0, 0, false, '') o) o
  ), cost as materialized (
    select p.month_id, p.person_id, private.fin_part_bits(array[p.part]) as bit, p.cost_pence,
      bit_or(private.fin_part_bits(array[p.part])) over (partition by p.month_id, p.person_id) as bits
    from private.fin_lock_people p where p.month_id = p_month_id or p.month_id in (select old.id from old)
  ), person as materialized (
    -- each person's cost inside every set of their own parts
    select c.month_id, c.person_id, c.bits, sub.s, sum(case when c.bit & sub.s <> 0 then c.cost_pence else 0 end)::float8 as pence
    from cost c join sub on sub.m = c.bits group by c.month_id, c.person_id, c.bits, sub.s
  ), both_months as (
    select coalesce(n.no, o.no) as no, coalesce(o.bits, 0) as old_bits, coalesce(n.bits, 0) as new_bits,
      coalesce(o.s, 0) as old_s, coalesce(n.s, 0) as new_s, coalesce(o.pence, 0) as was, coalesce(n.pence, 0) as now
    from (select old.no, p.* from old cross join person p where p.month_id = p_month_id) n
    full join (select old.no, p.* from old join person p on p.month_id = old.id) o on o.no = n.no and o.person_id = n.person_id
  ), kind as materialized (
    -- people in the same parts in both months, together
    select b.no, b.old_bits, b.new_bits, b.old_s, b.new_s,
      coalesce(sum(b.now - b.was) filter (where not b.moved), 0) as rest,
      array_agg(b.d order by b.d) filter (where b.d > 0) as changed, coalesce(sum(b.d) filter (where b.d > 0), 0) as changed_sum,
      array_agg(b.d order by b.d) filter (where b.moved) as moved, coalesce(sum(b.d) filter (where b.moved), 0) as moved_sum
    from (select x.*, abs(x.now - x.was) as d, (x.now = 0) <> (x.was = 0) as moved from both_months x) b
    group by b.no, b.old_bits, b.new_bits, b.old_s, b.new_s
  ), pair as materialized (
    -- every sum that could be known of the month before, against every sum of this one
    select o.no, a.m as old_m, b.m as new_m
    from old o join generate_series(0, 127) a(m) on a.m & ~(o.shown | o.hidden) = 0 and (a.m & o.hidden = 0 or (o.total and a.m & o.hidden = o.hidden))
    cross join (select g.m from generate_series(1, 127) g(m), (select bit_or(c.bit) as bits from cost c where c.month_id = p_month_id) v where g.m & ~v.bits = 0 and (not p_whole or g.m = v.bits)) b
  ), total as materialized (
    select p.no, p.old_m, p.new_m, sum(k.rest) as rest, sum(cardinality(k.changed)) as changed_n, sum(k.changed_sum) as changed_sum, max(k.changed[cardinality(k.changed)]) as changed_most,
      sum(cardinality(k.moved)) as moved_n, sum(k.moved_sum) as moved_sum, max(k.moved[cardinality(k.moved)]) as moved_most
    from pair p join kind k on k.no = p.no and k.old_s = p.old_m & k.old_bits and k.new_s = p.new_m & k.new_bits
    where k.changed is not null or k.rest <> 0
    group by p.no, p.old_m, p.new_m
  ), counted as (
    -- people with at least 5% of an equal share. Counting them is slow, and needed only where the largest is a good part
    -- of the whole: n people hold at least 95% of it, none more than the largest, so n >= 0.95 x whole / largest.
    select t.*, n.changed_people, n.moved_people
    from total t cross join lateral (
      select coalesce(sum(cardinality(k.changed) - width_bucket(0.05 * t.changed_sum / t.changed_n, k.changed)), 0) as changed_people,
             coalesce(sum(cardinality(k.moved) - width_bucket(0.05 * t.moved_sum / nullif(t.moved_n, 0), k.moved)), 0) as moved_people
      from kind k where k.no = t.no and k.old_s = t.old_m & k.old_bits and k.new_s = t.new_m & k.new_bits) n
    where t.changed_n > 0 and (0.95 * t.changed_sum < p_limit * t.changed_most
      or (t.moved_n > 0 and abs(t.rest) < 0.15 * t.moved_sum and (0.95 * t.moved_sum < p_limit * t.moved_most or t.moved_most > 0.4 * t.moved_sum)))
  )
  select c.new_m, bool_or(o.id is null) from counted c join old o on o.no = c.no
  where c.changed_people < p_limit
     or (c.moved_n > 0 and abs(c.rest) < 0.15 * c.moved_sum and (c.moved_people < p_limit or c.moved_most > 0.4 * c.moved_sum))
  group by c.new_m;
$$;

-- What readers without pay access may see of a month that has just been locked (see the header).
-- p_may: false after a reopening, when the person who locks cannot see pay. p_typed: the month holds typed wages.
create function private.fin_decide_pay(p_month_id uuid, p_limit integer, p_may boolean, p_typed boolean)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[]; v_bits integer[];       -- smallest group first
  v_unsafe integer[]; v_alone integer[];
  v_hidden integer := 0; v_first integer;
  v_shown integer := 0;
  v_total boolean := false;
  v_why jsonb := '{}';
  v_whole boolean;
  v_bad integer;
  i integer;
begin
  select array_agg(x.part order by x.n, x.part), array_agg(private.fin_part_bits(array[x.part]) order by x.n, x.part) into v_parts, v_bits
  from (select p.part, count(*) as n from private.fin_lock_people p where p.month_id = p_month_id group by p.part) x;
  v_parts := coalesce(v_parts, '{}');
  if p_may and cardinality(v_parts) > 0 then
    -- Every pair of sums is compared: about 2 s for 400,000 (seven parts and two years of locked months). Beyond that the
    -- property shows one total only, which needs hardly any.
    select coalesce(sum(2 ^ (jsonb_array_length(o.pay_shown -> 'shown') + case when (o.pay_shown ->> 'total')::boolean then 1 else 0 end)), 0)
           * 2 ^ cardinality(v_parts) > 400000 into v_whole
    from private.fin_months m join private.fin_months o on o.organisation_id = m.organisation_id and o.location_id is not distinct from m.location_id
      and o.id <> m.id and o.status = 'locked'
    where m.id = p_month_id;
    select array_agg(u.bits), array_agg(u.bits) filter (where u.alone) into v_unsafe, v_alone from private.fin_unsafe_sums(p_month_id, p_limit, v_whole) u;
    v_unsafe := coalesce(v_unsafe, '{}'); v_alone := coalesce(v_alone, '{}');
    for i in 1..cardinality(v_parts) loop
      if v_whole or v_parts[i] = 'agency' or v_bits[i] = any (v_unsafe) then v_hidden := v_hidden | v_bits[i]; else v_shown := v_shown | v_bits[i]; end if;
    end loop;
    v_first := v_hidden;
    -- with the total of the hidden groups, hiding more of them until every sum is safe
    if not p_typed then
      for i in 0..cardinality(v_parts) loop
        if i > 0 then v_hidden := v_hidden | v_bits[i]; v_shown := v_shown & ~v_bits[i]; end if;
        v_total := not exists (select 1 from unnest(v_unsafe) b where b & ~(v_shown | v_hidden) = 0 and b & v_hidden in (0, v_hidden));
        exit when v_total;
      end loop;
    end if;
    -- without it
    if not v_total then
      v_hidden := v_first; v_shown := private.fin_part_bits(v_parts) & ~v_first;
      for i in 1..cardinality(v_parts) loop
        select b into v_bad from unnest(v_unsafe) b where b & ~v_shown = 0 and b & v_bits[i] <> 0 limit 1;
        if found then v_shown := v_shown & ~v_bits[i]; end if;
      end loop;
    end if;
  end if;
  for i in 1..cardinality(v_parts) loop
    if v_shown & v_bits[i] = 0 then
      v_why := v_why || jsonb_build_object(v_parts[i], case when not p_may then 'locked_without_pay_access' when v_parts[i] = 'agency' then 'clocked_agency'
        when v_bits[i] = any (v_alone) then 'few_people' when v_bits[i] = any (v_unsafe) then 'few_people_changed' else 'hidden_with_others' end);
    end if;
  end loop;
  return jsonb_build_object('limit', p_limit, 'total', v_total, 'why', v_why,
    'shown', (select coalesce(jsonb_agg(p order by p), '[]') from unnest(v_parts) p where private.fin_part_bits(array[p]) & v_shown <> 0),
    'hidden', (select coalesce(jsonb_agg(p order by p), '[]') from unnest(v_parts) p where private.fin_part_bits(array[p]) & v_shown = 0));
end;
$$;

-- The rows of one property and month as somebody without pay access reads them. p_shown null: the month is not locked.
-- Hidden amounts come back without an amount, with the reason as their source, and one row (area "all") for all of them.
create function private.fin_hide_pay(p_rows private.fin_row[], p_shown jsonb, p_limit integer, p_reopened boolean)
returns setof private.fin_row
language sql immutable set search_path = '' as $$
  with r as (
    select u.*, case when u.amount_pence is null then null when u.line in ('wages', 'employer_costs') then u.area
                     when u.line = 'agency' and u.source ~ '^(clock|accounts)' then 'agency'
                     when u.line = 'accounts_not_matched' then u.line end as part,
      u.line in ('wages', 'employer_costs') and u.source not like 'clock%' as typed
    from unnest(p_rows) u
  ), g as (
    select r.location_id, r.month, r.area, r.part, sum(r.amount_pence)::bigint as pence, bool_or(r.status = 'estimate') as estimate,
      case when r.part = 'accounts_not_matched' then 'accounts_not_matched'
           when bool_or(r.source like 'accounts%') then 'accounts_pay'
           when bool_or(r.typed) then 'typed_pay'
           when p_shown is null then case when p_reopened then 'shown_when_locked_by_pay_access' else 'shown_when_locked' end
           when p_limit > (p_shown ->> 'limit')::integer then 'limit_raised'
           when not (p_shown -> 'shown') ? r.part then coalesce(p_shown -> 'why' ->> r.part, 'hidden_with_others') end as why
    from r where r.part is not null group by r.location_id, r.month, r.area, r.part
  ), t as (
    select g.location_id, g.month, sum(g.pence)::bigint as pence, bool_or(g.estimate) as estimate,
      p_shown is not null and p_limit <= (p_shown ->> 'limit')::integer and (p_shown ->> 'total')::boolean and not bool_or(g.why in ('typed_pay', 'accounts_pay', 'accounts_not_matched')) as shown,
      min(g.why) as why
    from g where g.why is not null group by g.location_id, g.month
  )
  select r.location_id, r.month, r.area, r.line, r.amount_pence, r.status, r.source from r where r.part is null
  union all
  select g.location_id, g.month, g.area, case when g.part in ('agency', 'accounts_not_matched') then g.part else 'wages' end, case when g.why is null then g.pence end,
    case when g.why is not null then 'hidden' when g.estimate then 'estimate' else 'ok' end, coalesce(g.why, 'pay_combined')
  from g
  union all
  select t.location_id, t.month, 'all', 'wages', case when t.shown then t.pence end,
    case when not t.shown then 'hidden' when t.estimate then 'estimate' else 'ok' end, case when t.shown then 'pay_combined' else t.why end
  from t;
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
  v_limit integer;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  v_limit := (private.fin_settings_of(p_org)).min_pay_group;
  begin
    perform private.fin_ensure(p_org, p_location, p_from, p_to, null);
  exception when lock_not_available then
    raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
  end;

  return query
  with z as (
    select x.location_id, x.month, coalesce(m.status, 'open') as status, m.rows, m.pay_shown, m.closed_at, m.missing_days,
      (select run.worked_out_at from private.fin_month_runs run where run.organisation_id = p_org and run.location_id is not distinct from x.location_id and run.month = x.month) as run_at,
      exists (select 1 from private.fin_months e where e.organisation_id = p_org and e.location_id is not distinct from x.location_id
              and e.month = x.month and e.status = 'locked') as was_locked
    from private.fin_scope(p_org, p_location, p_from, p_to) x
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from x.location_id and m.month = x.month
  ), w as materialized (
    select z.*, case when z.status = 'locked' then array(select k from jsonb_populate_recordset(null::private.fin_row, z.rows) k) end as kept,
      array(select l from private.fin_rows_of(p_org, z.location_id, z.month) l) as live
    from z
  ), c as (
    select w.*, exists (select 1 from unnest(coalesce(w.kept, w.live)) a where a.source ~ '^accounts' or a.source = 'not_in_accounts') as accounts, w.status = 'locked' and exists (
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
    select b.* from private.fin_hide_pay(coalesce(c.kept, c.live), case when c.status = 'locked' then c.pay_shown end, v_limit, c.was_locked) b where not v_pay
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
  v_reason constant text := nullif(btrim(p_reason), '');
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if m0 is null or p_status is null or p_status not in ('open', 'provisional', 'locked') then
    raise exception 'Choose a month, and open, provisional or locked.' using errcode = '22023';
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
      raise exception 'A month can be locked once it has ended.' using errcode = '22023';
    end if;
    perform private.fin_work_out_month(p_org, p_location, m0);
    select string_agg(distinct r.line, ', ') into v_missing from private.fin_rows_of(p_org, p_location, m0) r where r.status in ('choose_source', 'missing', 'not_connected') or r.line = 'accounts_not_matched';
    if v_missing is not null then
      raise exception 'This month cannot be locked yet: some figures are missing, not connected or need a choice.' using errcode = '22023', detail = v_missing;
    end if;
    if p_location is not null and not private.fin_has_accounts(p_org, p_location, m0) then
      v_days := nullif(array(select d.day from private.fin_days_without_takings(p_org, p_location, m0) d), '{}');
      if v_days is not null and not coalesce(p_confirm_missing_days, false) then
        raise exception 'Some days have no takings for sales that are usually made on them. Add them, mark the days as closed, or confirm that the month is right without them.'
          using errcode = '22023', detail = array_to_string(v_days, ', ');
      end if;
    end if;
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_rows from private.fin_rows_of(p_org, p_location, m0) r;
  end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, pay_shown, missing_days, closed_by, reason)
  values (p_org, p_location, m0, coalesce(o.version, 0) + 1, p_status, v_rows, case when p_status = 'locked' then '{}'::jsonb end, v_days,
          (select auth.uid()), v_reason)
  returning id into v_id;
  if p_status = 'locked' then
    insert into private.fin_lock_people (month_id, person_id, part, cost_pence)
    select v_id, w.membership_id, w.part, round(sum(w.pence))::bigint
    from (select x.membership_id, case when x.agency then 'agency' else x.area end as part, x.wages_pence + coalesce(x.employer_pence, 0) as pence
          from private.fin_wage_people(p_org, p_location, m0) x) w
    -- only what the month holds: typed wages, or agency from bills, are not from the clock
    where exists (select 1 from private.fin_rows_of(p_org, p_location, m0) r where r.source like 'clock%'
                  and case when w.part = 'agency' then r.line = 'agency' else r.line = 'wages' and r.area = w.part end)
    group by w.membership_id, w.part;
    update private.fin_months m set pay_shown = private.fin_decide_pay(v_id, (private.fin_settings_of(p_org)).min_pay_group,
        coalesce(private.fin_sees_pay(p_org), false)
        or not exists (select 1 from private.fin_months e where e.organisation_id = p_org and e.location_id is not distinct from p_location
                       and e.month = m0 and e.status = 'locked' and e.id <> v_id),
        exists (select 1 from private.fin_rows_of(p_org, p_location, m0) r where r.line in ('wages', 'employer_costs') and r.source not like 'clock%' and r.amount_pence is not null))
    where m.id = v_id;
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['status'] || case when v_days is not null then array['missing_days'] end);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$$;

revoke all on function private.fin_latest_months(uuid), private.fin_month_locked(uuid, uuid, date, date), private.fin_rows_of(uuid, uuid, date),
  private.fin_part_bits(text[]), private.fin_unsafe_sums(uuid, integer, boolean), private.fin_decide_pay(uuid, integer, boolean, boolean),
  private.fin_hide_pay(private.fin_row[], jsonb, integer, boolean), public.fin_profit_and_loss(uuid, uuid, date, date),
  public.fin_set_month_status(uuid, uuid, date, text, text, boolean) from public, anon, authenticated;
grant execute on function public.fin_profit_and_loss(uuid, uuid, date, date), public.fin_set_month_status(uuid, uuid, date, text, text, boolean) to authenticated;
