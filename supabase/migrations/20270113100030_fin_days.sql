-- Taventra Hub · Finance Part 3 (3/8): the day (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 3.
--
--  * private.fin_days holds each property's day as it is now; private.fin_day_closes a copy of everything it showed each time it was closed. A copy never
--    changes: reopening a day keeps it, and closing again adds the next version with who opened the day and why.
--  * Sales are read, never kept twice: from private.fin_takings by the trading day, and from Spa and Events by the calendar day, like the month. Typing them here
--    writes the same public.sales_records row as Takings. VAT and the food and drink split stand beside them; neither is ever worked out from a rate.
--  * Event sales are paid by invoice, not at a till: the day shows them, and what the tills have to explain leaves them out. An event payment that was
--    taken that day is offered, and counted once.
--  * What is not known makes a total unknown, never lower.
--  * Lock order: the day, then the business. A typed sale of a closed day is refused wherever it is typed; a connected till's is stored, and the day
--    reads "Changed after closing".
-- Tests: supabase/tests/fin_days_test.sql

create table private.fin_days (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  status text not null default 'draft' check (status in ('draft', 'handed_in', 'closed', 'reopened')),
  revision integer not null default 1 check (revision >= 1),   -- one more with every change
  submitted_by uuid references public.profiles (id) on delete set null,
  submitted_at timestamptz,
  signed_by uuid references public.profiles (id) on delete set null,
  signed_at timestamptz,
  sent_back_by uuid references public.profiles (id) on delete set null,
  sent_back_at timestamptz,
  sent_back_reason text check (char_length(btrim(sent_back_reason)) between 2 and 300),
  reopened_by uuid references public.profiles (id) on delete set null,
  reopened_at timestamptz,
  reopened_reason text check (char_length(btrim(reopened_reason)) between 2 and 300),
  updated_at timestamptz not null default clock_timestamp(),
  unique (location_id, day),
  check (status not in ('handed_in', 'closed') or submitted_at is not null),
  check ((status = 'closed') = (signed_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_days_location_idx on private.fin_days (location_id, organisation_id);
create index fin_days_org_idx on private.fin_days (organisation_id, status);
create index fin_days_submitted_by_idx on private.fin_days (submitted_by);
create index fin_days_signed_by_idx on private.fin_days (signed_by);
create index fin_days_sent_back_by_idx on private.fin_days (sent_back_by);
create index fin_days_reopened_by_idx on private.fin_days (reopened_by);

create table private.fin_day_closes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  version integer not null check (version >= 1),
  figures jsonb not null,
  one_person boolean not null,                                 -- whoever signed had counted, or had handed the day in
  submitted_by uuid references public.profiles (id) on delete set null,
  submitted_at timestamptz not null,
  signed_by uuid references public.profiles (id) on delete set null,
  signed_at timestamptz not null default clock_timestamp(),
  -- version 2 and later: who opened the version before it, and why
  reopened_by uuid references public.profiles (id) on delete set null,
  reopened_at timestamptz,
  reopened_reason text,
  unique (location_id, day, version),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_day_closes_location_idx on private.fin_day_closes (location_id, organisation_id);
create index fin_day_closes_org_idx on private.fin_day_closes (organisation_id);
create index fin_day_closes_submitted_by_idx on private.fin_day_closes (submitted_by);
create index fin_day_closes_signed_by_idx on private.fin_day_closes (signed_by);
create index fin_day_closes_reopened_by_idx on private.fin_day_closes (reopened_by);
create trigger fin_day_closes_fixed before update on private.fin_day_closes for each row execute function private.ev_keep_as_written();

create table private.fin_day_sales (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  stream text not null check (stream in ('rooms', 'food_drink', 'events', 'spa', 'other')),
  vat_pence bigint check (vat_pence between 0 and 100000000000),
  food_pence bigint check (food_pence between 0 and 100000000000),
  drink_pence bigint check (drink_pence between 0 and 100000000000),
  primary key (location_id, day, stream),
  check ((food_pence is null) = (drink_pence is null)),
  check (stream = 'food_drink' or food_pence is null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_day_sales_location_idx on private.fin_day_sales (location_id, organisation_id);
create index fin_day_sales_org_idx on private.fin_day_sales (organisation_id);

-- Cash and card as each till's report says; the other ways to pay once for the day.
create table private.fin_day_payments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  till_id uuid,
  kind text not null check (kind in ('cash', 'card', 'bank', 'voucher', 'guest_account', 'other')),
  reported_pence bigint not null check (reported_pence between -10000000000 and 10000000000),   -- below zero: more given back than taken
  check ((kind in ('cash', 'card')) = (till_id is not null)),
  unique nulls not distinct (location_id, day, till_id, kind),
  foreign key (till_id, location_id) references private.fin_tills (id, location_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_day_payments_location_idx on private.fin_day_payments (location_id, organisation_id);
create index fin_day_payments_org_idx on private.fin_day_payments (organisation_id);
create index fin_day_payments_till_idx on private.fin_day_payments (till_id, location_id);

-- Money that came in and is not a sale. An event payment keeps no amount here: it is read where it was recorded.
create table private.fin_day_other (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  kind text not null check (kind in ('tips', 'vouchers_sold', 'deposits', 'guest_accounts_paid', 'other')),
  what text check (char_length(btrim(what)) between 2 and 120),
  pence bigint check (pence between 1 and 10000000000),
  invoice_payment_id uuid unique references public.ev_invoice_payments (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  check ((pence is null) = (invoice_payment_id is not null)),
  check (invoice_payment_id is null or kind = 'deposits'),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_day_other_day_idx on private.fin_day_other (location_id, organisation_id, day);
create index fin_day_other_org_idx on private.fin_day_other (organisation_id);

-- Why a till differs, or, without a till, why the reports do not add up to the day.
create table private.fin_day_reasons (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  till_id uuid,
  reason text not null check (char_length(btrim(reason)) between 2 and 500),
  unique nulls not distinct (location_id, day, till_id),
  foreign key (till_id, location_id) references private.fin_tills (id, location_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_day_reasons_location_idx on private.fin_day_reasons (location_id, organisation_id);
create index fin_day_reasons_org_idx on private.fin_day_reasons (organisation_id);
create index fin_day_reasons_till_idx on private.fin_day_reasons (till_id, location_id);

create table private.fin_bankings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  banked_on date not null,
  pence bigint not null check (pence between 1 and 10000000000),
  reference text check (char_length(btrim(reference)) between 1 and 80),
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default clock_timestamp(),
  removed_by uuid references public.profiles (id) on delete set null,
  removed_at timestamptz,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_bankings_location_idx on private.fin_bankings (location_id, organisation_id, banked_on);
create index fin_bankings_org_idx on private.fin_bankings (organisation_id);
create index fin_bankings_recorded_by_idx on private.fin_bankings (recorded_by);
create index fin_bankings_removed_by_idx on private.fin_bankings (removed_by);

do $rls$
declare t text;
begin
  foreach t in array array['fin_days', 'fin_day_closes', 'fin_day_sales', 'fin_day_payments', 'fin_day_other', 'fin_day_reasons', 'fin_bankings'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated', t);
  end loop;
end $rls$;

create or replace function private.fin_day_signed(p_location uuid, p_day date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_days d where d.location_id = p_location and d.day = p_day and d.status = 'closed');
$$;

-- A typed sale of a closed day would change what somebody signed. Somebody who switched Finance off types as before; a connected till's sales are never
-- stopped, and neither are the server's own jobs or a property that is being deleted.
create function private.fin_guard_typed_sale()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if (select auth.uid()) is not null then
    for r in select x.organisation_id, x.location_id, x.day from (select old.* where tg_op <> 'INSERT' union all select new.* where tg_op <> 'DELETE') x
             where x.source = 'manual' order by x.location_id, x.day loop
      if not private.fin_closes_days(r.location_id, r.day) and not private.fin_day_signed(r.location_id, r.day) then continue; end if;
      if not private.module_enabled(r.organisation_id, 'finance')
         or not exists (select 1 from public.locations l join public.organisations o on o.id = l.organisation_id where l.id = r.location_id) then continue; end if;
      perform private.fin_lock_day(r.location_id, r.day);
      if private.fin_day_signed(r.location_id, r.day) then
        raise exception 'This day is closed in Finance, so its sales cannot change. Somebody who manages Finance can open the day again.' using errcode = 'P0001';
      end if;
    end loop;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger sales_records_day_closed_new before insert or update on public.sales_records for each row when (new.source = 'manual') execute function private.fin_guard_typed_sale();
create trigger sales_records_day_closed_old before delete on public.sales_records for each row when (old.source = 'manual') execute function private.fin_guard_typed_sale();

-- Each event and each treatment with its own amounts in whole pence, on the calendar day it took place. `settled`: finished, or so long over that the month counts it.
create function private.fin_booked_items(p_org uuid, p_location uuid, p_from date, p_to date, p_owner text)
returns table(day date, net bigint, gross bigint, billed text, done boolean, settled boolean)
language sql stable security definer set search_path = '' as $$
  with t as (
    select p_from::timestamp at time zone 'Europe/London' as t0, (p_to + 1)::timestamp at time zone 'Europe/London' as t1
  )
  -- A final invoice is only what was left to pay, so every invoice of the event is added, less credits.
  -- Paid in full by deposits: no final invoice can be made, and nothing is left to invoice.
  select (e.starts_at at time zone 'Europe/London')::date, round(coalesce(i.net, 0))::bigint, round(coalesce(i.gross, 0))::bigint,
    case when coalesce(i.final, false) or i.gross >= v.value then 'ok' when i.interim then 'estimate' end,
    e.status = 'completed', e.status = 'completed' or e.ends_at < now() - interval '1 day'
  from t cross join public.ev_events e
  left join lateral (
    select sum(case when x.kind = 'credit' then -1 else 1 end * coalesce((x.content -> 'vat' ->> 'net_pence')::numeric, x.total_pence)) as net,
           sum(case when x.kind = 'credit' then -1 else 1 end * x.total_pence) as gross,
           bool_or(x.kind = 'final') as final, bool_or(x.kind = 'interim') as interim
    from public.ev_invoices x where x.event_id = e.id and x.organisation_id = p_org) i on true
  left join lateral (
    -- what the event costs the client: the final invoice being prepared, else the quote
    select nullif(coalesce(
      (select sum((l ->> 'price_pence')::numeric * (l ->> 'quantity')::numeric) from public.ev_invoice_drafts d
       cross join lateral jsonb_array_elements(case when jsonb_typeof(d.content -> 'lines') = 'array' then d.content -> 'lines' else '[]' end) l
       where d.event_id = e.id and d.kind = 'final'),
      (select q.quoted_total_pence from public.ev_event_details q where q.event_id = e.id)), 0) as value) v on true
  where p_owner = 'events' and e.organisation_id = p_org and e.location_id = p_location and e.starts_at >= t.t0 and e.starts_at < t.t1
    and (e.status = 'completed' or (e.status = 'confirmed' and e.ends_at < now()))
  union all
  select (a.starts_at at time zone 'Europe/London')::date, round(coalesce(a.price_pence * 10000.0 / (10000 + a.vat_rate_bp), 0))::bigint, coalesce(a.price_pence, 0)::bigint,
    case when a.price_pence is not null and a.vat_rate_bp is not null then 'ok' end,
    a.status = 'completed', a.status = 'completed' or a.ends_at < now() - interval '1 day'
  from t cross join public.spa_appointments a
  left join public.integration_connections c on c.id = a.connection_id
  where p_owner = 'spa' and a.organisation_id = p_org and a.location_id = p_location and a.starts_at >= t.t0 and a.starts_at < t.t1
    and (a.status = 'completed' or (a.status in ('booked', 'checked_in') and a.ends_at < now()))
    -- a treatment from an outside system counts only while we know that system is a real one
    and (a.source <> 'integration' or c.provider !~ '^mock_');
$$;

-- Sales of each day and type, from whatever counts them in the month. status: ok, estimate, missing (a treatment without a price), choose_source (two systems sent the
-- same sales), monthly (typed once a month, so no day has them), not_connected; empty when nothing was sold or entered. `at_till`: the tills have to explain it.
create function private.fin_sales_of_days(p_org uuid, p_location uuid, p_from date, p_to date)
returns table(day date, stream text, n bigint, owner text, source text, from_system boolean, at_till boolean, net_pence bigint, vat_pence bigint, food_pence bigint, drink_pence bigint, status text)
language sql stable security definer set search_path = '' set jit = off as $$
  with k as materialized (
    select g::date as day, u.k, u.n, case when s.owner = 'typed' and not s.chosen then 'takings' else s.owner end as owner, s.connected, s.chosen,
      case when s.owner in ('takings', 'typed') then exists (select 1 from private.fin_sales h where h.location_id = p_location and h.figure = 'sales_' || u.k and h.month = date_trunc('month', g)::date) end as by_month
    from generate_series(p_from, p_to, interval '1 day') g cross join unnest(array['food_drink', 'rooms', 'spa', 'events', 'other']) with ordinality u(k, n)
    cross join lateral private.fin_source(p_org, p_location, 'sales_' || u.k, g::date) s
    where s.owner <> 'none'
  ), t as materialized (
    select u.k, x.day, sum(x.net_pence)::bigint as net, count(distinct x.source) filter (where x.source <> 'manual' and not x.chosen) as systems,
      bool_or(x.source <> 'manual') as system, min(x.source) as source
    from unnest(array['food_drink', 'rooms', 'spa', 'events', 'other']) u(k)
    cross join lateral private.fin_takings(p_org, p_location, u.k, p_from, p_to, (private.fin_settings_of(p_org)).day_ends_at) x
    group by u.k, x.day
  ), b as materialized (
    select o.k, i.day, sum(i.net)::bigint as net, sum(i.gross)::bigint as gross, bool_or(i.billed is null) as bad, bool_or(i.billed = 'estimate' or not i.done) as guess
    from unnest(array['spa', 'events']) o(k) cross join lateral private.fin_booked_items(p_org, p_location, p_from, p_to, o.k) i
    group by o.k, i.day
  )
  select k.day, k.k, k.n, k.owner, case when k.owner in ('events', 'spa') then k.owner else t.source end, coalesce(k.owner = 'takings' and t.system, false),
    k.owner <> 'events' and v.status is distinct from 'monthly', v.net,
    case when k.owner = 'spa' then v.gross - v.net when k.owner = 'takings' and v.net = 0 then 0 when k.owner = 'takings' then s.vat_pence end,
    s.food_pence, s.drink_pence, v.status
  from k
  left join t on t.k = k.k and t.day = k.day and k.owner = 'takings'
  left join b on b.k = k.owner and b.day = k.day
  left join private.fin_day_sales s on s.location_id = p_location and s.day = k.day and s.stream = k.k and k.owner = 'takings'
  cross join lateral (select
    case when k.owner = 'takings' and t.systems <= 1 then t.net when k.owner in ('events', 'spa') and k.connected and not b.bad then b.net end as net,
    case when k.owner in ('events', 'spa') and k.connected and not b.bad then b.gross end as gross,
    case when k.owner = 'takings' then case when t.systems > 1 then 'choose_source' when t.k is not null then 'ok' when k.by_month then 'monthly' end
         when k.owner = 'typed' then 'monthly'
         when not k.connected then 'not_connected'
         when b.k is null then null when b.bad then 'missing' when b.guess then 'estimate' else 'ok' end as status) v;
$$;

-- The sales that are usually made on this day of the week: over the last eight weeks, on at least half of those days since the first sale. With no such day yet, any sale
-- in those weeks. Somebody types £0 when there were none.
create function private.fin_day_needs(p_org uuid, p_location uuid, p_day date)
returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(u.k), '{}') from unnest(array['food_drink', 'rooms', 'spa', 'events', 'other']) u(k)
  cross join lateral private.fin_source(p_org, p_location, 'sales_' || u.k, p_day) s
  cross join lateral (select array_agg(distinct x.day) as days, min(x.day) as first_day
                      from private.fin_takings(p_org, p_location, u.k, p_day - 56, p_day - 1, (private.fin_settings_of(p_org)).day_ends_at) x where x.net_pence <> 0) h
  cross join lateral (select count(*) as n, count(*) filter (where p_day - 7 * w = any (h.days)) as sold from generate_series(1, 8) w
                      where p_day - 7 * w >= h.first_day and not exists (select 1 from private.fin_closed_days c where c.location_id = p_location and c.day = p_day - 7 * w)) w
  where (s.owner = 'takings' or (s.owner = 'typed' and not s.chosen)) and case when w.n > 0 then 2 * w.sold >= w.n else s.chosen or h.days is not null end
    and not exists (select 1 from private.fin_closed_days c where c.location_id = p_location and c.day = p_day);
$$;

-- Everything one day shows, and what still stops it from being closed. The closed copy is this answer without its stops.
create function private.fin_day_figures(p_org uuid, p_location uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  v_ends constant time := (private.fin_settings_of(p_org)).day_ends_at;
  v_needs constant text[] := private.fin_day_needs(p_org, p_location, p_day);
  v_reason constant text := (select r.reason from private.fin_day_reasons r where r.location_id = p_location and r.day = p_day and r.till_id is null);
  v_shut constant boolean := exists (select 1 from private.fin_closed_days d where d.location_id = p_location and d.day = p_day);
  v_sales jsonb; v_other jsonb; v_pays jsonb; v_tills jsonb; v_stops jsonb := '[]'; x record;
  v_net bigint; v_vat bigint; v_more bigint; v_due bigint; v_reported bigint; v_differs bigint; v_cash bigint; v_card bigint; v_bank bigint; v_out bigint; v_used integer;
begin
  select coalesce(jsonb_agg(jsonb_build_object('stream', s.stream, 'owner', s.owner, 'source', s.source, 'from_system', s.from_system, 'at_till', s.at_till, 'net_pence', s.net_pence,
           'vat_pence', s.vat_pence, 'food_pence', s.food_pence, 'drink_pence', s.drink_pence, 'status', case when s.status is null and s.stream = any (v_needs) then 'missing' else s.status end) order by s.n), '[]') into v_sales
  from private.fin_sales_of_days(p_org, p_location, p_day, p_day) s
  where s.status is not null or s.owner = 'takings' or s.stream = any (v_needs);
  -- totals: what the tills have to explain, without a type that nobody sold or usually sells
  select case when count(*) = 0 and v_shut then 0 when bool_and(s.e ->> 'net_pence' is not null) then sum((s.e ->> 'net_pence')::bigint) end,
         case when count(*) = 0 and v_shut then 0 when bool_and(s.e ->> 'vat_pence' is not null) then sum((s.e ->> 'vat_pence')::bigint) end into v_net, v_vat
  from jsonb_array_elements(v_sales) s(e) where (s.e ->> 'at_till')::boolean and s.e ->> 'status' is not null and s.e ->> 'status' <> 'not_connected';

  for x in select e.e ->> 'stream' as stream, e.e ->> 'status' as status, e.e ->> 'owner' as owner, (e.e ->> 'net_pence')::bigint as net, (e.e ->> 'vat_pence')::bigint as vat, (e.e ->> 'food_pence')::bigint + (e.e ->> 'drink_pence')::bigint as split
           from jsonb_array_elements(v_sales) with ordinality e(e, n) where (e.e ->> 'at_till')::boolean and e.e ->> 'status' is not null order by e.n loop
    if x.status = 'missing' then v_stops := v_stops || jsonb_build_object('code', case when x.owner = 'spa' then 'spa_price' else 'sale' end, 'stream', x.stream);
    elsif x.status = 'choose_source' then v_stops := v_stops || jsonb_build_object('code', 'choose', 'stream', x.stream);
    elsif x.net is not null and x.vat is null then v_stops := v_stops || jsonb_build_object('code', 'vat', 'stream', x.stream); end if;
    if x.split <> x.net then v_stops := v_stops || jsonb_build_object('code', 'split', 'stream', x.stream); end if;
  end loop;
  if v_net is null and v_stops = '[]' then
    v_stops := v_stops || jsonb_build_object('code', 'no_sales');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'what', coalesce(o.what, i.number), 'payment_id', o.invoice_payment_id, 'undone', p.reversed_at is not null,
           'pence', coalesce(o.pence, case when p.reversed_at is not null then 0 when p.refund then -p.amount_pence else p.amount_pence end))
           order by array_position(array['tips', 'vouchers_sold', 'deposits', 'guest_accounts_paid', 'other'], o.kind), o.created_at, o.id), '[]'),
         coalesce(sum(coalesce(o.pence, case when p.reversed_at is not null then 0 when p.refund then -p.amount_pence else p.amount_pence end)), 0)
    into v_other, v_more
  from private.fin_day_other o left join public.ev_invoice_payments p on p.id = o.invoice_payment_id left join public.ev_invoices i on i.id = p.invoice_id
  where o.location_id = p_location and o.organisation_id = p_org and o.day = p_day;
  if exists (select 1 from jsonb_array_elements(v_other) e where (e ->> 'undone')::boolean) then v_stops := v_stops || jsonb_build_object('code', 'payment_undone'); end if;
  v_due := v_net + v_vat + v_more;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'counted', q.count_id is not null, 'used', q.used, 'version', q.version, 'counted_by', q.counted_by, 'counted_at', q.counted_at,
           'counted_pence', q.counted_pence, 'float_pence', q.float_pence, 'card_pence', q.card_pence, 'paid_out_pence', q.paid_pence, 'paid_out', q.paid,
           'cash_reported', q.cash, 'card_reported', q.card, 'cash_difference', q.cash_diff, 'card_difference', q.card_diff, 'reason', q.reason, 'said', q.said) order by q.created_at, q.id), '[]'), coalesce(sum(q.paid_pence), 0), count(*) filter (where q.used)
    into v_tills, v_out, v_used
  from (select t.id, t.name, t.created_at, n.id as count_id, n.version, n.counted_by, n.counted_at, n.counted_pence, n.float_pence, n.card_pence, coalesce(o.pence, 0) as paid_pence, coalesce(o.list, '[]') as paid, h.cash, h.card,
               n.counted_pence - n.float_pence + coalesce(o.pence, 0) - h.cash as cash_diff, n.card_pence - h.card as card_diff,
               (select r.reason from private.fin_day_reasons r where r.location_id = p_location and r.day = p_day and r.till_id = t.id) as reason, n.reason as said,
               n.id is not null or private.fin_trading_day(t.created_at, v_ends) <= p_day or h.cash is not null or h.card is not null as used
        from private.fin_tills t left join private.fin_counts_of(p_location, p_day, p_day) n on n.till_id = t.id
        left join lateral (select sum(y.pence)::bigint as pence, jsonb_agg(jsonb_build_object('id', y.id, 'what', y.what, 'pence', y.pence) order by y.what, y.id) as list from private.fin_paid_out y where y.count_id = n.id) o on true
        cross join lateral (select max(y.reported_pence) filter (where y.kind = 'cash') as cash, max(y.reported_pence) filter (where y.kind = 'card') as card
                            from private.fin_day_payments y where y.location_id = p_location and y.day = p_day and y.till_id = t.id) h
        where t.location_id = p_location and t.organisation_id = p_org
          and (n.id is not null or h.cash is not null or h.card is not null or t.archived_at is null or private.fin_trading_day(t.archived_at, v_ends) > p_day)) q;
  -- a till that was added after this day is listed, so that it can be counted, but nothing waits for it
  select case when bool_and(e ->> 'cash_difference' is not null) then sum((e ->> 'cash_difference')::bigint) end,
         case when bool_and(e ->> 'card_difference' is not null or (e ->> 'card_pence' is null and e ->> 'card_reported' is null)) then coalesce(sum((e ->> 'card_difference')::bigint), 0) end,
         case when bool_and((e ->> 'counted')::boolean) then sum((e ->> 'counted_pence')::bigint - (e ->> 'float_pence')::bigint) end,
         case when bool_and(e ->> 'cash_reported' is not null and (e ->> 'card_reported' is not null or e ->> 'card_pence' is null)) then sum((e ->> 'cash_reported')::bigint + coalesce((e ->> 'card_reported')::bigint, 0)) end
    into v_cash, v_card, v_bank, v_reported from jsonb_array_elements(v_tills) e where (e ->> 'used')::boolean;
  if v_used = 0 then v_stops := v_stops || jsonb_build_object('code', case when v_tills = '[]' then 'no_tills' else 'no_count' end); end if;
  for x in select e.e, e.e ->> 'name' as name from jsonb_array_elements(v_tills) with ordinality e(e, n) where (e.e ->> 'used')::boolean order by e.n loop
    if not (x.e ->> 'counted')::boolean then v_stops := v_stops || jsonb_build_object('code', 'count', 'name', x.name); end if;
    if x.e ->> 'cash_reported' is null then v_stops := v_stops || jsonb_build_object('code', 'cash_report', 'name', x.name); end if;
    if (x.e ->> 'counted')::boolean and (x.e ->> 'card_pence' is null) <> (x.e ->> 'card_reported' is null) then
      v_stops := v_stops || jsonb_build_object('code', case when x.e ->> 'card_pence' is null then 'card_slip' else 'card_report' end, 'name', x.name);
    end if;
    if greatest(abs((x.e ->> 'cash_difference')::bigint), abs((x.e ->> 'card_difference')::bigint)) > c.reason_over_pence and coalesce(x.e ->> 'reason', x.e ->> 'said') is null then
      v_stops := v_stops || jsonb_build_object('code', 'reason', 'name', x.name);
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('kind', k.k, 'pence', p.reported_pence) order by k.n), '[]'), case when bool_and(p.reported_pence is not null) then v_reported + coalesce(sum(p.reported_pence), 0) when count(*) = 0 then v_reported end,
         v_stops || coalesce(jsonb_agg(jsonb_build_object('code', 'pay_type', 'kind', k.k) order by k.n) filter (where p.reported_pence is null), '[]')
    into v_pays, v_reported, v_stops
  from unnest(array['bank', 'voucher', 'guest_account', 'other']) with ordinality k(k, n)
  left join private.fin_day_payments p on p.location_id = p_location and p.day = p_day and p.till_id is null and p.kind = k.k
  where k.k = any (c.pay_types) or p.id is not null;
  v_differs := v_reported - v_due;
  if abs(v_differs) > c.reason_over_pence and v_reason is null then v_stops := v_stops || jsonb_build_object('code', 'report_reason'); end if;

  return jsonb_build_object('shut', v_shut, 'sales', v_sales, 'other', v_other, 'payments', v_pays, 'tills', v_tills, 'reason', v_reason, 'reason_over_pence', c.reason_over_pence, 'stops', v_stops,
    'totals', jsonb_build_object('net', v_net, 'vat', v_vat, 'gross', v_net + v_vat, 'other', v_more, 'to_account_for', v_due, 'reported', v_reported, 'report_difference', v_differs,
      'cash_difference', v_cash, 'card_difference', v_card, 'paid_out', v_out, 'to_bank', v_bank));
end;
$$;

create function private.fin_stop_words(p_stops jsonb)
returns text
language sql immutable set search_path = '' as $$
  select string_agg(case s.e ->> 'code'
    when 'sale' then format('sales of %s are missing', w.k) when 'spa_price' then 'a finished treatment in Spa has no price'
    when 'choose' then format('two systems sent sales of %s, choose one in Finance set-up', w.k) when 'vat' then format('the VAT on %s is missing', w.k)
    when 'split' then 'food and drink do not add up to their sales' when 'no_sales' then 'no sales are entered' when 'payment_undone' then 'an event payment was undone in Events, take it out of the day'
    when 'no_tills' then 'there is no till to count, add one in Finance set-up' when 'no_count' then 'no till is counted' when 'count' then format('%s is not counted', w.k)
    when 'cash_report' then format('the cash on the till report of %s is missing', w.k) when 'card_report' then format('the card total on the till report of %s is missing', w.k)
    when 'card_slip' then format('the card machine total of %s is missing', w.k) when 'reason' then format('the difference at %s has no reason', w.k)
    when 'pay_type' then format('the amount for %s is missing', w.k) else 'the till reports do not add up to the day, and nobody said why' end, '; ' order by s.n)
  from jsonb_array_elements(p_stops) with ordinality s(e, n)
  cross join lateral (select coalesce(s.e ->> 'name', case coalesce(s.e ->> 'stream', s.e ->> 'kind') when 'food_drink' then 'food and drink' when 'rooms' then 'rooms' when 'spa' then 'the spa' when 'events' then 'events'
    when 'bank' then 'bank transfers' when 'voucher' then 'vouchers' when 'guest_account' then 'guest accounts' when 'other' then case when s.e ? 'kind' then 'other ways to pay' else 'other things' end end) as k) w;
$$;

create function private.fin_day_seen(p_figures jsonb)
returns text
language sql immutable set search_path = '' as $$ select md5(p_figures::text) $$;

-- Closed days that no longer say what was signed: a connected till, Spa or a change of source moved a sale, or Events undid a payment.
create function private.fin_days_changed(p_org uuid, p_location uuid, p_from date, p_to date)
returns table(day date, stream text, was_pence bigint, now_pence bigint)
language sql stable security definer set search_path = '' as $$
  with d as materialized (
    select x.day, (select z.figures from private.fin_day_closes z where z.location_id = x.location_id and z.day = x.day order by z.version desc limit 1) as figures
    from private.fin_days x where x.location_id = p_location and x.organisation_id = p_org and x.status = 'closed' and x.day between p_from and p_to
  ), was as (
    select d.day, e ->> 'stream' as stream, (e ->> 'net_pence')::bigint as net from d cross join lateral jsonb_array_elements(d.figures -> 'sales') e where e ->> 'owner' <> 'events'
  ), nu as (
    select s.day, s.stream, s.net_pence as net from (select min(d.day) as a, max(d.day) as b from d) r cross join lateral private.fin_sales_of_days(p_org, p_location, r.a, r.b) s
    where r.a is not null and s.owner <> 'events' and s.day in (select d.day from d)
  )
  select coalesce(was.day, nu.day), coalesce(was.stream, nu.stream), was.net, nu.net from was full join nu on nu.day = was.day and nu.stream = was.stream
  where was.net is distinct from nu.net
  union all
  select o.day, 'payment', case when p.refund then -p.amount_pence else p.amount_pence end, 0
  from d join private.fin_day_other o on o.location_id = p_location and o.day = d.day join public.ev_invoice_payments p on p.id = o.invoice_payment_id where p.reversed_at is not null;
$$;

-- Why this person cannot sign that day, as far as counting and handing in go. Empty: they can.
create function private.fin_day_part(p_location uuid, p_day date, p_user uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from private.fin_till_counts c where c.location_id = p_location and c.day = p_day and c.counted_by = p_user) then 'counted'
              when exists (select 1 from private.fin_days d where d.location_id = p_location and d.day = p_day and d.submitted_by = p_user) then 'handed_in' end;
$$;

create function private.fin_day_audit(p_day private.fin_days, p_action text, p_fields text[])
returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_day.organisation_id, (select auth.uid()), p_action, 'fin_days', p_day.id, jsonb_build_object('day', p_day.day, 'status', p_day.status, 'fields', to_jsonb(coalesce(p_fields, '{}'))));
$$;

-- What every change of a day begins with: who, the locks, and the day as it stands (without an id when nobody has started it).
create function private.fin_day_for(p_org uuid, p_location uuid, p_day date, p_perm text, p_version integer)
returns private.fin_days
language plpgsql security definer set search_path = '' as $$
declare d private.fin_days;
begin
  if p_location is null or p_day is null then raise exception 'Choose a property and a day.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, p_perm, p_location);
  perform private.fin_check_day(p_day);
  perform private.fin_lock_day(p_location, p_day);
  perform private.fin_lock(p_org);
  if private.fin_month_locked(p_org, p_location, p_day, p_day) then
    raise exception 'That month is closed. Reopen the month first.' using errcode = '22023';
  end if;
  select * into d from private.fin_days x where x.location_id = p_location and x.day = p_day for update;
  if d.status is distinct from 'closed' then
    if p_day > private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at) then raise exception 'That day has not started yet.' using errcode = '22023'; end if;
    if not private.fin_closes_days(p_location, p_day) then raise exception 'This property does not close that day.' using errcode = '22023'; end if;
  end if;
  if p_version is not null and p_version <> coalesce(d.revision, 0) then
    raise exception 'Someone changed this day after you opened it. Nothing was saved. Look at the day as it is now, then try again.' using errcode = '22023';
  end if;
  return d;
end;
$$;

create function public.fin_save_day(p_org uuid, p_location uuid, p_day date, p_payload jsonb, p_version integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.bills', coalesce(p_version, -1));
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  x record; s record; v_net bigint; v_count integer; v_sales boolean := false;
begin
  if d.status = 'closed' then raise exception 'That day is closed. Somebody who manages Finance can open it again.' using errcode = '22023'; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or p_payload = '{}' or exists (select 1 from jsonb_each(p_payload) e where e.key not in ('sales', 'payments', 'other', 'events', 'reasons')
       or jsonb_typeof(e.value) <> case when e.key = 'sales' then 'object' else 'array' end) then
    raise exception 'Those amounts are not valid.' using errcode = '22023';
  end if;
  begin
    for x in select e.key as stream, e.value as v from jsonb_each(coalesce(p_payload -> 'sales', '{}')) e order by e.key loop
      if jsonb_typeof(x.v) <> 'object' or exists (select 1 from jsonb_each(x.v) e where e.key not in ('net_pence', 'vat_pence', 'food_pence', 'drink_pence') or jsonb_typeof(e.value) not in ('number', 'null')) then raise exception using errcode = '22P02'; end if;
      select * into s from private.fin_sales_of_days(p_org, p_location, p_day, p_day) y where y.stream = x.stream;
      if not found then raise exception 'These sales are set as not used. Change this in Finance set-up.' using errcode = '22023'; end if;
      if s.owner in ('events', 'spa') then raise exception 'These sales come from %, so they cannot be typed here.', initcap(s.owner) using errcode = '22023'; end if;
      v_net := s.net_pence;
      if x.v ? 'net_pence' and (x.v ->> 'net_pence')::bigint is distinct from s.net_pence then
        v_net := (x.v ->> 'net_pence')::bigint; v_sales := true;
        if s.status = 'monthly' then raise exception 'These sales are typed once a month. To type them by day, take the amount of the month away, or change this in Finance set-up.' using errcode = '22023'; end if;
        if s.from_system or s.status = 'choose_source' or exists (select 1 from public.sales_records r where r.location_id = p_location and r.day = p_day and r.stream = x.stream and r.source not in ('manual') and r.source !~ '^mock_') then
          raise exception 'A connected till sent these sales, so they cannot be typed over.' using errcode = '22023';
        end if;
        if v_net is null then
          delete from public.sales_records r where r.location_id = p_location and r.day = p_day and r.stream = x.stream and r.source = 'manual' and r.covers is null;
          update public.sales_records r set net_pence = null, entered_by = (select auth.uid()), updated_at = now() where r.location_id = p_location and r.day = p_day and r.stream = x.stream and r.source = 'manual';
        else
          insert into public.sales_records as r (organisation_id, location_id, day, stream, source, net_pence, entered_by) values (p_org, p_location, p_day, x.stream, 'manual', v_net, (select auth.uid()))
          on conflict (location_id, day, stream, source, (coalesce(starts_at, '-infinity'::timestamptz))) do update set net_pence = excluded.net_pence, entered_by = excluded.entered_by, updated_at = now();
        end if;
      end if;
      insert into private.fin_day_sales as f (organisation_id, location_id, day, stream, vat_pence, food_pence, drink_pence)
      values (p_org, p_location, p_day, x.stream, (x.v ->> 'vat_pence')::bigint, (x.v ->> 'food_pence')::bigint, (x.v ->> 'drink_pence')::bigint)
      on conflict (location_id, day, stream) do update set vat_pence = case when x.v ? 'vat_pence' then excluded.vat_pence else f.vat_pence end,
        food_pence = case when x.v ? 'food_pence' then excluded.food_pence else f.food_pence end, drink_pence = case when x.v ? 'drink_pence' then excluded.drink_pence else f.drink_pence end;
      if exists (select 1 from private.fin_day_sales f where f.location_id = p_location and f.day = p_day and f.stream = x.stream and f.food_pence + f.drink_pence <> v_net) then
        raise exception 'Food and drink together must be %, the sales without VAT.', private.fin_pounds(v_net) using errcode = '22023';
      end if;
    end loop;

    if p_payload ? 'payments' then
      delete from private.fin_day_payments y where y.location_id = p_location and y.day = p_day;
      for x in select e ->> 'kind' as kind, (e ->> 'till_id')::uuid as till, (e ->> 'pence')::bigint as pence from jsonb_array_elements(p_payload -> 'payments') e where e ->> 'pence' is not null loop
        if x.kind is null or not (x.kind in ('cash', 'card') or x.kind = any (c.pay_types)) or (x.till is not null and not exists (select 1 from private.fin_tills t where t.id = x.till and t.location_id = p_location)) then raise exception using errcode = '22P02'; end if;
        insert into private.fin_day_payments (organisation_id, location_id, day, till_id, kind, reported_pence) values (p_org, p_location, p_day, x.till, x.kind, x.pence);
      end loop;
    end if;
    if p_payload ? 'other' then
      if jsonb_array_length(p_payload -> 'other') > 50 then raise exception 'A day can list up to 50 of these.' using errcode = '22023'; end if;
      delete from private.fin_day_other y where y.location_id = p_location and y.day = p_day and y.invoice_payment_id is null;
      insert into private.fin_day_other (organisation_id, location_id, day, kind, what, pence)
      select p_org, p_location, p_day, e.e ->> 'kind', nullif(btrim(e.e ->> 'what'), ''), (e.e ->> 'pence')::bigint from jsonb_array_elements(p_payload -> 'other') with ordinality e(e, n) order by e.n;
      if exists (select 1 from private.fin_day_other y where y.location_id = p_location and y.day = p_day and y.pence is null and y.invoice_payment_id is null) then raise exception using errcode = '22P02'; end if;
    end if;
    if p_payload ? 'events' then
      delete from private.fin_day_other y where y.location_id = p_location and y.day = p_day and y.invoice_payment_id is not null;
      insert into private.fin_day_other (organisation_id, location_id, day, kind, invoice_payment_id)
      select p_org, p_location, p_day, 'deposits', p.id from jsonb_array_elements_text(p_payload -> 'events') e join public.ev_invoice_payments p on p.id = e::uuid join public.ev_invoices i on i.id = p.invoice_id
      where p.organisation_id = p_org and i.location_id = p_location and p.paid_on = p_day and p.reversed_at is null and p.method <> 'moved' and private.module_enabled(p_org, 'events');
      get diagnostics v_count = row_count;
      if v_count <> jsonb_array_length(p_payload -> 'events') then raise exception 'That event payment is not of this property and day, or was undone in Events.' using errcode = '22023'; end if;
    end if;
    if p_payload ? 'reasons' then
      delete from private.fin_day_reasons y where y.location_id = p_location and y.day = p_day;
      insert into private.fin_day_reasons (organisation_id, location_id, day, till_id, reason)
      select p_org, p_location, p_day, (e ->> 'till_id')::uuid, btrim(e ->> 'reason') from jsonb_array_elements(p_payload -> 'reasons') e where nullif(btrim(e ->> 'reason'), '') is not null;
    end if;
  exception
    when unique_violation then raise exception 'The same thing is there twice. Nothing was saved.' using errcode = '22023';
    when check_violation or not_null_violation or foreign_key_violation or data_exception then
      if sqlstate = '22023' then raise; end if;
      raise exception 'Those amounts are not valid. Check each box.' using errcode = '22023';
  end;

  -- changed after it was handed in: somebody hands it in again, so that a second person sees the change
  insert into private.fin_days as y (organisation_id, location_id, day) values (p_org, p_location, p_day)
  on conflict (location_id, day) do update set revision = y.revision + 1, status = case when y.reopened_at is null then 'draft' else 'reopened' end, submitted_by = null, submitted_at = null, updated_at = clock_timestamp()
  returning * into d;
  if v_sales then perform private.fin_mark_stale(p_org, false, p_location, p_day, p_day); end if;
  perform private.fin_day_audit(d, case when d.revision = 1 then 'insert' else 'update' end, array(select k from jsonb_object_keys(p_payload) k order by k));
  return d.revision;
end;
$$;

create function public.fin_hand_in_day(p_org uuid, p_location uuid, p_day date, p_version integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.bills', coalesce(p_version, -1));
  v_stops jsonb;
begin
  if d.status = 'closed' then raise exception 'That day is closed already.' using errcode = '22023'; end if;
  if d.status = 'handed_in' then raise exception 'That day is handed in already.' using errcode = '22023'; end if;
  v_stops := private.fin_day_figures(p_org, p_location, p_day) -> 'stops';
  if v_stops <> '[]' then raise exception 'This day is not ready yet: %.', private.fin_stop_words(v_stops) using errcode = '22023'; end if;
  insert into private.fin_days as y (organisation_id, location_id, day, status, submitted_by, submitted_at) values (p_org, p_location, p_day, 'handed_in', (select auth.uid()), clock_timestamp())
  on conflict (location_id, day) do update set revision = y.revision + 1, status = 'handed_in', submitted_by = excluded.submitted_by, submitted_at = excluded.submitted_at,
    sent_back_by = null, sent_back_at = null, sent_back_reason = null, updated_at = clock_timestamp()
  returning * into d;
  perform private.fin_day_audit(d, 'update', array['status']);
  return d.revision;
end;
$$;

create function public.fin_send_back_day(p_org uuid, p_location uuid, p_day date, p_reason text, p_version integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.close_day', coalesce(p_version, -1));
begin
  if d.status is distinct from 'handed_in' then raise exception 'Only a day that was handed in can be sent back.' using errcode = '22023'; end if;
  if coalesce(char_length(btrim(p_reason)), 0) not between 2 and 300 then raise exception 'Say what to look at, in up to 300 letters.' using errcode = '22023'; end if;
  update private.fin_days y set revision = y.revision + 1, status = case when y.reopened_at is null then 'draft' else 'reopened' end, submitted_by = null, submitted_at = null,
    sent_back_by = (select auth.uid()), sent_back_at = clock_timestamp(), sent_back_reason = btrim(p_reason), updated_at = clock_timestamp() where y.id = d.id returning * into d;
  perform private.fin_day_audit(d, 'update', array['status', 'reason']);
  return d.revision;
end;
$$;

-- p_seen: the figures that were on the screen. A sale or a count that came in since is never signed unseen.
create function public.fin_close_day(p_org uuid, p_location uuid, p_day date, p_version integer, p_seen text)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.close_day', null);
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  v_me constant uuid := (select auth.uid());
  v_part text; f jsonb; v_version integer;
begin
  if d.status = 'closed' then
    raise exception 'This day is closed already, by % at %.', coalesce((select p.full_name from public.profiles p where p.id = d.signed_by), 'somebody else'), to_char(d.signed_at at time zone 'Europe/London', 'HH24:MI') using errcode = '22023';
  end if;
  if p_version is distinct from coalesce(d.revision, 0) then
    raise exception 'Someone changed this day after you opened it. Nothing was saved. Look at the day as it is now, then try again.' using errcode = '22023';
  end if;
  v_part := private.fin_day_part(p_location, p_day, v_me);
  if c.second_person and d.status is distinct from 'handed_in' then raise exception 'The day must be handed in before somebody signs it.' using errcode = '22023'; end if;
  if c.second_person and v_part is not null then
    raise exception '%', case v_part when 'counted' then 'You counted a till on this day, so somebody else must sign it.' else 'You handed in this day, so somebody else must sign it.' end using errcode = '22023';
  end if;
  f := private.fin_day_figures(p_org, p_location, p_day);
  if f -> 'stops' <> '[]' then raise exception 'This day cannot be closed yet: %.', private.fin_stop_words(f -> 'stops') using errcode = '22023'; end if;
  if p_seen is distinct from private.fin_day_seen(f) then
    raise exception 'A sale or a count came in after you opened the day. Nothing was saved. Look at the day as it is now, then sign.' using errcode = '22023';
  end if;
  v_version := coalesce((select max(z.version) from private.fin_day_closes z where z.location_id = p_location and z.day = p_day), 0) + 1;
  insert into private.fin_day_closes (organisation_id, location_id, day, version, figures, one_person, submitted_by, submitted_at, signed_by, reopened_by, reopened_at, reopened_reason)
  values (p_org, p_location, p_day, v_version, f - 'stops', v_part is not null or d.submitted_at is null, case when d.submitted_at is null then v_me else d.submitted_by end, coalesce(d.submitted_at, clock_timestamp()), v_me, d.reopened_by, d.reopened_at, d.reopened_reason);
  insert into private.fin_days as y (organisation_id, location_id, day, status, submitted_by, submitted_at, signed_by, signed_at) values (p_org, p_location, p_day, 'closed', v_me, clock_timestamp(), v_me, clock_timestamp())
  on conflict (location_id, day) do update set revision = y.revision + 1, status = 'closed', submitted_by = case when y.submitted_at is null then v_me else y.submitted_by end, submitted_at = coalesce(y.submitted_at, excluded.submitted_at),
    signed_by = v_me, signed_at = excluded.signed_at, sent_back_by = null, sent_back_at = null, sent_back_reason = null, reopened_by = null, reopened_at = null, reopened_reason = null, updated_at = clock_timestamp()
  returning * into d;
  perform private.fin_day_audit(d, 'update', array['status']);
  return v_version;
end;
$$;

create function public.fin_reopen_day(p_org uuid, p_location uuid, p_day date, p_reason text, p_version integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.manage', coalesce(p_version, -1));
begin
  if d.status is distinct from 'closed' then raise exception 'That day is not closed.' using errcode = '22023'; end if;
  if coalesce(char_length(btrim(p_reason)), 0) not between 2 and 300 then raise exception 'Say why the day is opened again, in up to 300 letters.' using errcode = '22023'; end if;
  update private.fin_days y set revision = y.revision + 1, status = 'reopened', submitted_by = null, submitted_at = null, signed_by = null, signed_at = null,
    reopened_by = (select auth.uid()), reopened_at = clock_timestamp(), reopened_reason = btrim(p_reason), updated_at = clock_timestamp() where y.id = d.id returning * into d;
  perform private.fin_day_audit(d, 'update', array['status', 'reason']);
  return d.revision;
end;
$$;

create function private.fin_person(p_user uuid)
returns text
language sql stable security definer set search_path = '' as $$ select p.full_name from public.profiles p where p.id = p_user $$;

create function public.fin_day(p_org uuid, p_location uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d private.fin_days;
  z private.fin_day_closes;
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  v_live jsonb; v_seen text;
begin
  if p_location is null or p_day is null then raise exception 'Choose a property and a day.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_day(p_day);
  select * into d from private.fin_days x where x.location_id = p_location and x.day = p_day and x.organisation_id = p_org;
  if d.status = 'closed' then
    select * into z from private.fin_day_closes x where x.location_id = p_location and x.day = p_day order by x.version desc limit 1;
    v_live := z.figures || '{"stops": []}';
  else
    v_live := private.fin_day_figures(p_org, p_location, p_day); v_seen := private.fin_day_seen(v_live);
  end if;
  -- people by name; the copy itself keeps only who it was
  v_live := jsonb_set(v_live, '{tills}', coalesce((select jsonb_agg((e.e - 'counted_by') || jsonb_build_object('counted_by', private.fin_person((e.e ->> 'counted_by')::uuid),
      'paid_out', (select coalesce(jsonb_agg(o || jsonb_build_object('bill_id', (select b.id from private.fin_paid_out y join private.fin_bills b on b.id = y.bill_id and b.voided_at is null where y.id = (o ->> 'id')::uuid))), '[]') from jsonb_array_elements(e.e -> 'paid_out') o)) order by e.n)
    from jsonb_array_elements(v_live -> 'tills') with ordinality e(e, n)), '[]'));
  return jsonb_build_object(
    'day', p_day, 'today', private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at), 'closes', private.fin_closes_days(p_location, p_day), 'status', coalesce(d.status, 'not_started'), 'revision', coalesce(d.revision, 0), 'seen', v_seen,
    'month_locked', private.fin_month_locked(p_org, p_location, p_day, p_day), 'shut', (select x.reason from private.fin_closed_days x where x.location_id = p_location and x.day = p_day),
    'submitted_by', private.fin_person(d.submitted_by), 'submitted_at', d.submitted_at, 'signed_by', private.fin_person(d.signed_by), 'signed_at', d.signed_at, 'one_person', z.one_person,
    'sent_back', case when d.sent_back_at is not null then jsonb_build_object('by', private.fin_person(d.sent_back_by), 'at', d.sent_back_at, 'reason', d.sent_back_reason) end,
    'reopened', case when d.reopened_at is not null then jsonb_build_object('by', private.fin_person(d.reopened_by), 'at', d.reopened_at, 'reason', d.reopened_reason) end,
    'second_person', c.second_person, 'my_part', private.fin_day_part(p_location, p_day, (select auth.uid())), 'pay_types', to_jsonb(c.pay_types), 'figures', v_live,
    'changed', case when d.status = 'closed' then (select coalesce(jsonb_agg(jsonb_build_object('stream', y.stream, 'was', y.was_pence, 'now', y.now_pence)), '[]') from private.fin_days_changed(p_org, p_location, p_day, p_day) y) else '[]' end,
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('version', y.version, 'signed_by', private.fin_person(y.signed_by), 'signed_at', y.signed_at, 'one_person', y.one_person, 'totals', y.figures -> 'totals',
        'reopened_by', private.fin_person(y.reopened_by), 'reopened_at', y.reopened_at, 'reopened_reason', y.reopened_reason) order by y.version desc), '[]')
      from private.fin_day_closes y where y.location_id = p_location and y.day = p_day),
    -- event payments of that day that no day counts yet: a number and an amount, no names
    'offers', case when d.status is distinct from 'closed' and private.module_enabled(p_org, 'events') then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'invoice', i.number, 'method', p.method, 'pence', case when p.refund then -p.amount_pence else p.amount_pence end) order by p.recorded_at, p.id), '[]')
      from public.ev_invoice_payments p join public.ev_invoices i on i.id = p.invoice_id
      where p.organisation_id = p_org and i.location_id = p_location and p.paid_on = p_day and p.reversed_at is null and p.method <> 'moved' and not exists (select 1 from private.fin_day_other o where o.invoice_payment_id = p.id)) else '[]' end);
