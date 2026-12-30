-- Taventra Hub · Finance Part 4 (4/8): a bill beside its deliveries, line by line.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 4.
--
--  * fin_bill_links: the deliveries (batches of st_movements) or the repair that a bill is for. One bill can be for several
--    deliveries; a delivery can be on several bills, never one line of it twice (a unique index, so two bills at once can't either).
--  * fin_bill_lines: what the bill asks for each delivered line. missing_pence is the part that never came at all.
--  * fin_credits_asked: a reminder, and nothing more until the credit note is entered and joined.
--  * Difference = billed - (arrived x the price it was ordered at, or the usual price without an order). What is short and what is dearer
--    are two amounts. Arrived is the delivery less what went back to the supplier before the next delivery of that item.
--  * What this does to profit and cash is the next migration.
-- Tests: supabase/tests/fin_bill_check_test.sql, src/modules/finance/bill-check.test.ts

create table private.fin_bill_links (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  bill_id uuid not null references private.fin_bills (id) on delete cascade,
  kind text not null check (kind in ('delivery', 'repair')),
  batch_id uuid,
  job_id uuid references public.mt_jobs (id) on delete cascade,
  -- a repair: the month that the bill counts in, and the estimate to take off there because the repair's own month was closed
  counts_in date,
  estimate_pence bigint,
  live boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'delivery') = (batch_id is not null) and (kind = 'repair') = (job_id is not null) and (kind = 'repair') = (counts_in is not null)),
  check (estimate_pence is null or kind = 'repair')
);
create unique index fin_bill_links_batch_once on private.fin_bill_links (bill_id, batch_id) where live and batch_id is not null;
create unique index fin_bill_links_one_repair on private.fin_bill_links (bill_id) where live and job_id is not null;
create index fin_bill_links_bill_idx on private.fin_bill_links (bill_id);
create index fin_bill_links_org_idx on private.fin_bill_links (organisation_id) where live;
create index fin_bill_links_org_all_idx on private.fin_bill_links (organisation_id);
create index fin_bill_links_job_idx on private.fin_bill_links (job_id);
create index fin_bill_links_batch_idx on private.fin_bill_links (batch_id);
create index fin_bill_links_created_by_idx on private.fin_bill_links (created_by);

