-- Taventra Hub · Finance Part 3 (12): what the review of the money held found (28/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 8.
--  * A voucher whose price nobody wrote down counts with the value that is left, on a line of its own, here and in the cash flow: an estimate, until somebody who may issue vouchers writes the price down.
--    A month that is locked doesn't stop that: what is held is not in its profit and loss, which stays as it was signed. The money held of past months is worked out again.
--  * A closing stock value that somebody typed wins over the £0 of a line whose last item was archived.
--  * A deposit of an event without a sale (cancelled, or over and never confirmed) can be answered "kept": it leaves the money held on that day, on a line of its own, and is never a sale by itself.
--    Money that a credit note says is owed back can't be kept. If the booking is on again, it is a sale after all and the answer counts for nothing.
--  * The tips typed for a company are those of all its properties. What a property writes down itself comes out of them, and the rest counts for the others until every one has written its own.
--  * A treatment that a guest didn't come to is no sale: the part of the voucher that paid for it leaves on that day, on a line of its own. Each treatment of a booking counts on its own day.
--  * Money moved to another event after the day of the first one: not used after all, and it came in once.
-- Previous versions: all of private.fin_held_*, fin_voucher_uses, fin_cash_deposits, fin_cash_setup, fin_cash_flow, fin_money_held 20270113100110; fin_stock_ends 20270113100100; ev_record_payment, ev_reverse_payment 20270103100020.
-- Tests: supabase/tests/fin_money_held_test.sql, fin_cash_flow_test.sql, events_invoices_test.sql

-- Deposits that are kept -----------------------------------------------------------------------

create table private.ev_kept (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  invoice_id uuid not null,
  amount_pence integer not null check (amount_pence between 1 and 100000000),
  kept_on date not null,
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now(),
  reversed_by uuid references public.profiles (id) on delete set null,
  reversed_at timestamptz,
  foreign key (invoice_id, organisation_id) references public.ev_invoices (id, organisation_id)
);
create index ev_kept_invoice_idx on private.ev_kept (invoice_id, organisation_id);
create index ev_kept_org_idx on private.ev_kept (organisation_id);
create index ev_kept_recorded_by_idx on private.ev_kept (recorded_by);
create index ev_kept_reversed_by_idx on private.ev_kept (reversed_by);
create trigger ev_kept_fixed before update on private.ev_kept for each row execute function private.ev_keep_as_written('reversed_by', 'reversed_at');
create trigger ev_kept_audit after insert or update or delete on private.ev_kept for each row execute function private.audit_row_change('organisation_id', 'amount_pence');
alter table private.ev_kept enable row level security;
revoke all on private.ev_kept from public, anon, authenticated;

create function private.ev_kept_pence(p_invoice uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(k.amount_pence), 0)::integer from private.ev_kept k where k.invoice_id = p_invoice and k.reversed_at is null;
$$;

-- What nobody has answered for yet: paid, not owed back and not kept. Null: the booking is on, so there is nothing to answer.
create function private.ev_deposit_left(i public.ev_invoices)
returns integer
language sql stable security definer set search_path = '' as $$
  select case when i.kind <> 'credit' and private.fin_event_expected_on(e.status, (e.starts_at at time zone 'Europe/London')::date, private.org_today(i.organisation_id)) = date '9999-12-31'
    then greatest(0, least(m.paid_pence, m.total_pence - m.credited_pence) - private.ev_kept_pence(i.id)) end
  from public.ev_events e cross join lateral private.ev_invoice_money(i.organisation_id, null, null, i.id) m where e.id = i.event_id;
$$;

create function public.ev_deposit_answers(p_org uuid, p_invoice uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i public.ev_invoices;
begin
  select * into i from public.ev_invoices x where x.id = p_invoice and x.organisation_id = p_org;
  perform private.ev_require_invoices(p_org, i.location_id);
  return jsonb_build_object('left_pence', private.ev_deposit_left(i), 'kept_pence', private.ev_kept_pence(i.id),
    'kept', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'pence', k.amount_pence, 'day', k.kept_on, 'by', k.recorded_by, 'taken_back_at', k.reversed_at, 'taken_back_by', k.reversed_by) order by k.kept_on, k.recorded_at) from private.ev_kept k where k.invoice_id = i.id), '[]'));
