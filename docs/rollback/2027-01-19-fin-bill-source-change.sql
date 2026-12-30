-- Undo supabase/migrations/20270119140010_fin_bill_source_change.sql. Run the rollbacks of what comes after it first.
CREATE OR REPLACE FUNCTION private.fin_joined(p_org uuid, p_location uuid, p_month date)
 RETURNS TABLE(bill_id uuid, whole boolean, pence bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with k as materialized (
    select b.id, b.line, b.from_month, b.net_pence, min(q.kind) as kind from private.fin_bill_links q join private.fin_bills b on b.id = q.bill_id
    where q.organisation_id = p_org and q.live and b.location_id = p_location and b.voided_at is null and p_month between b.from_month and b.to_month group by b.id)
  select k.id, private.fin_counted(p_org, p_location, private.fin_line_figure(k.line), k.from_month), case k.kind when 'repair' then k.net_pence else coalesce(c.pence, 0) end::bigint
  from k left join (select x.bill_id, sum(x.net_pence) as pence from private.fin_counted_lines(p_org, p_location, array(select k.id from k)) x group by 1) c on c.bill_id = k.id
  union all
  select b.id, false, private.fin_credit_never(b) from private.fin_bills b
  where b.organisation_id = p_org and b.location_id = p_location and b.is_credit and b.voided_at is null and p_month between b.from_month and b.to_month
    and exists (select 1 from private.fin_credits_asked a where a.credit_bill_id = b.id);
$function$
;
CREATE OR REPLACE FUNCTION private.fin_module_rows(p_org uuid, p_location uuid, p_month date, p_figure text)
 RETURNS SETOF private.fin_row
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  t0 constant timestamptz := date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London';
  t1 constant timestamptz := (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London';
begin
  if p_figure = 'stock' then
    return query select p_location, p_month, 'food_drink'::text, u.line, u.used_pence, u.status, u.source
                 from private.fin_stock_used(p_org, p_location, p_month, 'stock') u where u.status <> 'none';
  elsif p_figure = 'cleaning' then
    return query
    -- nothing here is sold, so it is what was bought, less what went back, and what was moved
    select p_location, p_month, 'shared'::text, 'cleaning'::text, case when round(d.bought) <> 0 or not d.no_cost then round(d.pence)::bigint end,
           case when round(d.bought) = 0 and d.no_cost then 'missing' else 'estimate' end,
           case when d.no_cost and round(d.bought) <> 0 then 'stock_some_costs_missing' else 'stock' end
    from (with g as materialized (
            select m.kind, m.reason, sum(m.quantity_change * m.unit_cost_exact) as pence, bool_or(m.unit_cost_exact = 0 and not (m.kind = 'delivery' and exists (select 1 from private.fin_bill_lines l where l.movement_id = m.id and l.live))) as no_cost
            from public.st_movements m join public.st_items i on i.id = m.item_id
            where m.organisation_id = p_org and m.location_id = p_location and m.occurred_at >= t0 and m.occurred_at < t1 and i.category = 'cleaning' group by m.kind, m.reason)
          , e as (select coalesce((select x.pence from private.fin_billed_more(p_org, p_location, p_month) x where x.line = 'cleaning'), 0) as more)
          select coalesce(sum(g.pence), 0) + (select e.more from e) as pence, coalesce(sum(g.pence) filter (where g.kind = 'delivery'), 0) + (select e.more from e) as bought, coalesce(bool_or(g.no_cost and g.kind = 'delivery'), false) as no_cost
          from g where private.st_is_bought(g.kind, g.reason)
          having count(*) > 0 or (select e.more from e) <> 0) d;
  elsif p_figure = 'repairs' then
    -- each cost is stored on the job and again on its note, so only the job's own row counts
    return query
    select p_location, p_month, 'shared'::text, 'repairs'::text, sum(q.pence)::bigint, case when bool_or(q.estimate) then 'estimate' else 'ok' end, 'maintenance'::text from (
    select b.net_pence as pence, false as estimate from private.fin_bill_links k join private.fin_bills b on b.id = k.bill_id
    where k.organisation_id = p_org and k.live and k.kind = 'repair' and k.counts_in = p_month and b.location_id = p_location and b.voided_at is null
    union all select -k.estimate_pence, false from private.fin_bill_links k join private.fin_bills b on b.id = k.bill_id
    where k.organisation_id = p_org and k.live and k.estimate_pence is not null and k.counts_in = p_month and b.location_id = p_location
    union all select c.cost_pence, true
    from public.mt_job_costs c join public.mt_jobs j on j.id = c.job_id
    where c.organisation_id = p_org and j.location_id = p_location and c.note_id is null and j.status = 'fixed'
      and j.fixed_at >= t0 and j.fixed_at < t1
      and not (exists (select 1 from private.fin_bill_links k where k.job_id = j.id and k.live) and not exists (select 1 from private.fin_bill_links k where k.job_id = j.id and k.live and k.estimate_pence is not null))) q
    having count(*) > 0;
  end if;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.fin_put_check(b private.fin_bills, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION private.fin_bill_checked(b private.fin_bills)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'counted', exists (select 1 from private.fin_joined(b.organisation_id, b.location_id, b.from_month) j where j.bill_id = b.id and j.pence > 0 and not b.is_credit),
    'late', (select coalesce(jsonb_agg(jsonb_build_object('month', q.counts_in, 'delivered_in', q.delivered_in, 'pence', q.pence) order by q.counts_in), '[]')
             from (select c.counts_in, c.delivered_in, round(sum(c.net_pence - c.missing_pence - c.booked_pence))::bigint as pence from private.fin_counted_lines(b.organisation_id, b.location_id, array[b.id]) c
                   where c.counts_in <> c.delivered_in group by 1, 2) q where q.pence <> 0),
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
$function$
;
drop function private.fin_repair_month(uuid, uuid, date, date);
delete from supabase_migrations.schema_migrations where version = '20270119140010';