create table private.fin_bill_lines (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  bill_id uuid not null references private.fin_bills (id) on delete cascade,
  movement_id uuid not null references public.st_movements (id) on delete cascade,
  item_id uuid not null references public.st_items (id) on delete cascade,
  quantity numeric(12,3) not null check (quantity > 0 and quantity <= 1000000),
  unit_cost_exact numeric(14,4) not null check (unit_cost_exact between 0 and 10000000),
  net_pence bigint not null check (net_pence >= 0),
  -- billed, and never delivered at all; what came and went back is not in it, because Stock takes that off itself
  missing_pence bigint not null default 0 check (missing_pence between 0 and net_pence),
  decision text check (decision in ('accept', 'credit')),
  -- the month that the difference with the delivery counts in: the delivery's own, or the first open one after it
  counts_in date not null,
  live boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index fin_bill_lines_billed_once on private.fin_bill_lines (movement_id) where live;
create index fin_bill_lines_movement_idx on private.fin_bill_lines (movement_id);
create index fin_bill_lines_bill_idx on private.fin_bill_lines (bill_id);
create index fin_bill_lines_item_idx on private.fin_bill_lines (item_id);
create index fin_bill_lines_month_idx on private.fin_bill_lines (organisation_id, counts_in) where live;
create index fin_bill_lines_org_idx on private.fin_bill_lines (organisation_id);

create table private.fin_credits_asked (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  bill_id uuid not null references private.fin_bills (id) on delete cascade,
  line_id uuid not null references private.fin_bill_lines (id) on delete cascade,
  part text not null check (part in ('short', 'price')),
  pence bigint not null check (pence > 0),
  asked_on date not null,
  asked_by uuid references public.profiles (id) on delete set null,
  credit_bill_id uuid references private.fin_bills (id) on delete set null,
  dropped_reason text check (char_length(dropped_reason) between 2 and 300),
  dropped_in date,
  dropped_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((dropped_reason is null) = (dropped_in is null)),
  check (dropped_reason is null or credit_bill_id is null),
  unique (line_id, part)
);
create index fin_credits_asked_bill_idx on private.fin_credits_asked (bill_id);
create index fin_credits_asked_credit_idx on private.fin_credits_asked (credit_bill_id);
create index fin_credits_asked_org_idx on private.fin_credits_asked (organisation_id, dropped_in);
create index fin_credits_asked_asked_by_idx on private.fin_credits_asked (asked_by);
create index fin_credits_asked_dropped_by_idx on private.fin_credits_asked (dropped_by);

alter table private.fin_bill_links enable row level security;
alter table private.fin_bill_lines enable row level security;
alter table private.fin_credits_asked enable row level security;
revoke all on private.fin_bill_links, private.fin_bill_lines, private.fin_credits_asked from public, anon, authenticated;

create function private.fin_open_month(p_org uuid, p_location uuid, p_month date)
returns date
language sql stable security definer set search_path = '' as $$
  select g::date from generate_series(date_trunc('month', p_month), date_trunc('month', p_month) + interval '10 years', interval '1 month') g
  where not private.fin_month_locked(p_org, p_location, g::date, g::date) order by g limit 1;
$$;

-- What is left of each delivered line after what went back: a return belongs to the last delivery of the item before it.
create function private.fin_arrived(p_movements uuid[])
returns table (movement_id uuid, arrived numeric)
language sql stable security definer set search_path = '' as $$
  select m.id, greatest(m.quantity_change + coalesce((
      select sum(r.quantity_change) from public.st_movements r
      where r.item_id = m.item_id and r.reason = 'supplier_return' and (r.occurred_at, r.recorded_at) >= (m.occurred_at, m.recorded_at)
        and not exists (select 1 from public.st_movements d where d.item_id = m.item_id and d.kind = 'delivery' and d.id <> m.id
                          and (d.occurred_at, d.recorded_at, d.id) > (m.occurred_at, m.recorded_at, m.id) and (d.occurred_at, d.recorded_at) <= (r.occurred_at, r.recorded_at))), 0), 0)
  from public.st_movements m where m.id = any (p_movements);
$$;

-- Each delivered line with what was ordered. An order that came in several deliveries: what the later ones brought is ordered there.
create function private.fin_delivered_lines(p_movements uuid[])
returns table (movement_id uuid, batch_id uuid, item_id uuid, name text, unit text, occurred_at timestamptz, by_order boolean, ordered numeric, price numeric, arrived numeric, delivered numeric)
language sql stable security definer set search_path = '' as $$
  select m.id, m.batch_id, m.item_id, i.name, i.unit, m.occurred_at, l.id is not null,
    case when l.id is null then null
         when z.later then m.quantity_change
         else greatest(l.quantity - z.before, 0) end,
    coalesce(l.unit_cost_exact, m.unit_cost_exact), a.arrived, m.quantity_change
  from public.st_movements m
  join private.fin_arrived(p_movements) a on a.movement_id = m.id
  join public.st_items i on i.id = m.item_id
  left join public.st_order_deliveries o on o.batch_id = m.batch_id and o.organisation_id = m.organisation_id
  left join public.st_order_lines l on l.order_id = o.order_id and l.item_id = m.item_id
  cross join lateral (
    select coalesce(sum(x.quantity_change) filter (where (x.occurred_at, x.recorded_at, x.id) < (m.occurred_at, m.recorded_at, m.id)), 0) as before,
           coalesce(bool_or((x.occurred_at, x.recorded_at, x.id) > (m.occurred_at, m.recorded_at, m.id)), false) as later
    from public.st_order_deliveries y join public.st_movements x on x.batch_id = y.batch_id and x.organisation_id = y.organisation_id and x.kind = 'delivery' and x.item_id = m.item_id
    where l.id is not null and y.order_id = o.order_id) z;
$$;

-- Every line of a bill with its two differences. short_pence below zero: billed for less than arrived.
create function private.fin_bill_checks(p_bill uuid)
returns table (line_id uuid, movement_id uuid, batch_id uuid, item_id uuid, name text, unit text, occurred_at timestamptz, by_order boolean, ordered numeric, ordered_price numeric, arrived numeric, delivered numeric,
               billed numeric, billed_price numeric, net_pence bigint, short_pence bigint, price_pence bigint, decision text, counts_in date)
language sql stable security definer set search_path = '' as $$
  select l.id, l.movement_id, d.batch_id, l.item_id, d.name, d.unit, d.occurred_at, d.by_order, d.ordered, d.price, d.arrived, d.delivered, l.quantity, l.unit_cost_exact, l.net_pence,
         s.short, l.net_pence - round(d.arrived * d.price)::bigint - s.short, l.decision, l.counts_in
  from private.fin_bill_lines l
  join private.fin_delivered_lines(array(select x.movement_id from private.fin_bill_lines x where x.bill_id = p_bill)) d on d.movement_id = l.movement_id
  cross join lateral (select round(l.net_pence * (l.quantity - d.arrived) / l.quantity)::bigint as short) s
  where l.bill_id = p_bill;
$$;

-- What a bill is joined to, for its page.
create function private.fin_bill_checked(b private.fin_bills)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'lines', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('quantities', jsonb_build_array(c.ordered::text, c.arrived::text, c.billed::text), 'prices', jsonb_build_array(c.ordered_price::text, c.billed_price::text),
                'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'part', a.part, 'pence', a.pence, 'asked_on', a.asked_on, 'joined', a.credit_bill_id, 'dropped', a.dropped_reason, 'dropped_in', a.dropped_in)), '[]')
                           from private.fin_credits_asked a where a.line_id = c.line_id)) order by c.occurred_at, c.name, c.line_id), '[]')
              from private.fin_bill_checks(b.id) c),
    'deliveries', (select coalesce(jsonb_agg(jsonb_build_object('batch_id', k.batch_id, 'at', m.at, 'reference', m.reference, 'ordered_on', o.ordered_on) order by m.at, k.batch_id), '[]')
                   from private.fin_bill_links k
                   cross join lateral (select min(x.occurred_at) as at, min(x.reference) as reference from public.st_movements x where x.batch_id = k.batch_id and x.organisation_id = b.organisation_id) m
                   left join public.st_order_deliveries y on y.batch_id = k.batch_id and y.organisation_id = b.organisation_id left join public.st_orders o on o.id = y.order_id
                   where k.bill_id = b.id and k.kind = 'delivery'),
    'repair', (select jsonb_build_object('job_id', j.id, 'title', j.title, 'estimate_pence', (select sum(c.cost_pence) from public.mt_job_costs c where c.job_id = j.id and c.note_id is null), 'counts_in', k.counts_in, 'fixed_at', j.fixed_at)
               from private.fin_bill_links k join public.mt_jobs j on j.id = k.job_id where k.bill_id = b.id and k.kind = 'repair' limit 1),
    -- a credit note: the credits that it closes
    'closes', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'pence', a.pence, 'bill_id', a.bill_id, 'item', i.name) order by a.asked_on, a.id), '[]')
               from private.fin_credits_asked a join private.fin_bill_lines l on l.id = a.line_id join public.st_items i on i.id = l.item_id where a.credit_bill_id = b.id));
