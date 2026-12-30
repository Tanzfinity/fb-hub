-- Undo supabase/migrations/20270119140030_fin_bill_below_delivery.sql. Run the rollbacks of what comes after it first.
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
      if v_month is not null and private.fin_month_locked(b.organisation_id, b.location_id, v_month, v_month) and private.fin_counted(b.organisation_id, b.location_id, 'repairs', v_month)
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
CREATE OR REPLACE FUNCTION public.fin_save_bill(p_org uuid, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o private.fin_bills;
  n private.fin_bills;
  v_keys constant text[] := array['id', 'seen', 'location_id', 'company_id', 'supplier_id', 'supplier_name', 'reference', 'bill_date', 'due_date',
    'from_month', 'to_month', 'line', 'area', 'net_pence', 'vat_pence', 'is_credit', 'is_capital', 'one_off', 'one_off_reason', 'note', 'people', 'photo_id', 'pages', 'same_ok', 'deliveries', 'repair', 'closes'];
  v_joined text;
  ph private.fin_bill_photos;
  v_same private.fin_bills;
  v_new text[] := '{}';
begin
  -- Before anything is said about the content: the module, the permission and two-step sign-in.
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'This bill is not valid.' using errcode = '22023';
  end if;
  n := jsonb_populate_record(null::private.fin_bills, p - array['photo_id', 'pages', 'same_ok', 'deliveries', 'repair', 'closes']);
  perform private.fin_check_day(d) from unnest(array[n.bill_date, n.due_date, n.from_month, n.to_month]) d;
  n.supplier_name := btrim(n.supplier_name);
  n.reference := nullif(btrim(n.reference), '');
  n.one_off_reason := nullif(btrim(n.one_off_reason), '');
  n.note := nullif(btrim(n.note), '');
  n.vat_pence := coalesce(n.vat_pence, 0);
  n.is_credit := coalesce(n.is_credit, false);
  n.is_capital := coalesce(n.is_capital, false);
  n.one_off := coalesce(n.one_off, false);
  n.from_month := date_trunc('month', coalesce(n.from_month, n.bill_date))::date;
  n.to_month := date_trunc('month', coalesce(n.to_month, n.from_month))::date;
  if n.area is null and exists (select 1 from private.fin_lines l where l.key = n.line and not l.by_area) then n.area := 'shared'; end if;
  perform private.fin_check_ahead(p_org, greatest(n.from_month, n.to_month));

  perform private.fin_lock(p_org);
  if n.id is not null then
    select * into o from private.fin_bills b where b.id = n.id and b.organisation_id = p_org for update;
    if not private.fin_sees_bill(o) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
    -- The caller must be allowed to change the bill as it stands, not only as it will be.
    perform private.require_finance(p_org, 'finance.bills', o.location_id);
    if private.fin_line_figure(o.line) = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
      raise exception 'Only someone who can see pay can change wages.' using errcode = '42501';
    end if;
    if exists (select 1 from private.fin_lines l where l.key = o.line and l.section = 'below') and not private.fin_whole_business(p_org) then
      raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
    end if;
    if o.voided_at is not null then raise exception 'This bill was voided and cannot change. Add it again.' using errcode = '22023'; end if;
    if p ->> 'seen' is distinct from o.updated_at::text then
      raise exception 'Someone changed this bill after you opened it. Nothing was saved. Open the bill again to see it as it is now, then make your change.' using errcode = '22023';
    end if;
    if not o.is_capital then perform private.fin_check_open(p_org, o.location_id, o.from_month, o.to_month); end if;
  end if;
  if p ->> 'photo_id' is not null then
    if o.id is not null then raise exception 'This bill is not valid.' using errcode = '22023'; end if;
    ph := private.require_fin_photo(p_org, private.try_uuid(p ->> 'photo_id'));
    if ph.status = 'typed_in' then
      select * into v_same from private.fin_bills b where b.id = ph.bill_id;
      if not private.fin_sees_bill(v_same) then raise exception 'This photo was typed in already.' using errcode = '22023'; end if;
      raise exception 'This photo was typed in already: %.', private.fin_bill_name(v_same) using errcode = '22023';
    end if;
    if ph.status <> 'waiting' then raise exception 'This photo was put aside. Put it back on the list first.' using errcode = '22023'; end if;
  end if;
  if p ? 'pages' then v_new := private.fin_new_pages(p_org, p -> 'pages'); end if;
  n.pages := coalesce(o.pages, '{}') || coalesce(ph.pages, '{}') || v_new;
  if cardinality(n.pages) > 20 then raise exception 'A bill can have 20 pages at most.' using errcode = '22023'; end if;
  -- joined to its delivery or repair, it replaces what the module counts, so it is not refused beside it
  v_joined := (select k.kind from private.fin_bill_links k where k.bill_id = o.id and k.live limit 1);
  if v_joined is not null and (n.is_credit or n.is_capital or n.location_id is distinct from o.location_id or private.fin_same_words(n.supplier_name) <> private.fin_same_words(o.supplier_name)
     or coalesce(private.fin_line_figure(n.line) = 'repairs', false) <> (v_joined = 'repair') or private.fin_line_figure(n.line) in ('wages', 'agency')
     or exists (select 1 from private.fin_lines l where l.key = n.line and l.section = 'below')) then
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
  end if;
  if n.supplier_id is not null then
    select coalesce(n.supplier_name, s.name) into n.supplier_name from public.suppliers s where s.id = n.supplier_id and s.organisation_id = p_org;
    if not found then raise exception 'That supplier was not found.' using errcode = '22023'; end if;
  end if;
  perform private.fin_ensure_company(p_org);
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
  if not n.is_capital then perform private.fin_check_open(p_org, n.location_id, n.from_month, n.to_month); end if;
  -- The same bill twice, whatever the spaces and capitals. Only a bill that this person can see is named.
  if n.reference is not null then
    select * into v_same from private.fin_bills b
    where b.organisation_id = p_org and b.voided_at is null and b.id is distinct from o.id and b.is_credit = n.is_credit
      and private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name) and private.fin_same_words(b.reference) = private.fin_same_words(n.reference)
      and private.fin_sees_bill(b)
    order by b.created_at limit 1;
    if found then raise exception 'This bill is already entered: %.', private.fin_bill_name(v_same) using errcode = '22023'; end if;
  end if;
  -- The same supplier, day and amount, and one of the two has no reference to tell them apart: the person is asked.
  if not coalesce((p ->> 'same_ok')::boolean, false)
     and (o.id is null or (o.bill_date, o.net_pence + o.vat_pence, private.fin_same_words(o.supplier_name), o.reference) is distinct from
                          (n.bill_date, n.net_pence + n.vat_pence, private.fin_same_words(n.supplier_name), n.reference)) then
    select * into v_same from private.fin_bills b
    where b.organisation_id = p_org and b.voided_at is null and b.id is distinct from o.id and b.is_credit = n.is_credit and b.bill_date = n.bill_date
      and b.net_pence + b.vat_pence = n.net_pence + n.vat_pence and (b.reference is null or n.reference is null)
      and private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name) and private.fin_sees_bill(b)
    order by b.created_at limit 1;
    if found then
      raise exception 'A bill with the same date and amount is already entered: %. Is this another one?', private.fin_bill_name(v_same) using errcode = '22023', detail = 'same_bill';
    end if;
  end if;

  if o.id is null then
    insert into private.fin_bills (organisation_id, location_id, company_id, supplier_id, supplier_name, reference, bill_date, due_date,
      from_month, to_month, line, area, net_pence, vat_pence, is_credit, is_capital, one_off, one_off_reason, note, people, pages, created_by)
    values (p_org, n.location_id, n.company_id, n.supplier_id, n.supplier_name, n.reference, n.bill_date, n.due_date,
      n.from_month, n.to_month, n.line, n.area, n.net_pence, n.vat_pence, n.is_credit, n.is_capital, n.one_off, n.one_off_reason,
      n.note, n.people, n.pages, (select auth.uid()))
    returning id into n.id;
  else
    update private.fin_bills b set location_id = n.location_id, company_id = n.company_id, supplier_id = n.supplier_id,
      supplier_name = n.supplier_name, reference = n.reference, bill_date = n.bill_date, due_date = n.due_date,
      from_month = n.from_month, to_month = n.to_month, line = n.line, area = n.area, net_pence = n.net_pence, vat_pence = n.vat_pence,
      is_credit = n.is_credit, is_capital = n.is_capital, one_off = n.one_off, one_off_reason = n.one_off_reason,
      note = n.note, people = n.people, pages = n.pages, updated_at = clock_timestamp()
    where b.id = o.id;
    perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, o.from_month, o.to_month);
  end if;
  if ph.id is not null then
    update private.fin_bill_photos x set status = 'typed_in', bill_id = n.id, location_id = n.location_id, supplier_id = coalesce(n.supplier_id, x.supplier_id) where x.id = ph.id;
  end if;
  if cardinality(v_new) > 0 then
    insert into private.fin_bill_photos (organisation_id, location_id, supplier_id, pages, client_id, status, bill_id, sent_by)
    values (p_org, n.location_id, n.supplier_id, v_new, gen_random_uuid(), 'typed_in', n.id, (select auth.uid()));
  end if;
  if p ? 'deliveries' or p ? 'repair' then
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
  -- a cost of the whole business can cover any property
  perform private.fin_mark_stale(p_org, n.location_id is null, n.location_id, n.from_month, n.to_month);
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_bills', n.id,
    array(select k from jsonb_object_keys(p) k where k not in ('id', 'seen', 'same_ok') order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or data_exception then
    -- our own messages come through as they are
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the bill: supplier, dates, up to 36 months, an amount above £0, and a reason if it is a one-off. A number of people is for wages only.' using errcode = '22023';
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_decide_bill(p_org uuid, p_bill uuid, p_seen text, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
declare
  b private.fin_bills;
  a record; o record;
  v_me constant uuid := (select auth.uid());
  v_note constant text := nullif(btrim(p_note), '');
  v_left bigint;
  v_fields text[] := array['approval'];
begin
  if p_decision is null or p_decision not in ('approve', 'send_back', 'send') then raise exception 'This is not valid.' using errcode = '22023'; end if;
  if not coalesce(private.fin_can(p_org, case when p_decision = 'send' then 'finance.bills' else 'finance.approve_bills' end), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org for update;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  if b.voided_at is not null then raise exception 'This bill was voided.' using errcode = '22023'; end if;
  if char_length(v_note) not between 2 and 300 then raise exception 'Write 2 to 300 letters.' using errcode = '22023'; end if;
  if b.approval = 'not_needed' then raise exception 'This bill needs no approval.' using errcode = '22023'; end if;
  if p_decision = 'approve' and b.approval = 'approved' then raise exception 'Somebody approved this bill already.' using errcode = '22023'; end if;
  if p_seen is distinct from b.updated_at::text then
    raise exception 'Someone changed this bill after you opened it. Nothing was saved. Look at it as it is now, then decide.' using errcode = '22023';
  end if;
  if p_decision = 'send' then
    if b.approval <> 'sent_back' then raise exception 'Nobody asked a question about this bill.' using errcode = '22023'; end if;
    update private.fin_bills x set approval = 'waiting', updated_at = clock_timestamp() where x.id = b.id;
    perform private.fin_bill_step(b, 'sent', v_me, v_note);
    perform private.fin_tell_bill_waits(b);
  else
    select * into a from private.fin_bill_approval(b);
    if a.why = 'cant' then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
    if p_decision = 'send_back' then
      if a.why in ('author', 'alone') then raise exception 'You added or changed this bill yourself.' using errcode = '22023'; end if;
      if v_note is null then raise exception 'Write your question.' using errcode = '22023'; end if;
      if b.approval = 'sent_back' then raise exception 'This bill was sent back already.' using errcode = '22023'; end if;
      if private.fin_bill_paid(b.id) > 0 and b.approval = 'approved' then raise exception 'This bill has a payment. Undo the payment first.' using errcode = '22023'; end if;
      update private.fin_bills x set approval = 'sent_back', approved_alone = false, updated_at = clock_timestamp() where x.id = b.id;
      perform private.fin_bill_step(b, 'sent_back', v_me, v_note);
      perform private.notify(p_org, u, 'finance.bill_question', 'There is a question about a bill you added', null, '/finance/costs/' || b.id)
      from unnest(private.fin_bill_authors(b)) u where u in (select private.fin_people_who(p_org, b.location_id, array['finance.bills']));
    else
      if a.why = 'over' then
        raise exception 'This is more than you can approve. Your limit is %.', private.fin_pounds(a.max_pence) || case when a.together > 1 then ', and bills of this supplier from the same day count together' else '' end using errcode = '22023';
      elsif a.why = 'author' then raise exception 'You added or changed this bill, so somebody else approves it.' using errcode = '22023';
      elsif a.why = 'photo' then raise exception 'Add a photo of the bill first. Your business asks for one.' using errcode = '22023';
      end if;
      if a.why = 'alone' then v_fields := v_fields || 'approved_alone'::text; end if;
      update private.fin_bills x set approval = 'approved', approved_alone = a.why = 'alone', updated_at = clock_timestamp() where x.id = b.id;
      perform private.fin_bill_step(b, 'approved', v_me, v_note);
      -- the money left the till before anybody approved it: it is recorded now
      select c.day, t.pence into o from private.fin_paid_out t join private.fin_till_counts c on c.id = t.count_id where t.bill_id = b.id limit 1;
      if o.day is not null and (private.fin_settings_of(p_org)).payments_from is not null and private.fin_bill_paid(b.id) = 0 then
        v_left := least(o.pence, private.fin_bill_left(b));
        if v_left > 0 then
          insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, recorded_by) values (p_org, b.id, o.day, v_left, 'cash', b.created_by);
          perform private.fin_audit(p_org, 'insert', 'fin_bill_payments', b.id, array['paid_on', 'amount_pence', 'method']);
        end if;
      end if;
    end if;
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_bills', b.id, v_fields || p_decision);
end;
$function$
;
drop function private.fin_lines_total(uuid);
delete from supabase_migrations.schema_migrations where version = '20270119140030';