end;
$$;

-- p_seen: what was left to answer for on the page.
create function public.ev_keep_deposit(p_org uuid, p_invoice uuid, p_amount integer, p_on date, p_seen integer)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  i public.ev_invoices := private.ev_invoice_for_holder(p_org, p_invoice);
  v_left integer := private.ev_deposit_left(i);
  v_id uuid;
begin
  if v_left is null then raise exception 'Only the deposit of a cancelled booking, or of one that is over and was never confirmed, can be kept.' using errcode = '22023'; end if;
  if v_left is distinct from p_seen then raise exception 'A payment, credit note or answer was added since you opened the page. Refresh the page and look again.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount not between 1 and v_left then raise exception 'Give the amount that you keep: more than zero, and no more than is left.' using errcode = '22023'; end if;
  if p_on is null or p_on > private.org_today(p_org) or p_on < (select max(f.paid_on) from public.ev_invoice_payments f where f.invoice_id = i.id and f.reversed_at is null and not f.refund) then
    raise exception 'Give the day you decided to keep it: not before it was paid, and not in the future.' using errcode = '22023';
  end if;
  insert into private.ev_kept (organisation_id, invoice_id, amount_pence, kept_on, recorded_by) values (p_org, i.id, p_amount, p_on, (select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;

create function public.ev_take_back_kept(p_org uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.ev_invoice_for_holder(p_org, (select k.invoice_id from private.ev_kept k where k.id = p_id and k.organisation_id = p_org));
  update private.ev_kept k set reversed_at = now(), reversed_by = (select auth.uid()) where k.id = p_id and k.organisation_id = p_org and k.reversed_at is null;
  if not found then raise exception 'This answer has been taken back already.' using errcode = 'P0001'; end if;
end;
$$;

-- What was paid for a voucher, later on --------------------------------------------------------

-- p_price and p_was: {paid_pence, paid_on, paid_by}. p_was is what the person had in front of them ({}: nothing recorded).
create function public.spa_set_voucher_price(p_org uuid, p_id uuid, p_price jsonb, p_was jsonb default '{}')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.spa_vouchers;
  t constant date := (now() at time zone 'Europe/London')::date;
  v_paid integer; v_on date; v_by text := nullif(p_price ->> 'paid_by', '');
  v_now jsonb;
begin
  select * into v from public.spa_vouchers x where x.id = p_id and x.organisation_id = p_org for update;
  if v.id is null or not private.spa_voucher_can(p_org, v.location_id, 'spa.manage') then raise exception 'You cannot change this voucher.' using errcode = '42501'; end if;
  begin
    v_paid := (p_price ->> 'paid_pence')::integer; v_on := (p_price ->> 'paid_on')::date;
  exception when others then v_paid := null;
  end;
  if v_paid is null or v_paid not between 0 and 1000000 then raise exception 'Enter what was paid, or £0 if it was free.' using errcode = '22023'; end if;
  if v_paid = 0 then
    v_on := null; v_by := null;
  else
    if v_on is null or v_on > t or v_on < (v.issued_at at time zone 'Europe/London')::date - 366 then raise exception 'Choose the day it was paid: not in the future, and no more than a year before it was issued.' using errcode = '22023'; end if;
    if v_by is null or v_by not in ('cash', 'card', 'bank', 'room', 'other') then raise exception 'Choose how it was paid.' using errcode = '22023'; end if;
  end if;
  v_now := jsonb_strip_nulls(jsonb_build_object('paid_pence', v.paid_pence, 'paid_on', v.paid_on, 'paid_by', v.paid_by));
  if v_now = jsonb_strip_nulls(jsonb_build_object('paid_pence', v_paid, 'paid_on', v_on, 'paid_by', v_by)) then return; end if;
  if v_now <> jsonb_strip_nulls(coalesce(p_was, '{}')) then raise exception 'Someone changed this price after you opened the page. Look at what is saved now, then save again.' using errcode = '22023'; end if;
  -- the audit of the table records it, without the code and the buyer
  update public.spa_vouchers x set paid_pence = v_paid, paid_on = v_on, paid_by = v_by, updated_at = now() where x.id = v.id;
end;
$$;

-- What is held ---------------------------------------------------------------------------------

drop function private.fin_held_written(uuid);
drop function private.fin_voucher_uses(uuid);
drop function private.fin_held_vouchers(uuid);

-- The tips typed for a company with several properties: what of them is not a property's own. opening: what the others hold, less what they write down themselves later on.
-- used: the rest, on the day that the last of them has written its own.
create function private.fin_held_company_tips(p_org uuid)
returns table (company_id uuid, day date, what text, pence bigint)
language sql stable security definer set search_path = '' as $$
  with l as (select x.id, private.fin_company_of(p_org, x.id) as company_id from public.locations x where x.organisation_id = p_org and x.archived_at is null),
  s as (
    select s.company_id, s.tips_owed_pence as pence, s.tips_on as day from private.fin_cash_settings s join private.fin_companies c on c.id = s.company_id and c.archived_at is null
    where s.organisation_id = p_org and s.tips_owed_pence is not null and (select count(*) from l where l.company_id = s.company_id) <> 1
  ), o as (   -- what each property says of that day, and else the first that it says after it
    select s.company_id, l.id, b.pence + coalesce((select sum(t.pence) from private.fin_day_other t where t.location_id = l.id and t.kind = 'tips' and t.day > b.on_day and t.day <= s.day), 0) as then_pence, n.on_day as later_on, n.pence as later_pence
    from s join l on l.company_id = s.company_id
    left join lateral (select t.on_day, t.pence from private.fin_held_typed t where t.location_id = l.id and t.kind = 'tips' and t.on_day <= s.day order by t.on_day desc limit 1) b on true
    left join lateral (select t.on_day, t.pence from private.fin_held_typed t where b.on_day is null and t.location_id = l.id and t.kind = 'tips' and t.on_day > s.day order by t.on_day limit 1) n on true
  ), r as (
    select s.company_id, s.day, greatest(0, s.pence - coalesce(sum(o.then_pence), 0))::bigint as pence, count(o.id) filter (where o.then_pence is null) as open
    from s left join o on o.company_id = s.company_id group by s.company_id, s.day, s.pence having count(o.id) = 0 or count(o.id) filter (where o.then_pence is null) > 0
  ), f as (
    select r.company_id, r.pence, r.open, o.later_on, row_number() over w as n, greatest(0, r.pence - sum(o.later_pence) over w)::bigint as rest, greatest(0, r.pence - (sum(o.later_pence) over w - o.later_pence))::bigint as before
    from r join o on o.company_id = r.company_id and o.later_on is not null window w as (partition by r.company_id order by o.later_on, o.id)
  )
  select r.company_id, r.day, 'opening', r.pence from r
  union all select f.company_id, f.later_on, 'opening', f.rest - f.before from f
  union all select f.company_id, f.later_on, 'used', -f.rest from f where f.n = f.open;
$$;

-- What was there at the end of a day. The tips of the cash flow belong to a company: to its property where it has only one, else to no property, until ends_on.
create function private.fin_held_written(p_org uuid)
returns table (location_id uuid, company_id uuid, kind text, day date, pence bigint, ends_on date)
language sql stable security definer set search_path = '' as $$
  select t.location_id, private.fin_company_of(p_org, t.location_id), t.kind, t.on_day, t.pence, null::date from private.fin_held_typed t where t.organisation_id = p_org
  union all
  select l.id, s.company_id, 'tips', s.tips_on, s.tips_owed_pence, null
  from private.fin_cash_settings s join private.fin_companies c on c.id = s.company_id and c.archived_at is null
  cross join lateral (select (array_agg(x.id))[1] as id from public.locations x where x.organisation_id = p_org and x.archived_at is null and private.fin_company_of(p_org, x.id) = s.company_id having count(*) = 1) l
  where s.organisation_id = p_org and s.tips_owed_pence is not null and not exists (select 1 from private.fin_held_typed t where t.location_id = l.id and t.kind = 'tips' and t.on_day = s.tips_on)
  union all
  select null, x.company_id, 'tips', min(x.day), (array_agg(x.pence order by x.day, x.pence desc) filter (where x.what = 'opening'))[1], max(x.day) filter (where x.what = 'used') from private.fin_held_company_tips(p_org) x group by x.company_id;
$$;

-- What was used of a voucher, by the treatments that it paid for: each on its day, by its part of the price. no_show: the guest didn't come, so there is no sale.
create function private.fin_voucher_uses(p_org uuid)
returns table (voucher_id uuid, n bigint, day date, pence bigint, no_show boolean)
language sql stable security definer set search_path = '' as $$
  with r as (
    select x.voucher_id, x.booking_id, sum(x.amount_pence)::bigint as pence, max((x.created_at at time zone 'Europe/London')::date) as booked,
      -- the one treatment that a treatment voucher paid for
      (array_agg(x.appointment_id order by x.created_at desc) filter (where x.appointment_id is not null))[1] as appointment_id
    from public.spa_voucher_redemptions x where x.organisation_id = p_org
    -- a booking less what went back; without a booking (deleted), each on its own
    group by x.voucher_id, x.booking_id, case when x.booking_id is null then x.id end having sum(x.amount_pence) <> 0
  ), a as (
    select r.voucher_id, r.booking_id, (a.starts_at at time zone 'Europe/London')::date as day, a.status = 'no_show' as no_show, sum(coalesce(a.price_pence, 0))::numeric as price, count(*) as n
    from r join public.spa_appointments a on a.booking_id = r.booking_id and a.organisation_id = p_org and a.status <> 'cancelled' and (r.appointment_id is null or a.id = r.appointment_id) group by 1, 2, 3, 4
  ), p as (   -- without prices, every treatment the same
    select a.*, case when sum(a.price) over b > 0 then a.price / sum(a.price) over b else a.n / sum(a.n) over b end as part from a window b as (partition by a.voucher_id, a.booking_id)
  ), c as (select p.*, sum(p.part) over (partition by p.voucher_id, p.booking_id order by p.day, p.no_show) as upto from p),
  d as (
    select r.voucher_id, r.booked, coalesce(c.day, r.booked) as day, coalesce(c.no_show, false) as no_show, coalesce(round(r.pence * round(c.upto, 12)) - round(r.pence * round(c.upto - c.part, 12)), r.pence)::bigint as pence
    from r left join c on c.voucher_id = r.voucher_id and c.booking_id = r.booking_id
  )
  select d.voucher_id, row_number() over (partition by d.voucher_id order by d.day, d.booked, d.no_show, d.pence desc), d.day, d.pence, d.no_show from d where d.pence <> 0;
$$;

-- Vouchers: the property (the only one of the business, for a voucher that is good everywhere), what was paid, or its value where nobody wrote that down, and when it ends.
create function private.fin_held_vouchers(p_org uuid)
returns table (id uuid, location_id uuid, kind text, value_pence bigint, paid_pence bigint, priced boolean, sold_on date, ends_on date, ends_as text)
language sql stable security definer set search_path = '' as $$
  select v.id, coalesce(v.location_id, (select (array_agg(l.id))[1] from public.locations l where l.organisation_id = p_org and l.archived_at is null having count(*) = 1)), v.kind,
    w.pence, coalesce(v.paid_pence, w.pence)::bigint, v.paid_pence is not null, s.day, greatest(e.day, s.day), e.as_
  from public.spa_vouchers v
  -- a treatment voucher is worth its treatment until it is used, all at once
  cross join lateral (select case when v.kind = 'value' then v.value_pence else greatest(v.balance_pence, (select coalesce(sum(r.amount_pence), 0) from public.spa_voucher_redemptions r where r.voucher_id = v.id), 1) end::bigint as pence) w
  cross join lateral (select coalesce(v.paid_on, (v.issued_at at time zone 'Europe/London')::date) as day) s
  cross join lateral (select case when v.status = 'void' then coalesce(v.voided_on, (v.updated_at at time zone 'Europe/London')::date) end as day) o
  -- given back when somebody cancelled it in time, else it ran out after its last day
  cross join lateral (select case when o.day <= v.expires_on then o.day else v.expires_on + 1 end as day, case when o.day <= v.expires_on then 'given_back' else 'ran_out' end as as_) e
  where v.organisation_id = p_org and private.module_enabled(p_org, 'spa');
$$;

-- Vouchers whose price nobody wrote down, one row each: what is left of their value at the end of a day, and those that ran out from p_from on. Their sum is the end of the line spa_unpriced.
create or replace function private.fin_held_unpriced(p_org uuid, p_from date, p_on date)
returns table (location_id uuid, ran_out_on date, pence bigint)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with v as materialized (
    select x.* from private.fin_held_vouchers(p_org) x where not x.priced and x.sold_on <= p_on and (x.ends_on > p_on or x.ends_as = 'ran_out' and x.ends_on >= p_from)
  ), u as materialized (select x.* from private.fin_voucher_uses(p_org) x),
  q as (
    select v.id, v.location_id, v.ends_on, v.value_pence - case when v.kind = 'treatment' then v.value_pence * least(count(u.voucher_id), 1) else coalesce(sum(u.pence), 0) end as pence
    -- of one that ran out, what is used later on didn't
    from v left join u on u.voucher_id = v.id and (u.day <= p_on or v.ends_on <= p_on) group by v.id, v.location_id, v.ends_on, v.value_pence, v.kind
  )
  select q.location_id, case when q.ends_on <= p_on then q.ends_on - 1 end, q.pence::bigint from q where q.pence > 0;
$$;

-- Everything that came in (above £0) and went out (below). what: opening (first written down), received, used, given_back, ran_out, kept (a deposit of an event without a sale), no_show (a treatment without a guest).
create or replace function private.fin_held_moves(p_org uuid)
returns table (location_id uuid, company_id uuid, kind text, day date, what text, pence bigint)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with e as materialized (
    select i.location_id, f.paid_on, f.method = 'moved' as moved, f.refund, case when f.refund then -f.amount_pence else f.amount_pence end::bigint as pence,
      private.fin_event_used_on(v.status, (v.starts_at at time zone 'Europe/London')::date) as used_on
    from public.ev_invoice_payments f join public.ev_invoices i on i.id = f.invoice_id and i.organisation_id = p_org join public.ev_events v on v.id = i.event_id
    where f.organisation_id = p_org and f.reversed_at is null and private.module_enabled(p_org, 'events')
  ), v as materialized (select x.*, case when x.priced then 'spa_vouchers' else 'spa_unpriced' end as line from private.fin_held_vouchers(p_org) x where x.paid_pence > 0),
  u as materialized (
    -- what the voucher still holds after each use, to the penny
    select v.id, v.location_id, v.line, greatest(u.day, v.sold_on) as day, u.n, u.no_show, v.paid_pence,
      case when v.kind = 'treatment' then 0 else greatest(0, round(v.paid_pence * (v.value_pence - sum(u.pence) over (partition by v.id order by u.n))::numeric / v.value_pence))::bigint end as holds
    from v join private.fin_voucher_uses(p_org) u on u.voucher_id = v.id
  ), w as materialized (
    select x.*, lag(x.pence) over (partition by x.location_id, x.company_id, x.kind order by x.day) as before, lag(x.day) over (partition by x.location_id, x.company_id, x.kind order by x.day) as before_on,
      min(x.day) over (partition by x.location_id, x.company_id, x.kind) as first_on
    from private.fin_held_written(p_org) x where x.location_id is not null
  ), t as materialized (
    select o.location_id, w.company_id, o.day, o.pence from private.fin_day_other o join (select distinct w.location_id, w.company_id, w.first_on from w where w.kind = 'tips') w on w.location_id = o.location_id and o.day > w.first_on
    where o.organisation_id = p_org and o.kind = 'tips' and o.pence is not null
  ), c as (
    -- between two of them, only what the days don't explain
    select w.*, w.pence - w.before - coalesce((select sum(t.pence) from t where w.kind = 'tips' and t.location_id = w.location_id and t.day > w.before_on and t.day <= w.day), 0)::bigint as rest from w
  ), m as (
    -- moved between events: it came in once, whichever of the two days is over
    select e.location_id, null::uuid as company_id, 'event_deposits' as kind, e.paid_on as day, case when e.refund and not e.moved then 'given_back' else 'received' end as what, e.pence from e where e.used_on is null or e.paid_on < e.used_on or e.moved
    union all
    select e.location_id, null, 'event_deposits', greatest(e.used_on, e.paid_on), 'used', -e.pence from e where e.paid_on < e.used_on or e.moved and e.used_on is not null
    union all
    select i.location_id, null, 'event_deposits', k.kept_on, 'kept', -k.amount_pence from private.ev_kept k join public.ev_invoices i on i.id = k.invoice_id join public.ev_events v on v.id = i.event_id
    where k.organisation_id = p_org and k.reversed_at is null and private.module_enabled(p_org, 'events') and private.fin_event_expected_on(v.status, (v.starts_at at time zone 'Europe/London')::date, private.org_today(p_org)) = date '9999-12-31'
    union all
    select v.location_id, null, v.line, v.sold_on, 'received', v.paid_pence from v
    union all
    select u.location_id, null, u.line, u.day, case when u.no_show then 'no_show' else 'used' end, u.holds - coalesce(lag(u.holds) over (partition by u.id order by u.n), u.paid_pence) from u
    union all
    select v.location_id, null, v.line, v.ends_on, v.ends_as, -coalesce(z.holds, v.paid_pence) from v left join (select distinct on (u.id) u.id, u.holds from u order by u.id, u.n desc) z on z.id = v.id
    union all
    select c.location_id, c.company_id, c.kind, c.day, case when c.before is null then 'opening' when c.rest > 0 then 'received' else 'used' end, coalesce(c.rest, c.pence) from c
    union all
    select t.location_id, t.company_id, 'tips', t.day, 'received', t.pence from t
    union all
    select null, x.company_id, 'tips', x.day, x.what, x.pence from private.fin_held_company_tips(p_org) x
  )
  select m.location_id, coalesce(m.company_id, private.fin_company_of(p_org, m.location_id)), m.kind, m.day, m.what, sum(m.pence)::bigint from m
  where m.pence <> 0 or m.what = 'opening' group by m.location_id, m.company_id, m.kind, m.day, m.what;
$$;

-- As before, less what is kept.
create or replace function private.fin_cash_deposits(p_org uuid, p_company uuid)
returns table (event_day date, pence bigint)
language sql stable security definer set search_path = '' as $$
  with p as materialized (select x.location_id from private.fin_cash_places(p_org, p_company) x)
  select q.day, sum(q.pence)::bigint from (
    select d.day, case when f.refund then -f.amount_pence else f.amount_pence end as pence
    from private.fin_cash_balance(p_company) b
    join public.ev_invoice_payments f on f.organisation_id = p_org and f.reversed_at is null and f.paid_on <= private.org_today(p_org)
      and (f.paid_on < case when b.has_day then b.on_day + 1 else b.on_day end or f.method = 'moved' or (f.method = 'cash' and not f.refund))
    join public.ev_invoices i on i.id = f.invoice_id join public.ev_events e on e.id = i.event_id
    cross join lateral (select private.fin_event_expected_on(e.status, (e.starts_at at time zone 'Europe/London')::date, private.org_today(p_org)) as day) d
    where d.day >= private.org_today(p_org) and i.location_id in (select p.location_id from p)
    union all
    select date '9999-12-31', m.pence from private.fin_held_moves(p_org) m where m.kind = 'event_deposits' and m.what = 'kept' and m.location_id in (select p.location_id from p)
  ) q where private.module_enabled(p_org, 'events') group by 1;
$$;

do $patch$
declare
  r record;
  v_fn text; v_def text;
begin
  -- all the changes of one function, then the function
  for r in select * from (values
    ('public.ev_record_payment(uuid, uuid, integer, date, text, text, boolean, boolean, integer)', $a$      raise exception 'A refund cannot be more than was paid on this invoice.' using errcode = '22023';
    end if;$a$, $b$      raise exception 'A refund cannot be more than was paid on this invoice.' using errcode = '22023';
    end if;
    if p_amount > m.paid_pence - private.ev_kept_pence(i.id) then
      raise exception 'You said that you keep part of this money. Take that answer back first.' using errcode = '22023';
    end if;$b$),
    ('public.ev_reverse_payment(uuid, uuid, text)', $a$  v_paid_on := private.ev_deposit_paid_on(i.event_id);$a$, $b$  if not p.refund and m.paid_pence - p.amount_pence < private.ev_kept_pence(i.id) then
    raise exception 'You said that you keep this money. Take that answer back first.' using errcode = 'P0001';
  end if;
  v_paid_on := private.ev_deposit_paid_on(i.event_id);$b$),
    ('private.fin_stock_ends(uuid, uuid, text, date)', $a$  if state = 'no_count' and v_stock
$a$, $b$  if state = 'no_count' and v_stock
    and not exists (select 1 from private.fin_stock_values x where x.location_id = p_location and x.organisation_id = p_org and x.line = p_line and x.on_day = p_on)
$b$),
    ('public.fin_cash_setup(uuid, uuid)', $a$    -- a property has written down its own tips, and those count
    'tips_held', exists (select 1 from private.fin_held_typed t where t.organisation_id = p_org and t.kind = 'tips' and private.fin_company_of(p_org, t.location_id) = v_company));$a$, $b$    -- properties have written down their own tips: some, all of several, or the only one, where the newest amount counts
    'tips_use', (select case when count(l.typed) filter (where l.typed) = 0 then null when count(*) = 1 then 'newest' when bool_and(l.typed) then 'all' else 'some' end
                 from (select exists (select 1 from private.fin_held_typed t where t.location_id = x.id and t.kind = 'tips') as typed from public.locations x
                       where x.organisation_id = p_org and x.archived_at is null and private.fin_company_of(p_org, x.id) = v_company) l));$b$),
    ('public.fin_cash_flow(uuid, uuid)', $a$    -- in no total: nobody wrote down what was paid for them$a$, $b$    -- the part of the tips that is the company's own amount, and the properties that no amount says anything about while others have one
    'tips_note', (select jsonb_build_object('company_pence', coalesce((select sum(m.pence) from private.fin_held_moves(p_org) m where m.kind = 'tips' and m.location_id is null and m.company_id = v_company and m.day <= v_today), 0),
      'missing', case when private.fin_cash_tips(p_org, v_company) is null then 0 else (select count(*) from public.locations l where l.organisation_id = p_org and l.archived_at is null and private.fin_company_of(p_org, l.id) = v_company
        and not exists (select 1 from private.fin_held_written(p_org) w where w.kind = 'tips' and w.day <= v_today and (w.location_id = l.id or w.location_id is null and w.company_id = v_company and coalesce(w.ends_on > v_today, true)))) end)),
    -- in the total with their value: nobody wrote down what was paid for them$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$case u.kind when 'event_deposits' then v_events when 'spa_vouchers' then v_spa else true end as connected, u.kind not in ('event_deposits', 'spa_vouchers') as typed$a$,
      $b$case when u.kind = 'event_deposits' then v_events when u.kind like 'spa\_%' then v_spa else true end as connected, u.kind <> 'event_deposits' and u.kind not like 'spa\_%' as typed$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$array['event_deposits', 'spa_vouchers', 'room_deposits',$a$, $b$array['event_deposits', 'spa_vouchers', 'spa_unpriced', 'room_deposits',$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$        coalesce(sum(m.pence), 0)::bigint as at_end$a$, $b$        coalesce(-sum(m.pence) filter (where m.day >= m0 and m.what = 'kept'), 0)::bigint as kept, coalesce(-sum(m.pence) filter (where m.day >= m0 and m.what = 'no_show'), 0)::bigint as no_show,
        coalesce(sum(m.pence) filter (where k.kind = 'tips' and m.location_id is null), 0)::bigint as of_company, coalesce(sum(m.pence), 0)::bigint as at_end$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$select min(y.last) as day,$a$, $b$select min(y.last) filter (where y.counts) as day,$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$select max(w.day) as last, min(w.day) as first from w$a$, $b$select max(w.day) as last, min(w.day) as first, bool_or(coalesce(w.ends_on > d, true)) as counts from w$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$w.location_id is null and w.company_id = l.company_id)))$a$, $b$w.location_id is null and w.company_id = l.company_id and coalesce(w.ends_on > d, true))))$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$      select i.event_id, sum(case when f.refund then -f.amount_pence else f.amount_pence end)::bigint as pence
      from public.ev_invoice_payments f$a$, $b$      select i.event_id, sum(f.pence)::bigint as pence
      from (select y.organisation_id, y.invoice_id, y.reversed_at, y.paid_on, case when y.refund then -y.amount_pence else y.amount_pence end as pence from public.ev_invoice_payments y
            union all select y.organisation_id, y.invoice_id, y.reversed_at, y.kept_on, -y.amount_pence from private.ev_kept y) f$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$      group by i.event_id having sum(case when f.refund then -f.amount_pence else f.amount_pence end) > 0$a$, $b$      group by i.event_id having sum(f.pence) > 0$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$'ran_out_pence', s.ran_out,$a$, $b$'ran_out_pence', s.ran_out, 'kept_pence', s.kept, 'no_show_pence', s.no_show, 'company_pence', s.of_company,$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$      'no_sale', (select$a$, $b$      -- what left without a sale and wasn't given back, for the accountant
      'kept', (select coalesce(jsonb_agg(jsonb_build_object('day', q.day, 'what', q.what, 'pence', q.pence) order by q.day, q.what), '[]') from (
          select m.day, case m.what when 'kept' then 'deposit' else m.what end as what, -sum(m.pence)::bigint as pence from m where m.what in ('kept', 'no_show') and m.day >= m0 group by m.day, m.what) q),
      -- the invoices of the deposits that nobody has answered for: a way to them, for the 20 oldest, without their numbers
      'to_answer', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'pence', q.pence) order by q.issued_on, q.id), '[]') from (
          select i.id, i.issued_on, private.ev_deposit_left(i) as pence from public.ev_invoices i
          where i.organisation_id = p_org and i.event_id in (select x.event_id from x) and private.ev_deposit_left(i) > 0 order by i.issued_on, i.id limit 20) q),
      'no_sale', (select$b$)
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

-- An open month may have been worked out with the £0: again when somebody looks.
update private.fin_month_runs r set modules = '' where exists (select 1 from private.fin_stock_values x where x.location_id = r.location_id and date_trunc('month', x.on_day) in (r.month, r.month - interval '1 month'))
  and not exists (select 1 from private.fin_latest_months(r.organisation_id) m where m.location_id is not distinct from r.location_id and m.month = r.month and m.status = 'locked');

revoke all on function private.ev_kept_pence(uuid), private.ev_deposit_left(public.ev_invoices), private.fin_held_company_tips(uuid), private.fin_held_written(uuid), private.fin_voucher_uses(uuid), private.fin_held_vouchers(uuid) from public, anon, authenticated;
revoke all on function public.ev_deposit_answers(uuid, uuid), public.ev_keep_deposit(uuid, uuid, integer, date, integer), public.ev_take_back_kept(uuid, uuid), public.spa_set_voucher_price(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ev_deposit_answers(uuid, uuid), public.ev_keep_deposit(uuid, uuid, integer, date, integer), public.ev_take_back_kept(uuid, uuid), public.spa_set_voucher_price(uuid, uuid, jsonb, jsonb) to authenticated;