$$;

-- Puts a bill beside its deliveries or its repair. For fin_save_bill() and fin_check_bill(), which hold the lock and have checked the person.
create function private.fin_put_check(b private.fin_bills, p jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_figure constant text := private.fin_line_figure(b.line);
  v_lines jsonb := p -> 'lines'; v_job uuid; j record; x record; o private.fin_bill_lines; v_supplier uuid; v_ids uuid[]; v_sum numeric; v_month date; v_months date[] := '{}'; v_net bigint; v_missing bigint; v_locked date; v_estimate bigint;
begin
  if b.voided_at is not null then raise exception 'This bill was voided.' using errcode = '22023'; end if;
  if b.is_credit or b.is_capital or b.location_id is null then
    raise exception 'Only an ordinary bill of one property can be joined to a delivery or a repair.' using errcode = '22023';
  end if;
  if v_figure in ('wages', 'agency') or exists (select 1 from private.fin_lines l where l.key = b.line and l.section = 'below') then
    raise exception 'This kind of cost has no delivery.' using errcode = '22023';
  end if;
  perform private.fin_check_open(b.organisation_id, b.location_id, b.from_month, b.to_month);
  for x in select distinct l.counts_in from private.fin_bill_lines l where l.bill_id = b.id and l.live union select k.counts_in from private.fin_bill_links k where k.bill_id = b.id and k.live and k.counts_in is not null loop
    perform private.fin_check_open(b.organisation_id, b.location_id, x.counts_in, x.counts_in);
    v_months := v_months || x.counts_in;
  end loop;
  if exists (select 1 from private.fin_bill_lines l join private.fin_credits_asked a on a.line_id = l.id where l.bill_id = b.id and a.credit_bill_id is not null) then
    raise exception 'A credit note is joined to this bill. Take the credit note off first.' using errcode = '22023';
  end if;

  if p ? 'repair' then
    if exists (select 1 from private.fin_bill_lines l where l.bill_id = b.id) then raise exception 'This bill is joined to a delivery. Take the delivery off first.' using errcode = '22023'; end if;
    v_months := v_months || private.fin_drop_repair(b);
    v_job := private.try_uuid(p ->> 'repair');
    if p ->> 'repair' is not null then
      if v_figure is distinct from 'repairs' then raise exception 'Only a bill for repairs can be joined to a repair.' using errcode = '22023'; end if;
      select q.id, q.status, q.fixed_at, (select sum(c.cost_pence) from public.mt_job_costs c where c.job_id = q.id and c.note_id is null) as pence into j
      from public.mt_jobs q where q.id = v_job and q.organisation_id = b.organisation_id and q.location_id = b.location_id and q.status <> 'cancelled' and coalesce(private.module_enabled(b.organisation_id, 'maintenance'), false) for update;
      if j.id is null then raise exception 'That repair was not found at this property.' using errcode = '22023'; end if;
      v_month := case when j.status = 'fixed' then date_trunc('month', j.fixed_at at time zone 'Europe/London')::date end;
      -- the estimate is in a month that is closed: it comes off where the bill counts, once for all bills of this repair
      if v_month is not null and private.fin_month_locked(b.organisation_id, b.location_id, v_month, v_month)
         and not exists (select 1 from private.fin_bill_links k where k.job_id = j.id and k.live) then v_estimate := j.pence; end if;
      insert into private.fin_bill_links (organisation_id, bill_id, kind, job_id, counts_in, estimate_pence, created_by)
      values (b.organisation_id, b.id, 'repair', j.id, private.fin_open_month(b.organisation_id, b.location_id, coalesce(v_month, b.from_month)), v_estimate, (select auth.uid()))
      returning counts_in into v_locked;
      v_months := v_months || v_locked || v_month;
    end if;
  else
    if exists (select 1 from private.fin_bill_links k where k.bill_id = b.id and k.live and k.kind = 'repair') then raise exception 'This bill is joined to a repair. Take the repair off first.' using errcode = '22023'; end if;
    if p ? 'deliveries' then
      -- every line of these deliveries that no other bill has, as it was ordered: the office changes what differs
      if jsonb_typeof(p -> 'deliveries') is distinct from 'array' or jsonb_array_length(p -> 'deliveries') > 50 then raise exception 'Choose up to 50 deliveries.' using errcode = '22023'; end if;
      select coalesce(jsonb_agg(jsonb_build_object('movement_id', d.movement_id, 'quantity', coalesce(l.quantity, d.arrived), 'unit_cost_exact', coalesce(l.unit_cost_exact, d.price))), '[]') into v_lines
      from private.fin_delivered_lines(array(select m.id from public.st_movements m where m.organisation_id = b.organisation_id and m.kind = 'delivery' and m.batch_id in (select private.try_uuid(q) from jsonb_array_elements_text(p -> 'deliveries') q)
             and not exists (select 1 from private.fin_bill_lines n where n.movement_id = m.id and n.live and n.bill_id <> b.id))) d
      left join private.fin_bill_lines l on l.movement_id = d.movement_id and l.bill_id = b.id and l.live
      where d.arrived > 0;
      if jsonb_array_length(p -> 'deliveries') > 0 and v_lines = '[]' then raise exception 'Every line of this delivery is on another bill already.' using errcode = '22023'; end if;
    end if;
    if jsonb_typeof(v_lines) is distinct from 'array' or jsonb_array_length(v_lines) > 500 then raise exception 'These lines are not valid.' using errcode = '22023'; end if;
    v_ids := array(select private.try_uuid(q ->> 'movement_id') from jsonb_array_elements(v_lines) q);
    if cardinality(v_ids) <> (select count(distinct u) from unnest(v_ids) u) then raise exception 'These lines are not valid.' using errcode = '22023'; end if;
    -- one supplier, one property
    if exists (select 1 from unnest(v_ids) u left join public.st_movements m on m.id = u and m.organisation_id = b.organisation_id and m.location_id = b.location_id and m.kind = 'delivery' and m.batch_id is not null where m.id is null)
       or cardinality(v_ids) > 0 and not coalesce(private.module_enabled(b.organisation_id, 'stock'), false) then
      raise exception 'That delivery was not found at this property.' using errcode = '22023';
    end if;
    select case when count(distinct m.supplier_id) = 1 then min(m.supplier_id::text)::uuid end, count(distinct m.supplier_id) as n into x from public.st_movements m where m.id = any (v_ids);
    if x.n > 1 or b.supplier_id is not null and exists (select 1 from public.st_movements m where m.id = any (v_ids) and m.supplier_id <> b.supplier_id) then
      raise exception 'That delivery is from another supplier than this bill.' using errcode = '22023';
    end if;
    if b.supplier_id is null then
      select min(m.supplier_id::text)::uuid into v_supplier from public.st_movements m where m.id = any (v_ids);
      if v_supplier is not null then update private.fin_bills q set supplier_id = v_supplier where q.id = b.id; end if;
    end if;
    -- what is not on this bill any more
    select v_months || array(select distinct z.day from private.fin_bill_lines l join public.st_movements m on m.id = l.movement_id
                             cross join lateral (values (l.counts_in), (date_trunc('month', m.occurred_at at time zone 'Europe/London')::date)) z(day) where l.bill_id = b.id) into v_months;
    delete from private.fin_bill_lines l where l.bill_id = b.id and l.movement_id <> all (v_ids);
    for x in
      select d.*, q ->> 'quantity' as quantity, q ->> 'unit_cost_exact' as cost, date_trunc('month', d.occurred_at at time zone 'Europe/London')::date as month
      from jsonb_array_elements(v_lines) q join private.fin_delivered_lines(v_ids) d on d.movement_id = private.try_uuid(q ->> 'movement_id') order by d.movement_id
    loop
      if x.quantity is null or x.quantity !~ '^\d{1,7}(\.\d{1,3})?$' or x.quantity::numeric not between 0.001 and 1000000 then raise exception 'Type how much of % is on the bill.', x.name using errcode = '22023'; end if;
      if x.cost is null or x.cost !~ '^\d{1,8}(\.\d{1,4})?$' or x.cost::numeric > 10000000 then raise exception 'Type the price of % on the bill.', x.name using errcode = '22023'; end if;
      v_net := round(x.quantity::numeric * x.cost::numeric);
      v_missing := round(v_net * greatest(x.quantity::numeric - x.delivered, 0) / x.quantity::numeric);
      select * into o from private.fin_bill_lines l where l.bill_id = b.id and l.movement_id = x.movement_id;
      if o.id is null then
        begin
          insert into private.fin_bill_lines (organisation_id, bill_id, movement_id, item_id, quantity, unit_cost_exact, net_pence, missing_pence, counts_in)
          values (b.organisation_id, b.id, x.movement_id, x.item_id, x.quantity::numeric, x.cost::numeric, v_net, v_missing, private.fin_open_month(b.organisation_id, b.location_id, x.month)) returning * into o;
        exception when unique_violation then
          raise exception '% of this delivery is on another bill already.', x.name using errcode = '22023';
        end;
      elsif (o.quantity, o.unit_cost_exact) is distinct from (x.quantity::numeric, x.cost::numeric) then
        -- another figure: what was decided about the old one goes
        delete from private.fin_credits_asked a where a.line_id = o.id;
        update private.fin_bill_lines l set quantity = x.quantity::numeric, unit_cost_exact = x.cost::numeric, net_pence = v_net, missing_pence = v_missing, decision = null where l.id = o.id;
      end if;
      v_months := v_months || x.month || o.counts_in;
    end loop;
    select sum(l.net_pence) into v_sum from private.fin_bill_lines l where l.bill_id = b.id;
    if v_sum > b.net_pence then
      raise exception 'The lines come to %, and the bill is % without VAT. Change a line, or take off what is not on this bill.', private.fin_pounds(v_sum::bigint), private.fin_pounds(b.net_pence) using errcode = '22023';
    end if;
    delete from private.fin_bill_links k where k.bill_id = b.id and k.kind = 'delivery';
    insert into private.fin_bill_links (organisation_id, bill_id, kind, batch_id, created_by)
    select distinct b.organisation_id, b.id, 'delivery', m.batch_id, (select auth.uid()) from public.st_movements m where m.id = any (v_ids);
  end if;
  select min(u), max(u) into x from unnest(v_months) u;
  if x.min is not null then perform private.fin_mark_stale(b.organisation_id, false, b.location_id, x.min, x.max); end if;
end;
$$;

-- Takes the repair off a bill. An estimate that this link took out of a closed month goes to the next bill of the same repair.
create function private.fin_drop_repair(b private.fin_bills)
returns date[]
language plpgsql security definer set search_path = '' as $$
declare k private.fin_bill_links; v_next private.fin_bill_links; v_fixed date;
begin
  delete from private.fin_bill_links q where q.bill_id = b.id and q.kind = 'repair' and q.live returning * into k;
  if k.id is null then return '{}'; end if;
  if k.estimate_pence is not null then
    select * into v_next from private.fin_bill_links q where q.job_id = k.job_id and q.live order by q.created_at, q.id limit 1;
    update private.fin_bill_links q set estimate_pence = k.estimate_pence where q.id = v_next.id;
  end if;
  select date_trunc('month', q.fixed_at at time zone 'Europe/London')::date into v_fixed from public.mt_jobs q where q.id = k.job_id;
  return array_remove(array[k.counts_in, v_next.counts_in, v_fixed], null);
end;
$$;

-- p_payload: {"deliveries": [batch]} starts the lines from what was ordered; {"lines": [{movement_id, quantity, unit_cost_exact}]} says what the
-- bill says; {"repair": job or null}. Lines that are left out are not on this bill.
create function public.fin_check_bill(p_org uuid, p_bill uuid, p_seen text, p_payload jsonb)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare b private.fin_bills;
begin
  b := private.require_bill_change(p_org, p_bill, p_seen);
  if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload)) <> 1 or not (p_payload ?| array['deliveries', 'lines', 'repair']) then
    raise exception 'This is not valid.' using errcode = '22023';
  end if;
  perform private.fin_put_check(b, p_payload);
  if not exists (select 1 from private.fin_bill_links k where k.bill_id = b.id and k.live) then
    -- without its delivery or repair it is an ordinary bill again, and those are refused where a module counts the purchases
    perform private.fin_check_cost(p_org, b.location_id, b.line, b.area, true, false, b.from_month, b.to_month);
  end if;
  update private.fin_bills x set updated_at = clock_timestamp() where x.id = b.id;
  perform private.fin_mark_stale(p_org, false, b.location_id, b.from_month, b.to_month);
  perform private.fin_audit(p_org, 'update', 'fin_bills', b.id, array['bill_check']);