end;
$$;

-- The month as a list of days: from the first day of daily close to the one that is running.
create function public.fin_close_month(p_org uuid, p_location uuid, p_month date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  v_today date; v_from date; v_to date;
begin
  if p_location is null or m0 is null then raise exception 'Choose a property and a month.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_day(p_month);
  v_today := private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at);
  v_from := greatest(m0, least((private.fin_close_settings_of(p_org, p_location)).from_day, (select min(d.day) from private.fin_days d where d.location_id = p_location and d.status = 'closed')));
  v_to := least((m0 + interval '1 month - 1 day')::date, v_today);
  return jsonb_build_object('month', m0, 'today', v_today, 'from_day', (private.fin_close_settings_of(p_org, p_location)).from_day, 'locked', private.fin_month_locked(p_org, p_location, m0, m0),
    'days', case when v_from is null or v_from > v_to then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'status', case when d.id is null and h.day is not null then 'shut' else coalesce(d.status, case when n.day is not null then 'draft' else 'not_started' end) end,
        'changed', ch.day is not null, 'submitted_by', private.fin_person(d.submitted_by), 'signed_by', private.fin_person(d.signed_by), 'one_person', z.one_person, 'my_part', private.fin_day_part(p_location, g::date, (select auth.uid())),
        'net_pence', case when z.id is not null then (z.figures #>> '{totals,net}')::bigint else s.net end, 'cash_difference', (z.figures #>> '{totals,cash_difference}')::bigint, 'to_bank', (z.figures #>> '{totals,to_bank}')::bigint) order by g), '[]')
      from generate_series(v_from, v_to, interval '1 day') g
      left join private.fin_days d on d.location_id = p_location and d.day = g::date
      left join lateral (select x.* from private.fin_day_closes x where x.location_id = p_location and x.day = g::date and d.status = 'closed' order by x.version desc limit 1) z on true
      left join private.fin_closed_days h on h.location_id = p_location and h.day = g::date
      left join (select distinct c.day from private.fin_till_counts c where c.location_id = p_location and c.day between v_from and v_to) n on n.day = g::date
      left join (select distinct c.day from private.fin_days_changed(p_org, p_location, v_from, v_to) c) ch on ch.day = g::date
      left join (select x.day, sum(x.net_pence)::bigint as net from private.fin_sales_of_days(p_org, p_location, v_from, v_to) x where x.at_till group by x.day) s on s.day = g::date) end,
    'not_banked_pence', private.fin_not_banked(p_org, p_location),
    'bankings', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'banked_on', b.banked_on, 'pence', b.pence, 'reference', b.reference, 'recorded_by', private.fin_person(b.recorded_by)) order by b.banked_on desc, b.recorded_at desc), '[]')
                 from private.fin_bankings b where b.location_id = p_location and b.removed_at is null and b.banked_on between m0 and (m0 + interval '1 month - 1 day')::date));
