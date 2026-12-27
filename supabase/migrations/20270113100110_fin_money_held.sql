-- Taventra Hub · Finance Part 3 (11): money that a property holds for others: deposits, vouchers and tips (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 8.
--
--  * One list of what came in and went out, private.fin_held_moves(). What is held at the end of a day is the sum up to that day, so the start of a month is the end of the one
--    before, and the cash flow holds back the same total. It is worked out each time from the records of today: an event that moves takes its deposits along, in earlier months too.
--  * Deposits of events are held until the day of the event, and from then on the event is the sale. A cancelled event, or one that nobody confirmed and whose day is over, is no sale:
--    its money stays held until it is given back. Money moved from one invoice to another came in once.
--  * A spa voucher holds what was paid for it, by the part of its value that is left. It is used on the day of the treatment, when the sale counts, not when it is booked.
--    A free one holds nothing. One without a recorded price holds an unknown amount: its value is shown apart and is in no total. One that runs out leaves and is listed; it is no sale.
--  * Anything else (deposits for rooms, other vouchers, tips) is written down by hand: what was there at the end of a day. What happened between two of them is only what changed. The tips
--    of the daily close are added to what was written down last. Nothing written down is not £0.
--  * Tips typed for the cash flow (fin_cash_settings) count until a property writes down its own.
-- Previous versions: spa_issue_voucher 20270104100060; fin_cash_deposits, fin_cash_vouchers, fin_cash_moves, fin_cash_low_week, fin_cash_flow 20270112100060 and later; log_export 20270113100080.
-- Tests: supabase/tests/fin_money_held_test.sql, fin_cash_flow_test.sql, spa_booking_test.sql

-- What was paid for a voucher ------------------------------------------------------------------

-- All empty: nobody wrote it down. paid_pence 0: it was free.
alter table public.spa_vouchers
  add column paid_pence integer check (paid_pence between 0 and 1000000),
  add column paid_on date,
  add column paid_by text check (paid_by in ('cash', 'card', 'bank', 'room', 'other')),
  add column voided_on date,
  add constraint spa_vouchers_paid_check check ((coalesce(paid_pence, 0) > 0) = (paid_on is not null) and (paid_by is null or paid_on is not null));
comment on column public.spa_vouchers.paid_pence is 'What was paid, with VAT. Null: not recorded. 0: free.';

create function private.spa_voucher_voided()
returns trigger
language plpgsql set search_path = '' as $$
begin
  new.voided_on := coalesce(new.voided_on, (now() at time zone 'Europe/London')::date);
  return new;
end;
$$;
create trigger spa_vouchers_voided before update of status on public.spa_vouchers for each row when (new.status = 'void' and old.status <> 'void') execute function private.spa_voucher_voided();

-- What people write down -----------------------------------------------------------------------

create table private.fin_held_typed (
  location_id uuid not null,
  kind text not null check (kind in ('room_deposits', 'vouchers_other', 'tips', 'other')),
  on_day date not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pence bigint not null check (pence between 0 and 100000000000),
  entered_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (location_id, kind, on_day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_held_typed_location_idx on private.fin_held_typed (location_id, organisation_id);
create index fin_held_typed_org_idx on private.fin_held_typed (organisation_id);
create index fin_held_typed_by_idx on private.fin_held_typed (entered_by);
alter table private.fin_held_typed enable row level security;
revoke all on private.fin_held_typed from public, anon, authenticated;

-- What was there at the end of a day. The tips of the cash flow belong to a company: to its property where it has one, else to no property, and only until one of them writes its own.
create function private.fin_held_written(p_org uuid)
returns table (location_id uuid, company_id uuid, kind text, day date, pence bigint)
language sql stable security definer set search_path = '' as $$
  with l as (select x.id, private.fin_company_of(p_org, x.id) as company_id from public.locations x where x.organisation_id = p_org and x.archived_at is null),
  s as (
    select s.company_id, s.tips_owed_pence as pence, coalesce(s.tips_on, (s.updated_at at time zone 'Europe/London')::date) as day,
      (select (array_agg(l.id))[1] from l where l.company_id = s.company_id having count(*) = 1) as only_id
    from private.fin_cash_settings s join private.fin_companies c on c.id = s.company_id and c.archived_at is null where s.organisation_id = p_org and s.tips_owed_pence is not null
  )
  select t.location_id, private.fin_company_of(p_org, t.location_id), t.kind, t.on_day, t.pence from private.fin_held_typed t where t.organisation_id = p_org
  union all
  select s.only_id, s.company_id, 'tips', s.day, s.pence from s
  where case when s.only_id is null then not exists (select 1 from private.fin_held_typed t join l on l.id = t.location_id where t.kind = 'tips' and l.company_id = s.company_id)
             else not exists (select 1 from private.fin_held_typed t where t.location_id = s.only_id and t.kind = 'tips' and t.on_day = s.day) end;
$$;

-- The day from which the money of an event is a sale. Never for one that is cancelled, or whose day is over and that nobody confirmed.
create function private.fin_event_used_on(p_status text, p_day date)
returns date
language sql immutable set search_path = '' as $$
  select case when p_status in ('confirmed', 'completed') then p_day end;
$$;
-- The same for a forecast: an event that isn't confirmed yet is expected on its day.
create function private.fin_event_expected_on(p_status text, p_day date, p_today date)
returns date
language sql immutable set search_path = '' as $$
  select case when p_status in ('confirmed', 'completed') or (p_status <> 'cancelled' and p_day > p_today) then p_day else date '9999-12-31' end;
$$;

-- Vouchers: the property (the only one of the business, for a voucher that is good everywhere) and what was used of it, on the day of the treatment.
create function private.fin_voucher_uses(p_org uuid)
returns table (voucher_id uuid, n bigint, day date, pence bigint)
language sql stable security definer set search_path = '' as $$
  with r as (
    select x.voucher_id, x.booking_id, sum(x.amount_pence)::bigint as pence, max((x.created_at at time zone 'Europe/London')::date) as booked
    from public.spa_voucher_redemptions x where x.organisation_id = p_org
    -- a booking less what went back; without a booking (deleted), each on its own
    group by x.voucher_id, x.booking_id, case when x.booking_id is null then x.id end having sum(x.amount_pence) <> 0
  ), d as (
    select r.*, coalesce((select min((a.starts_at at time zone 'Europe/London')::date) from public.spa_appointments a where a.booking_id = r.booking_id and a.organisation_id = p_org and a.status <> 'cancelled'), r.booked) as day from r
  )
  select d.voucher_id, row_number() over (partition by d.voucher_id order by d.day, d.booked, d.pence desc), d.day, d.pence from d;
$$;

create function private.fin_held_vouchers(p_org uuid)
returns table (id uuid, location_id uuid, kind text, value_pence bigint, paid_pence bigint, sold_on date, ends_on date, ends_as text)
language sql stable security definer set search_path = '' as $$
  select v.id, coalesce(v.location_id, (select (array_agg(l.id))[1] from public.locations l where l.organisation_id = p_org and l.archived_at is null having count(*) = 1)), v.kind,
    -- a treatment voucher is worth its treatment until it is used, all at once
    case when v.kind = 'value' then v.value_pence else greatest(v.balance_pence, (select coalesce(sum(r.amount_pence), 0) from public.spa_voucher_redemptions r where r.voucher_id = v.id), 1) end::bigint, v.paid_pence::bigint,
    s.day, greatest(e.day, s.day), e.as_
  from public.spa_vouchers v
  cross join lateral (select coalesce(v.paid_on, (v.issued_at at time zone 'Europe/London')::date) as day) s
  cross join lateral (select case when v.status = 'void' then coalesce(v.voided_on, (v.updated_at at time zone 'Europe/London')::date) end as day) o
  -- given back when somebody cancelled it in time, else it ran out after its last day
  cross join lateral (select case when o.day <= v.expires_on then o.day else v.expires_on + 1 end as day, case when o.day <= v.expires_on then 'given_back' else 'ran_out' end as as_) e
  where v.organisation_id = p_org and private.module_enabled(p_org, 'spa');
$$;

-- Everything that came in (above £0) and went out (below). what: opening (first written down), received, used, given_back, ran_out.
create function private.fin_held_moves(p_org uuid)
returns table (location_id uuid, company_id uuid, kind text, day date, what text, pence bigint)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with e as materialized (
    select i.location_id, f.paid_on, f.method = 'moved' as moved, f.refund, case when f.refund then -f.amount_pence else f.amount_pence end::bigint as pence,
      private.fin_event_used_on(v.status, (v.starts_at at time zone 'Europe/London')::date) as used_on
    from public.ev_invoice_payments f join public.ev_invoices i on i.id = f.invoice_id and i.organisation_id = p_org join public.ev_events v on v.id = i.event_id
    where f.organisation_id = p_org and f.reversed_at is null and private.module_enabled(p_org, 'events')
  ), v as materialized (select * from private.fin_held_vouchers(p_org) x where x.paid_pence > 0),
  u as materialized (
    -- what the voucher still holds after each use, to the penny
    select v.id, v.location_id, greatest(u.day, v.sold_on) as day, u.n, v.paid_pence,
      case when v.kind = 'treatment' then 0 else greatest(0, round(v.paid_pence * (v.value_pence - sum(u.pence) over (partition by v.id order by u.n))::numeric / v.value_pence))::bigint end as holds
    from v join private.fin_voucher_uses(p_org) u on u.voucher_id = v.id
  ), w as materialized (
    select x.*, lag(x.pence) over (partition by x.location_id, x.company_id, x.kind order by x.day) as before, lag(x.day) over (partition by x.location_id, x.company_id, x.kind order by x.day) as before_on,
      min(x.day) over (partition by x.location_id, x.company_id, x.kind) as first_on
    from private.fin_held_written(p_org) x
  ), t as materialized (
    select o.location_id, w.company_id, o.day, o.pence from private.fin_day_other o join (select distinct w.location_id, w.company_id, w.first_on from w where w.kind = 'tips' and w.location_id is not null) w on w.location_id = o.location_id and o.day > w.first_on
    where o.organisation_id = p_org and o.kind = 'tips' and o.pence is not null
  ), c as (
    -- between two of them, only what the days don't explain
    select w.*, w.pence - w.before - coalesce((select sum(t.pence) from t where w.kind = 'tips' and t.location_id = w.location_id and t.day > w.before_on and t.day <= w.day), 0)::bigint as rest from w
  ), m as (
    select e.location_id, null::uuid as company_id, 'event_deposits' as kind, e.paid_on as day, case when e.refund and not e.moved then 'given_back' else 'received' end as what, e.pence from e where e.used_on is null or e.paid_on < e.used_on
    union all
    select e.location_id, null, 'event_deposits', e.used_on, 'used', -e.pence from e where e.paid_on < e.used_on
    union all
    select v.location_id, null, 'spa_vouchers', v.sold_on, 'received', v.paid_pence from v
    union all
    select u.location_id, null, 'spa_vouchers', u.day, 'used', u.holds - coalesce(lag(u.holds) over (partition by u.id order by u.n), u.paid_pence) from u
    union all
    select v.location_id, null, 'spa_vouchers', v.ends_on, v.ends_as, -coalesce(z.holds, v.paid_pence) from v left join (select distinct on (u.id) u.id, u.holds from u order by u.id, u.n desc) z on z.id = v.id
    union all
    select c.location_id, c.company_id, c.kind, c.day, case when c.before is null then 'opening' when c.rest > 0 then 'received' else 'used' end, coalesce(c.rest, c.pence) from c
    union all
    select t.location_id, t.company_id, 'tips', t.day, 'received', t.pence from t
  )
  select m.location_id, coalesce(m.company_id, private.fin_company_of(p_org, m.location_id)), m.kind, m.day, m.what, sum(m.pence)::bigint from m
  where m.pence <> 0 or m.what = 'opening' group by m.location_id, m.company_id, m.kind, m.day, m.what;
$$;

-- Vouchers whose price nobody wrote down: what is left of their value at the end of a day, and those that ran out from p_from on.
create function private.fin_held_unpriced(p_org uuid, p_from date, p_on date)
returns table (location_id uuid, ran_out_on date, pence bigint)
language sql stable security definer set search_path = '' as $$
  select v.location_id, case when v.ends_on <= p_on then v.ends_on - 1 end, q.pence
  from private.fin_held_vouchers(p_org) v
  cross join lateral (select v.value_pence - case when v.kind = 'treatment' then v.value_pence * least(count(*), 1) else coalesce(sum(u.pence), 0) end::bigint as pence
                      -- of one that ran out, what is used later on didn't
                      from private.fin_voucher_uses(p_org) u where u.voucher_id = v.id and (u.day <= p_on or v.ends_on <= p_on)) q
  where v.paid_pence is null and v.sold_on <= p_on and (v.ends_on > p_on or v.ends_as = 'ran_out' and v.ends_on >= p_from) and q.pence > 0;
$$;

-- The page: money held for others at the start and at the end of a month (today, in this one), and what happened in between. No names, no codes, no people.
create function public.fin_money_held(p_org uuid, p_location uuid, p_month date)
returns jsonb
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  t constant date := private.org_today(p_org);
  d constant date := least((date_trunc('month', p_month) + interval '1 month - 1 day')::date, private.org_today(p_org));
  v_events constant boolean := coalesce(private.module_enabled(p_org, 'events'), false);
  v_spa constant boolean := coalesce(private.module_enabled(p_org, 'spa'), false);
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, m0, m0, 1);
  return (
    with m as materialized (select * from private.fin_held_moves(p_org) x where (p_location is null or x.location_id = p_location) and x.day <= d),
    w as materialized (select * from private.fin_held_written(p_org) x where (p_location is null or x.location_id = p_location) and x.day <= d),
    -- the properties that something is to be written down for
    l as materialized (select x.id, private.fin_company_of(p_org, x.id) as company_id from public.locations x where x.organisation_id = p_org and (x.id = p_location or p_location is null and x.archived_at is null)),
    k as (
      select u.kind, u.n, case u.kind when 'event_deposits' then v_events when 'spa_vouchers' then v_spa else true end as connected, u.kind not in ('event_deposits', 'spa_vouchers') as typed
      from unnest(array['event_deposits', 'spa_vouchers', 'room_deposits', 'vouchers_other', 'tips', 'other']) with ordinality u(kind, n)
    ), g as (
      select k.*, coalesce(sum(m.pence) filter (where m.day < m0), 0)::bigint as at_start, coalesce(sum(m.pence) filter (where m.day >= m0 and m.what = 'opening'), 0)::bigint as opened,
        coalesce(sum(m.pence) filter (where m.day >= m0 and m.what = 'received'), 0)::bigint as received, coalesce(-sum(m.pence) filter (where m.day >= m0 and m.what = 'used'), 0)::bigint as used,
        coalesce(-sum(m.pence) filter (where m.day >= m0 and m.what = 'given_back'), 0)::bigint as given_back, coalesce(-sum(m.pence) filter (where m.day >= m0 and m.what = 'ran_out'), 0)::bigint as ran_out,
        coalesce(sum(m.pence), 0)::bigint as at_end
      from k left join m on m.kind = k.kind group by k.kind, k.n, k.connected, k.typed
    ), s as (
      select g.*, r.day, r.started, z.missing, z.missing = (select count(*) from l) and r.day is null as nothing
      from g cross join lateral (
        -- the oldest of the last amounts of each property
        select min(y.last) as day, coalesce(bool_or(y.first < m0), false) as started from (select max(w.day) as last, min(w.day) as first from w where w.kind = g.kind group by w.location_id, w.company_id) y) r
      cross join lateral (select count(*) filter (where g.typed and not exists (select 1 from w where w.kind = g.kind and (w.location_id = l.id or w.location_id is null and w.company_id = l.company_id))) as missing from l) z
    ), o as materialized (select x.* from private.fin_held_unpriced(p_org, m0, d) x where p_location is null or x.location_id = p_location),
    x as (   -- without a sale: cancelled, or not confirmed and over
      select i.event_id, sum(case when f.refund then -f.amount_pence else f.amount_pence end)::bigint as pence
      from public.ev_invoice_payments f join public.ev_invoices i on i.id = f.invoice_id join public.ev_events v on v.id = i.event_id
      where v_events and f.organisation_id = p_org and f.reversed_at is null and f.paid_on <= d and (p_location is null or i.location_id = p_location)
        and private.fin_event_expected_on(v.status, (v.starts_at at time zone 'Europe/London')::date, d) = date '9999-12-31'
      group by i.event_id having sum(case when f.refund then -f.amount_pence else f.amount_pence end) > 0
    )
    select jsonb_build_object('month', m0, 'on_day', d, 'today', t,
      'kinds', (select jsonb_agg(jsonb_build_object('kind', s.kind, 'state', case when not s.connected then 'not_connected' when s.nothing then 'not_recorded' when s.missing > 0 then 'partly' else 'ok' end,
          'start_pence', case when s.connected and not s.nothing and (not s.typed or s.started) then s.at_start end, 'opened_pence', s.opened, 'received_pence', s.received, 'used_pence', s.used,
          'given_back_pence', s.given_back, 'ran_out_pence', s.ran_out, 'end_pence', case when s.connected and not s.nothing then s.at_end end, 'written_on', s.day) order by s.n) from s),
      'unpriced', (select jsonb_build_object('count', count(*), 'pence', coalesce(sum(o.pence), 0)) from o where o.ran_out_on is null),
      -- what ran out this month, for the accountant; the value where nobody wrote down a price
      'ran_out', (select coalesce(jsonb_agg(jsonb_build_object('day', q.day, 'paid_pence', q.paid, 'unpriced_count', q.n, 'unpriced_pence', q.value) order by q.day), '[]') from (
          select y.day, sum(y.paid)::bigint as paid, sum(y.n) as n, sum(y.value)::bigint as value from (
            select m.day - 1 as day, -m.pence as paid, 0 as n, 0 as value from m where m.kind = 'spa_vouchers' and m.what = 'ran_out' and m.day >= m0
            union all select o.ran_out_on, 0, 1, o.pence from o where o.ran_out_on is not null) y group by y.day) q),
      'no_sale', (select jsonb_build_object('count', count(*), 'pence', coalesce(sum(x.pence), 0)) from x),
      -- what the daily close says for the month: beside the rest, never added
      'days', (select jsonb_build_object('tips', sum(y.pence) filter (where y.kind = 'tips'), 'vouchers_sold', sum(y.pence) filter (where y.kind = 'vouchers_sold'), 'deposits', sum(y.pence) filter (where y.kind = 'deposits'))
               from private.fin_day_other y where y.organisation_id = p_org and y.day between m0 and d and y.location_id in (select l.id from l)),
      -- vouchers that are good at every property belong to none of them
      'elsewhere', p_location is not null and v_spa and exists (select 1 from private.fin_held_vouchers(p_org) y where y.location_id is null and y.sold_on <= d and y.ends_on > d),
      'typed', case when p_location is not null then (select coalesce(jsonb_object_agg(y.kind, y.pence), '{}') from private.fin_held_typed y where y.location_id = p_location and y.organisation_id = p_org and y.on_day = d) end));
end;
$$;

-- What was there at the end of p_on. p_pence null: take it away. p_was_pence: what the person had in front of them for that day (null: nothing).
create function public.fin_save_held(p_org uuid, p_location uuid, p_kind text, p_on date, p_pence bigint, p_was_pence bigint default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_now bigint;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_check_day(p_on);
  if p_kind is null or p_kind not in ('room_deposits', 'vouchers_other', 'tips', 'other') then raise exception 'Choose what the money is held for.' using errcode = '22023'; end if;
  if p_on is null or p_on > private.org_today(p_org) then raise exception 'Choose a day that is not in the future.' using errcode = '22023'; end if;
  if p_pence not between 0 and 100000000000 then raise exception 'Enter what was held at the end of that day, £0 or more.' using errcode = '22023'; end if;
  perform private.fin_lock(p_org);
  select x.pence into v_now from private.fin_held_typed x where x.location_id = p_location and x.kind = p_kind and x.on_day = p_on;
  if v_now is distinct from p_was_pence and v_now is distinct from p_pence then
    raise exception 'Someone changed this amount after you opened the page. Look at what is saved now, then save again.' using errcode = '22023';
  end if;
  if v_now is not distinct from p_pence then return; end if;
  if p_pence is null then
    delete from private.fin_held_typed x where x.location_id = p_location and x.kind = p_kind and x.on_day = p_on;
  else
    insert into private.fin_held_typed (organisation_id, location_id, kind, on_day, pence, entered_by) values (p_org, p_location, p_kind, p_on, p_pence, (select auth.uid()))
    on conflict (location_id, kind, on_day) do update set pence = excluded.pence, entered_by = excluded.entered_by, updated_at = now();
  end if;
  perform private.fin_audit(p_org, case when p_pence is null then 'delete' when v_now is null then 'insert' else 'update' end, 'fin_held_typed', p_location, array[p_kind]);
end;
$$;

-- The cash flow holds back the same -----------------------------------------------------------

-- Money of guests for events that are still to come. Cash and money moved between invoices aren't among the moves, so here they count from the day they were paid.
create or replace function private.fin_cash_deposits(p_org uuid, p_company uuid)
returns table (event_day date, pence bigint)
language sql stable security definer set search_path = '' as $$
  select d.day, sum(case when f.refund then -f.amount_pence else f.amount_pence end)::bigint
  from private.fin_cash_balance(p_company) b
  join public.ev_invoice_payments f on f.organisation_id = p_org and f.reversed_at is null and f.paid_on <= private.org_today(p_org)
    and (f.paid_on < case when b.has_day then b.on_day + 1 else b.on_day end or f.method = 'moved' or (f.method = 'cash' and not f.refund))
  join public.ev_invoices i on i.id = f.invoice_id join public.ev_events e on e.id = i.event_id
  cross join lateral (select private.fin_event_expected_on(e.status, (e.starts_at at time zone 'Europe/London')::date, private.org_today(p_org)) as day) d
  where d.day >= private.org_today(p_org) and i.location_id in (select p.location_id from private.fin_cash_places(p_org, p_company) p) and private.module_enabled(p_org, 'events')
  group by 1;
$$;

-- Everything but the deposits of events and the tips, as it is today.
create or replace function private.fin_cash_vouchers(p_org uuid, p_company uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(m.pence), 0)::bigint from private.fin_held_moves(p_org) m
  where m.day <= private.org_today(p_org) and m.kind not in ('event_deposits', 'tips') and exists (select 1 from private.fin_cash_places(p_org, p_company) p where p.location_id is not distinct from m.location_id);
$$;

-- Null: nobody has written any down.
create function private.fin_cash_tips(p_org uuid, p_company uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select sum(m.pence)::bigint from private.fin_held_moves(p_org) m where m.day <= private.org_today(p_org) and m.kind = 'tips' and m.company_id = p_company;
$$;

do $patch$
declare
  r record;
  v_fn text; v_def text;
begin
  -- all the changes of one function, then the function
  for r in select * from (values
    ('private.fin_cash_moves(uuid, uuid)', $a$i.id, null::text, 'ahead', (v.starts_at at time zone 'Europe/London')::date$a$, $b$i.id, null::text, 'ahead', private.fin_event_expected_on(v.status, (v.starts_at at time zone 'Europe/London')::date, t)$b$),
    ('private.fin_cash_moves(uuid, uuid)', $a$select q.*, v.status, (v.starts_at at time zone 'Europe/London')::date as event_day$a$, $b$select q.*, v.status, private.fin_event_expected_on(v.status, (v.starts_at at time zone 'Europe/London')::date, t) as event_day$b$),
    ('private.fin_cash_low_week(uuid, uuid)', $a$coalesce((select x.tips_owed_pence from private.fin_cash_settings x where x.company_id = p_company), 0)$a$, $b$coalesce(private.fin_cash_tips(p_org, p_company), 0)$b$),
    ('public.fin_cash_flow(uuid, uuid)', $a$  return v || jsonb_build_object($a$, $b$  return v || jsonb_build_object(
    'settings', v -> 'settings' || jsonb_build_object('tips_owed_pence', private.fin_cash_tips(p_org, v_company)),
    -- in no total: nobody wrote down what was paid for them
    'vouchers_unpriced', (select jsonb_build_object('count', count(*), 'pence', coalesce(sum(o.pence), 0)) from private.fin_held_unpriced(p_org, v_today, v_today) o
                          where o.ran_out_on is null and exists (select 1 from private.fin_cash_places(p_org, v_company) p where p.location_id is not distinct from o.location_id)),$b$),
    ('public.fin_cash_setup(uuid, uuid)', $a$    'today', private.org_today(p_org));$a$, $b$    'today', private.org_today(p_org),
    -- a property has written down its own tips, and those count
    'tips_held', exists (select 1 from private.fin_held_typed t where t.organisation_id = p_org and t.kind = 'tips' and private.fin_company_of(p_org, t.location_id) = v_company));$b$),
    ('public.log_export(uuid, text, jsonb)', $a$    when 'gross_profit' then private.fin_can(p_org, 'finance.view')
$a$, $b$    when 'gross_profit' then private.fin_can(p_org, 'finance.view')
    when 'money_held' then private.fin_can(p_org, 'finance.view')
$b$),
    ('public.log_export(uuid, text, jsonb)', $a$    when 'gross_profit' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
$a$, $b$    when 'gross_profit' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
    when 'money_held' then case when v_location is null then private.fin_whole_business(p_org) else v_location in (select private.fin_locations(p_org)) end
$b$),
    ('public.spa_issue_voucher(uuid, jsonb)', $a$  v_byte int;$a$, $b$  v_byte int;
  v_paid integer; v_paid_on date; v_paid_by text := nullif(p_payload ->> 'paid_by', '');$b$),
    ('public.spa_issue_voucher(uuid, jsonb)', $a$  if v_expires is null or v_expires <$a$, $b$  -- left out: nobody has said what was paid
  begin
    v_paid := (p_payload ->> 'paid_pence')::integer;
    v_paid_on := (p_payload ->> 'paid_on')::date;
  exception when others then
    raise exception 'Enter what was paid, or £0 if it was free.' using errcode = '22023';
  end;
  if v_paid is not null and v_paid not between 0 and 1000000 then
    raise exception 'Enter what was paid, or £0 if it was free.' using errcode = '22023';
  end if;
  if coalesce(v_paid, 0) = 0 then
    v_paid_on := null; v_paid_by := null;
  else
    v_paid_on := coalesce(v_paid_on, (now() at time zone 'Europe/London')::date);
    if v_paid_on not between (now() at time zone 'Europe/London')::date - 366 and (now() at time zone 'Europe/London')::date then
      raise exception 'Choose the day it was paid: today, or in the last year.' using errcode = '22023';
    end if;
    if v_paid_by not in ('cash', 'card', 'bank', 'room', 'other') then
      raise exception 'Choose how it was paid.' using errcode = '22023';
    end if;
  end if;
  if v_expires is null or v_expires <$b$),
    ('public.spa_issue_voucher(uuid, jsonb)', $a$buyer_name, balance_pence, issued_by)$a$, $b$buyer_name, balance_pence, paid_pence, paid_on, paid_by, issued_by)$b$),
    ('public.spa_issue_voucher(uuid, jsonb)', $a$v_buyer, v_balance,$a$, $b$v_buyer, v_balance, v_paid, v_paid_on, v_paid_by,$b$)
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
end;
$patch$;

revoke all on function private.spa_voucher_voided(), private.fin_held_written(uuid), private.fin_event_used_on(text, date), private.fin_event_expected_on(text, date, date), private.fin_voucher_uses(uuid), private.fin_held_vouchers(uuid),
  private.fin_held_moves(uuid), private.fin_held_unpriced(uuid, date, date), private.fin_cash_tips(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fin_money_held(uuid, uuid, date), public.fin_save_held(uuid, uuid, text, date, bigint, bigint) from public, anon;
grant execute on function public.fin_money_held(uuid, uuid, date), public.fin_save_held(uuid, uuid, text, date, bigint, bigint) to authenticated;