end;
$$;

-- A bill that this person may change, as they saw it. Holds the lock of the business.
create function private.require_bill_change(p_org uuid, p_bill uuid, p_seen text)
returns private.fin_bills
language plpgsql security definer set search_path = '' as $$
declare b private.fin_bills;
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_lock(p_org);
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org for update;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', b.location_id);
  if b.voided_at is not null then raise exception 'This bill was voided.' using errcode = '22023'; end if;
  if p_seen is distinct from b.updated_at::text then
    raise exception 'Someone changed this bill after you opened it. Nothing was saved. Open the bill again to see it as it is now, then make your change.' using errcode = '22023';
  end if;
  return b;
end;
$$;

-- What to do about one difference. p_part: short or price. p_decision: credit (ask for it), accept (a price: it is right), drop (don't ask, or stop asking, and why).
create function public.fin_decide_line(p_org uuid, p_bill uuid, p_seen text, p_line uuid, p_part text, p_decision text, p_reason text default null, p_new_cost boolean default false)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare b private.fin_bills; c record; a private.fin_credits_asked; v_pence bigint; v_in date; v_reason text := nullif(btrim(p_reason), '');
begin
  b := private.require_bill_change(p_org, p_bill, p_seen);
  select * into c from private.fin_bill_checks(b.id) q where q.line_id = p_line;
  if c.line_id is null or p_part is null or p_part not in ('short', 'price') or p_decision is null or p_decision not in ('credit', 'accept', 'drop') or (p_decision = 'accept' and p_part = 'short') then
    raise exception 'This is not valid.' using errcode = '22023';
  end if;
  v_pence := case p_part when 'short' then c.short_pence else c.price_pence end;
  if v_pence <= 0 then raise exception 'There is nothing to ask for on this line.' using errcode = '22023'; end if;
  select * into a from private.fin_credits_asked q where q.line_id = p_line and q.part = p_part;
  if a.credit_bill_id is not null then raise exception 'The credit note for this is in already.' using errcode = '22023'; end if;
  if a.dropped_in is not null then perform private.fin_check_open(p_org, b.location_id, a.dropped_in, a.dropped_in); end if;
  if p_decision = 'credit' then
    insert into private.fin_credits_asked as q (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by) values (p_org, b.id, p_line, p_part, v_pence, private.org_today(p_org), (select auth.uid()))
    on conflict (line_id, part) do update set pence = excluded.pence, asked_on = case when q.dropped_in is null then q.asked_on else excluded.asked_on end, asked_by = excluded.asked_by, dropped_reason = null, dropped_in = null, dropped_by = null;
  elsif p_part = 'price' then
    delete from private.fin_credits_asked q where q.id = a.id;
  else
    if char_length(coalesce(v_reason, '')) not between 2 and 300 then raise exception 'Say why no credit is asked for, in 2 to 300 characters.' using errcode = '22023'; end if;
    -- what was paid for and never came is a cost from now on, in the month of the delivery or the first open one after it
    v_in := private.fin_open_month(p_org, b.location_id, c.counts_in);
    insert into private.fin_credits_asked (organisation_id, bill_id, line_id, part, pence, asked_on, asked_by, dropped_reason, dropped_in, dropped_by)
    values (p_org, b.id, p_line, p_part, v_pence, private.org_today(p_org), (select auth.uid()), v_reason, v_in, (select auth.uid()))
    on conflict (line_id, part) do update set dropped_reason = excluded.dropped_reason, dropped_in = excluded.dropped_in, dropped_by = excluded.dropped_by;
  end if;
  if p_part = 'price' then
    update private.fin_bill_lines l set decision = case p_decision when 'credit' then 'credit' else 'accept' end where l.id = p_line;
    if p_decision = 'accept' and coalesce(p_new_cost, false) then
      if not coalesce(private.st_can(p_org, b.location_id, 'stock.manage'), false) then raise exception 'You do not have permission to change costs in Stock.' using errcode = '42501'; end if;
      update public.st_items i set unit_cost_exact = c.billed_price, updated_at = now() where i.id = c.item_id and i.organisation_id = p_org;
    end if;
  end if;
  update private.fin_bills x set updated_at = clock_timestamp() where x.id = b.id;
  perform private.fin_mark_stale(p_org, false, b.location_id, least(c.counts_in, coalesce(v_in, a.dropped_in, c.counts_in)), greatest(c.counts_in, coalesce(v_in, a.dropped_in, c.counts_in)));
  perform private.fin_audit(p_org, 'update', 'fin_bills', b.id, array['credit_asked']);
end;
$$;

-- Joins a credit note to the credits that it closes, all of them at once; an empty list takes them off.
create function private.fin_put_credits(b private.fin_bills, p_claims jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[]; v_sum numeric; v_n integer; x record;
begin
  if not b.is_credit or b.is_capital then raise exception 'Only a credit note closes a credit that was asked for.' using errcode = '22023'; end if;
  if jsonb_typeof(p_claims) is distinct from 'array' or jsonb_array_length(p_claims) > 200 then raise exception 'This is not valid.' using errcode = '22023'; end if;
  v_ids := array(select distinct private.try_uuid(q) from jsonb_array_elements_text(p_claims) q);
  perform private.fin_check_open(b.organisation_id, b.location_id, b.from_month, b.to_month);
  update private.fin_credits_asked a set credit_bill_id = null where a.credit_bill_id = b.id and a.id <> all (v_ids);
  perform 1 from private.fin_credits_asked a where a.id = any (v_ids) order by a.id for update;
  select count(*), sum(a.pence) into v_n, v_sum from private.fin_credits_asked a join private.fin_bills o on o.id = a.bill_id
  where a.id = any (v_ids) and a.organisation_id = b.organisation_id and o.voided_at is null and a.dropped_in is null and (a.credit_bill_id is null or a.credit_bill_id = b.id)
    and o.location_id is not distinct from b.location_id
    and (o.supplier_id = b.supplier_id or private.fin_same_words(o.supplier_name) = private.fin_same_words(b.supplier_name));
  if v_n <> cardinality(v_ids) then raise exception 'A credit note closes credits of its own supplier and property that nothing has closed yet. Open the list again.' using errcode = '22023'; end if;
  if v_sum > b.net_pence then
    raise exception 'The credits you chose come to %, and this credit note is % without VAT. Choose fewer.', private.fin_pounds(v_sum::bigint), private.fin_pounds(b.net_pence) using errcode = '22023';
  end if;
  update private.fin_credits_asked a set credit_bill_id = b.id where a.id = any (v_ids);
end;
$$;

create function public.fin_join_credit(p_org uuid, p_credit uuid, p_seen text, p_claims uuid[])
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare b private.fin_bills;
begin
  b := private.require_bill_change(p_org, p_credit, p_seen);
  perform private.fin_put_credits(b, to_jsonb(coalesce(p_claims, '{}')));
  update private.fin_bills x set updated_at = clock_timestamp() where x.id = b.id;
  perform private.fin_mark_stale(p_org, false, b.location_id, b.from_month, b.to_month);
  perform private.fin_audit(p_org, 'update', 'fin_bills', b.id, array['credit_asked']);
end;
$$;

-- Deliveries of the last 90 days with a line that is on no bill, the oldest first. `counted`: Stock counts purchases there, so their cost is in the profit.
create function private.fin_unbilled(p_org uuid, p_locations uuid[])
returns table (batch_id uuid, location_id uuid, supplier_id uuid, reference text, at timestamptz, lines integer, billed integer, pence bigint, stock_line text)
language sql stable security definer set search_path = '' as $$
  with m as materialized (
    select x.id, x.batch_id, x.location_id, x.supplier_id, x.reference, x.occurred_at, x.unit_cost_exact, private.fin_stock_line(i.category) as line, l.id is not null as billed
    from public.st_movements x join public.st_items i on i.id = x.item_id left join private.fin_bill_lines l on l.movement_id = x.id and l.live
    where x.organisation_id = p_org and x.location_id = any (p_locations) and x.kind = 'delivery' and x.batch_id is not null
      and x.occurred_at >= (private.org_today(p_org) - 90)::timestamp at time zone 'Europe/London' and coalesce(private.module_enabled(p_org, 'stock'), false)
  ), a as materialized (select * from private.fin_arrived(array(select m.id from m where not m.billed)))
  select m.batch_id, m.location_id, m.supplier_id, min(m.reference), min(m.occurred_at), count(*)::integer, (count(*) filter (where m.billed))::integer,
         coalesce(round(sum(a.arrived * m.unit_cost_exact)), 0)::bigint, m.line
  from m left join a on a.movement_id = m.id group by m.batch_id, m.location_id, m.supplier_id, m.line
  having bool_or(coalesce(a.arrived, 0) > 0);
$$;

create function public.fin_open_deliveries(p_org uuid, p_location uuid default null, p_supplier text default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_places uuid[];
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.view', p_location); end if;
  v_places := case when p_location is null then array(select private.fin_locations(p_org)) else array[p_location] end;
  return (select coalesce(jsonb_agg(to_jsonb(d) order by d.at, d.batch_id), '[]') from (
    select u.batch_id, u.location_id, u.supplier_id, s.name as supplier, min(u.reference) as reference, min(u.at) as at, sum(u.lines) as lines, sum(u.billed) as billed, sum(u.pence) as pence,
      (array_agg(u.stock_line order by u.pence desc, u.stock_line))[1] as line,
      bool_or(private.fin_counted(p_org, u.location_id, case when u.stock_line = 'cleaning' then 'cleaning' else 'stock' end, (u.at at time zone 'Europe/London')::date)) as counted,
      (select o.ordered_on from public.st_order_deliveries y join public.st_orders o on o.id = y.order_id where y.batch_id = u.batch_id and y.organisation_id = p_org) as ordered_on
    from private.fin_unbilled(p_org, v_places) u left join public.suppliers s on s.id = u.supplier_id and s.organisation_id = p_org
    where p_supplier is null or u.supplier_id is null or private.fin_same_words(s.name) = private.fin_same_words(p_supplier)
    group by u.batch_id, u.location_id, u.supplier_id, s.name) d);
end;
$$;

-- Does a module count this figure there in that month? Then a joined bill replaces its amount and is not added to it.
create function private.fin_counted(p_org uuid, p_location uuid, p_figure text, p_month date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.connected and s.owner = case p_figure when 'repairs' then 'maintenance' else 'stock' end
                   from private.fin_source(p_org, p_location, p_figure, date_trunc('month', p_month)::date) s where p_figure in ('stock', 'cleaning', 'repairs')), false);
$$;

create function public.fin_open_repairs(p_org uuid, p_location uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_places uuid[];
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.view', p_location); end if;
  v_places := case when p_location is null then array(select private.fin_locations(p_org)) else array[p_location] end;
  return (select coalesce(jsonb_agg(jsonb_build_object('job_id', j.id, 'location_id', j.location_id, 'title', j.title, 'fixed_on', case when j.status = 'fixed' then (j.fixed_at at time zone 'Europe/London')::date end,
            'estimate_pence', (select sum(c.cost_pence) from public.mt_job_costs c where c.job_id = j.id and c.note_id is null)) order by j.fixed_at desc nulls first, j.id), '[]')
    from public.mt_jobs j where j.organisation_id = p_org and j.location_id = any (v_places) and j.status <> 'cancelled' and (j.fixed_at is null or j.fixed_at > now() - interval '120 days')
      and coalesce(private.module_enabled(p_org, 'maintenance'), false));
end;
$$;

-- Credits that were asked for and have not come, the oldest first.
create function public.fin_credits_to_chase(p_org uuid, p_location uuid default null, p_supplier text default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.view', p_location); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'bill_id', b.id, 'location_id', b.location_id, 'supplier', b.supplier_name, 'reference', b.reference, 'item', i.name, 'unit', i.unit, 'part', a.part,
            'quantity', l.quantity - r.arrived, 'pence', a.pence, 'asked_on', a.asked_on) order by a.asked_on, a.created_at, a.id), '[]')
    from private.fin_credits_asked a join private.fin_bills b on b.id = a.bill_id join private.fin_bill_lines l on l.id = a.line_id join public.st_items i on i.id = l.item_id
    cross join lateral private.fin_arrived(array[l.movement_id]) r
    where a.organisation_id = p_org and a.credit_bill_id is null and a.dropped_in is null and b.voided_at is null and (p_location is null or b.location_id = p_location) and private.fin_sees_bill(b)
      and (p_supplier is null or private.fin_same_words(b.supplier_name) = private.fin_same_words(p_supplier)));