end;
$$;

-- What closed days say must go to the bank, less what went. Below zero: more was banked than was counted.
create function private.fin_not_banked(p_org uuid, p_location uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum((z.figures #>> '{totals,to_bank}')::bigint) from private.fin_days d
                   cross join lateral (select x.figures from private.fin_day_closes x where x.location_id = d.location_id and x.day = d.day order by x.version desc limit 1) z
                   where d.location_id = p_location and d.organisation_id = p_org and d.status = 'closed'), 0)::bigint
       - coalesce((select sum(b.pence) from private.fin_bankings b where b.location_id = p_location and b.organisation_id = p_org and b.removed_at is null), 0)::bigint;
$$;

create function public.fin_save_banking(p_org uuid, p_location uuid, p_id uuid, p_banked_on date, p_pence bigint, p_reference text)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare v_id uuid;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_lock(p_org);
  if p_id is not null and p_pence is null then
    update private.fin_bankings b set removed_at = clock_timestamp(), removed_by = (select auth.uid()) where b.id = p_id and b.location_id = p_location and b.organisation_id = p_org and b.removed_at is null returning b.id into v_id;
    if v_id is null then raise exception 'That was not found. Somebody may have taken it away.' using errcode = '22023'; end if;
    perform private.fin_audit(p_org, 'delete', 'fin_bankings', v_id, array['removed_at']);
    return v_id;
  end if;
  perform private.fin_check_day(p_banked_on);
  if p_banked_on is null or p_banked_on > private.org_today(p_org) then raise exception 'Choose the day it went to the bank, not later than today.' using errcode = '22023'; end if;
  begin
    if p_id is null then
      insert into private.fin_bankings (organisation_id, location_id, banked_on, pence, reference, recorded_by) values (p_org, p_location, p_banked_on, p_pence, nullif(btrim(p_reference), ''), (select auth.uid())) returning id into v_id;
    else
      update private.fin_bankings b set banked_on = p_banked_on, pence = p_pence, reference = nullif(btrim(p_reference), '') where b.id = p_id and b.location_id = p_location and b.organisation_id = p_org and b.removed_at is null returning b.id into v_id;
      if v_id is null then raise exception 'That was not found. Somebody may have taken it away.' using errcode = '22023'; end if;
    end if;
  exception when check_violation or not_null_violation then
    raise exception 'Enter the amount that was banked, more than £0, and a reference of up to 80 letters.' using errcode = '22023';
  end;
  perform private.fin_audit(p_org, case when p_id is null then 'insert' else 'update' end, 'fin_bankings', v_id, array['banked_on', 'pence', 'reference']);
  return v_id;
end;
$$;

-- What was bought with cash from a till becomes one bill, already paid in cash, through the same functions as any other bill.
create function public.fin_bill_paid_out(p_org uuid, p_paid_out uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  o record;
  v_bill uuid;
begin
  select x.id, x.pence, x.bill_id, c.location_id, c.day, c.till_id, c.version into o from private.fin_paid_out x join private.fin_till_counts c on c.id = x.count_id where x.id = p_paid_out and x.organisation_id = p_org;
  -- somebody else's gets the same answer as one that does not exist
  if o.id is null then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.require_finance(p_org, 'finance.bills', o.location_id);
  perform private.fin_lock_day(o.location_id, o.day);
  perform private.fin_lock(p_org);
  select x.bill_id into o.bill_id from private.fin_paid_out x where x.id = o.id for update;
  if exists (select 1 from private.fin_bills b where b.id = o.bill_id and b.voided_at is null) then raise exception 'This is a bill already.' using errcode = '22023'; end if;
  if exists (select 1 from private.fin_till_counts c where c.till_id = o.till_id and c.day = o.day and c.version > o.version) then
    raise exception 'This till was counted again. Open the day to see what was paid out now.' using errcode = '22023';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or p ?| array['id', 'seen', 'bill_date', 'location_id', 'is_credit', 'is_capital'] then raise exception 'This bill is not valid.' using errcode = '22023'; end if;
  if (p ->> 'net_pence')::numeric + coalesce((p ->> 'vat_pence')::numeric, 0) is distinct from o.pence::numeric then
    raise exception 'The bill must be %, what was paid out of the till.', private.fin_pounds(o.pence) using errcode = '22023';
  end if;
  v_bill := public.fin_save_bill(p_org, p || jsonb_build_object('location_id', o.location_id, 'bill_date', o.day));
  if (private.fin_settings_of(p_org)).payments_from is not null then
    perform public.fin_pay_bills(p_org, o.day, 'cash', null, jsonb_build_array(jsonb_build_object('bill_id', v_bill, 'amount_pence', o.pence, 'seen', (select b.updated_at::text from private.fin_bills b where b.id = v_bill))));
  end if;
  update private.fin_paid_out x set bill_id = v_bill where x.id = o.id;
  return v_bill;
exception
  when data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'This bill is not valid.' using errcode = '22023';
end;
$$;

revoke all on function private.fin_guard_typed_sale(), private.fin_booked_items(uuid, uuid, date, date, text), private.fin_sales_of_days(uuid, uuid, date, date), private.fin_day_needs(uuid, uuid, date), private.fin_day_figures(uuid, uuid, date),
  private.fin_stop_words(jsonb), private.fin_day_seen(jsonb), private.fin_days_changed(uuid, uuid, date, date), private.fin_day_part(uuid, date, uuid), private.fin_day_audit(private.fin_days, text, text[]),
  private.fin_day_for(uuid, uuid, date, text, integer), private.fin_person(uuid), private.fin_not_banked(uuid, uuid), private.fin_day_signed(uuid, date) from public, anon, authenticated;
revoke all on function public.fin_day(uuid, uuid, date), public.fin_close_month(uuid, uuid, date), public.fin_save_day(uuid, uuid, date, jsonb, integer), public.fin_hand_in_day(uuid, uuid, date, integer), public.fin_send_back_day(uuid, uuid, date, text, integer),
  public.fin_close_day(uuid, uuid, date, integer, text), public.fin_reopen_day(uuid, uuid, date, text, integer), public.fin_save_banking(uuid, uuid, uuid, date, bigint, text), public.fin_bill_paid_out(uuid, uuid, jsonb) from public, anon;
grant execute on function public.fin_day(uuid, uuid, date), public.fin_close_month(uuid, uuid, date), public.fin_save_day(uuid, uuid, date, jsonb, integer), public.fin_hand_in_day(uuid, uuid, date, integer), public.fin_send_back_day(uuid, uuid, date, text, integer),
  public.fin_close_day(uuid, uuid, date, integer, text), public.fin_reopen_day(uuid, uuid, date, text, integer), public.fin_save_banking(uuid, uuid, uuid, date, bigint, text), public.fin_bill_paid_out(uuid, uuid, jsonb) to authenticated;