end;
$$;

do $mig$
declare d text;
  procedure_missing constant text := ' is not the expected version; nothing changed.';
begin
  -- saving a bill: with its deliveries, its repair, or the credits it closes
  d := pg_get_functiondef('public.fin_save_bill(uuid,jsonb)'::regprocedure);
  if position('''same_ok''];' in d) = 0 or position('  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, not n.is_capital, n.is_credit, n.from_month, n.to_month);' in d) = 0
     or position('p - array[''photo_id'', ''pages'', ''same_ok'']' in d) = 0 or position('  if n.supplier_id is not null then' in d) = 0
     or position('  -- a cost of the whole business can cover any property' in d) = 0 or position('    if not o.is_capital then perform private.fin_check_open(p_org, o.location_id, o.from_month, o.to_month); end if;' in d) = 0 then raise exception 'fin_save_bill%', procedure_missing; end if;
  d := replace(d, '''same_ok''];', '''same_ok'', ''deliveries'', ''repair'', ''closes''];' || E'\n  v_joined text;');
  d := replace(d, 'p - array[''photo_id'', ''pages'', ''same_ok'']', 'p - array[''photo_id'', ''pages'', ''same_ok'', ''deliveries'', ''repair'', ''closes'']');
  d := replace(d, '  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, not n.is_capital, n.is_credit, n.from_month, n.to_month);', $q$  -- joined to its delivery or repair, it replaces what the module counts, so it is not refused beside it
  v_joined := (select k.kind from private.fin_bill_links k where k.bill_id = o.id and k.live limit 1);
  if v_joined is not null and (n.is_credit or n.is_capital or n.location_id is distinct from o.location_id or private.fin_same_words(n.supplier_name) <> private.fin_same_words(o.supplier_name)) then
    raise exception 'This bill is joined to a %. Take it off first, then change the supplier, the property or the kind of bill.', case v_joined when 'repair' then 'repair' else 'delivery' end using errcode = '22023';
  end if;
  if v_joined is not null then n.supplier_id := o.supplier_id; end if;
  if n.net_pence < (select sum(l.net_pence) from private.fin_bill_lines l where l.bill_id = o.id and l.live) then
    raise exception 'The lines beside the delivery come to more than this. Change the lines first.' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'deliveries') = 'array' and p -> 'deliveries' <> '[]' then v_joined := 'delivery'; elsif p ->> 'repair' is not null then v_joined := 'repair'; end if;
  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, not n.is_capital and not coalesce(private.fin_line_figure(n.line) = 'repairs' and v_joined = 'repair' or private.fin_line_figure(n.line) in ('stock', 'cleaning') and v_joined = 'delivery', false),
    n.is_credit, n.from_month, n.to_month);
  -- one supplier has this name: then it is that one
  if n.supplier_id is null then
    select case when count(*) = 1 then min(x.id::text)::uuid end into n.supplier_id from public.suppliers x where x.organisation_id = p_org and private.fin_same_words(x.name) = private.fin_same_words(n.supplier_name);
  end if;$q$);
  d := replace(d, '  -- a cost of the whole business can cover any property', $q$  if p ? 'deliveries' or p ? 'repair' then
    select * into n from private.fin_bills b where b.id = n.id;
    perform private.fin_put_check(n, case when p ? 'deliveries' then jsonb_build_object('deliveries', p -> 'deliveries') else jsonb_build_object('repair', p -> 'repair') end);
  end if;
  if p ? 'closes' then
    select * into n from private.fin_bills b where b.id = n.id;
    perform private.fin_put_credits(n, p -> 'closes');
  elsif exists (select 1 from private.fin_credits_asked a where a.credit_bill_id = o.id) and
        (not n.is_credit or n.location_id is distinct from o.location_id or n.net_pence < (select sum(a.pence) from private.fin_credits_asked a where a.credit_bill_id = o.id)) then
    raise exception 'This credit note closes credits that were asked for. Take them off first.' using errcode = '22023';
  end if;
  -- a cost of the whole business can cover any property$q$);
  execute d;

  d := pg_get_functiondef('private.fin_check_cost(uuid,uuid,text,text,boolean,boolean,date,date)'::regprocedure);
  if position('raise exception ''% for % %. Change this in Finance settings to use bills instead.'',' in d) = 0 then raise exception 'fin_check_cost%', procedure_missing; end if;
  d := replace(d, 'raise exception ''% for % %. Change this in Finance settings to use bills instead.'',', 'raise exception ''% for % %. %hange this in Finance settings to use bills instead.'',');
  d := replace(d, $q$when 'clock' then 'come from Time & Attendance and pay' else 'are set as not used' end
        using errcode$q$, $q$when 'clock' then 'come from Time & Attendance and pay' else 'are set as not used' end,
        case when p_location is null then 'C' when x.owner = 'stock' then 'Choose its delivery, or c' when x.owner = 'maintenance' then 'Choose its repair, or c' else 'C' end
        using errcode$q$);
  execute d;

  -- a voided bill lets go of its deliveries, its repair and the credits it closed; its lines stay to read
  d := pg_get_functiondef('public.fin_void_bill(uuid,uuid,text)'::regprocedure);
  if position('  update private.fin_bill_photos x set status' in d) = 0 then raise exception 'fin_void_bill%', procedure_missing; end if;
  d := replace(d, '  update private.fin_bill_photos x set status', $q$  declare v_months date[];
  begin
    if exists (select 1 from private.fin_credits_asked a where a.bill_id = p_id and a.credit_bill_id is not null) then
      raise exception 'A credit note is joined to this bill. Take the credit note off first.' using errcode = '22023';
    end if;
    v_months := private.fin_drop_repair(o) || array(select l.counts_in from private.fin_bill_lines l where l.bill_id = p_id and l.live
      union select date_trunc('month', m.occurred_at at time zone 'Europe/London')::date from private.fin_bill_lines l join public.st_movements m on m.id = l.movement_id where l.bill_id = p_id and l.live
      union select a.dropped_in from private.fin_credits_asked a where a.bill_id = p_id and a.dropped_in is not null);
    update private.fin_bill_lines l set live = false where l.bill_id = p_id;
    update private.fin_bill_links k set live = false where k.bill_id = p_id;
    update private.fin_credits_asked a set credit_bill_id = null where a.credit_bill_id = p_id;
    if cardinality(v_months) > 0 then perform private.fin_mark_stale(p_org, false, o.location_id, (select min(u) from unnest(v_months) u), (select max(u) from unnest(v_months) u)); end if;
  end;
  update private.fin_bill_photos x set status$q$);
  execute d;

  d := pg_get_functiondef('public.fin_bill(uuid,uuid)'::regprocedure);
  if position('    || jsonb_build_object(''seen'',' in d) = 0 then raise exception 'fin_bill%', procedure_missing; end if;
  execute replace(d, '    || jsonb_build_object(''seen'',', '    || private.fin_bill_checked(b) || jsonb_build_object(''seen'',');
end
$mig$;

revoke all on function private.fin_open_month(uuid, uuid, date), private.fin_arrived(uuid[]), private.fin_delivered_lines(uuid[]), private.fin_bill_checks(uuid), private.fin_bill_checked(private.fin_bills),
  private.fin_put_check(private.fin_bills, jsonb), private.fin_drop_repair(private.fin_bills), private.require_bill_change(uuid, uuid, text), private.fin_put_credits(private.fin_bills, jsonb),
  private.fin_unbilled(uuid, uuid[]), private.fin_counted(uuid, uuid, text, date) from public, anon, authenticated;
revoke all on function public.fin_check_bill(uuid, uuid, text, jsonb), public.fin_decide_line(uuid, uuid, text, uuid, text, text, text, boolean), public.fin_join_credit(uuid, uuid, text, uuid[]),
  public.fin_open_deliveries(uuid, uuid, text), public.fin_open_repairs(uuid, uuid), public.fin_credits_to_chase(uuid, uuid, text) from public, anon;
grant execute on function public.fin_check_bill(uuid, uuid, text, jsonb), public.fin_decide_line(uuid, uuid, text, uuid, text, text, text, boolean), public.fin_join_credit(uuid, uuid, text, uuid[]),
  public.fin_open_deliveries(uuid, uuid, text), public.fin_open_repairs(uuid, uuid), public.fin_credits_to_chase(uuid, uuid, text) to authenticated;
