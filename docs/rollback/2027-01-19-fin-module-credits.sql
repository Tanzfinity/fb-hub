-- Undo supabase/migrations/20270119140080_fin_module_credits.sql. Run the rollbacks of what comes after it first.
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
  if n.net_pence < o.net_pence and n.net_pence < private.fin_lines_total(o.id) then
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
      and (b.supplier_id = n.supplier_id or private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name)) and private.fin_same_words(b.reference) = private.fin_same_words(n.reference)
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
      and (b.supplier_id = n.supplier_id or private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name)) and private.fin_sees_bill(b)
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
CREATE OR REPLACE FUNCTION private.fin_work_out_month(p_org uuid, p_location uuid, p_month date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  m1 constant date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  s private.fin_settings := private.fin_settings_of(p_org);
  v_seen bigint;
  v_records text; v_modules text;
  x record;
  f record;
  c record;
  v_mod private.fin_row[];
  v_clock private.fin_row[];
  v_out private.fin_row[] := '{}';
  v_one_off bigint; v_one_offs integer := 0; v_one_off_sum bigint := 0;
  v_bills boolean;
  v_sum numeric;
  v_n integer;
  v_systems integer;
  v_ever boolean;
  v_beside boolean;
  v_had text[];
  v_typed bigint;
  v_owner text;
  v_closed boolean;
  v_area text;
  v_status text;
  v_source text;
  v_accounts boolean;
  v_asked text[] := '{}';
begin
  perform pg_advisory_xact_lock(private.fin_refresh_key(p_org));
  -- the business's own figures look at its properties first
  if p_location is null then
    for x in select z.location_id as id from private.fin_scope(p_org, null, m0, m0) z where z.location_id is not null loop
      if not private.fin_is_fresh(p_org, x.id, m0, null) then perform private.fin_work_out_month(p_org, x.id, m0); end if;
    end loop;
  end if;
  -- before anything is read: a change saved from here on makes this month out of date again
  v_seen := coalesce((select max(h.number) from private.fin_month_changes h where h.organisation_id = p_org), 0);
  v_modules := private.fin_modules_on(p_org);
  v_records := private.fin_records_stamp(p_org, p_location, m0);
  delete from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0;

  v_accounts := private.fin_has_accounts(p_org, p_location, m0);
  if v_accounts then
    insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
    select p_org, a.location_id, a.month, a.area, a.line, a.amount_pence, a.status, a.source from private.fin_account_rows(p_org, p_location, m0) a;
  else
  if p_location is null then
    -- A cost of the whole business on a line that a property's accounts have too: perhaps the same money. Like bills beside
    -- the clock, neither is added until the business has said for that property: 'both', or 'business_wide' (then the
    -- property's own line asks, below). Or the account is left out. Food, drink and other stock are one figure here.
    v_asked := array(
      select distinct k.line from private.fin_cost_rows(p_org, null, m0) k
      join private.fin_month_rows r on r.organisation_id = p_org and r.location_id is not null and r.month = m0 and r.source ~ '^accounts' and r.amount_pence is not null
        and coalesce(private.fin_line_figure(r.line), r.line) = coalesce(private.fin_line_figure(k.line), k.line)
      where private.fin_line_state(p_org, r.location_id, k.line, m0) not in ('both', 'business_wide'));
  end if;
  -- Costs that nothing else in Taventra counts
  select array_agg(row(p_location, m0, k.area, k.line, k.pence, 'ok', k.source)::private.fin_row) into v_out
  from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) is null;
  v_out := coalesce(v_out, '{}');
  select coalesce(sum(k.one_off_pence), 0), count(k.one_off_pence) into v_one_off_sum, v_one_offs
  from private.fin_cost_rows(p_org, p_location, m0) k join private.fin_lines l on l.key = k.line
  where private.fin_line_figure(k.line) is null and l.section <> 'below' and k.line <> all (v_asked);

  -- Figures that bills or a module can count: one of them, never both
  for x in select * from (values ('stock', 'stock', 'bills_and_stock'), ('cleaning', 'stock', 'bills_and_stock'), ('repairs', 'maintenance', 'bills_and_maintenance'),
                                 ('wages', 'clock', 'bills_and_clock'), ('agency', 'clock', 'bills_and_clock')) k(figure, module, both_names) loop
    select * into f from private.fin_source(p_org, p_location, x.figure, m0);
    v_mod := '{}';
    if x.module = 'clock' then
      v_clock := coalesce(v_clock, array(select row(p_location, m0, w.area, w.line, w.pence, w.status, w.source)::private.fin_row
                                         from private.fin_wage_rows(p_org, p_location, m0) w));
      v_mod := array(select r from unnest(v_clock) r where (r.line = 'agency') = (x.figure = 'agency'));
    elsif f.owner = x.module and f.connected and p_location is not null then
      v_mod := array(select r from private.fin_module_rows(p_org, p_location, m0, x.figure) r);
    end if;
    v_bills := exists (select 1 from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure and k.bills > 0);
    -- a count, a credit note or goods moved here is no purchase that Stock knows of: beside bills only a delivery is
    if x.figure = 'stock' and v_bills and not f.chosen and not private.fin_stock_delivered(p_org, p_location, m0) then v_mod := '{}'; end if;
    if v_bills and not f.chosen and (cardinality(v_mod) > 0 or (p_location is null and exists (
         select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not null and r.month = m0
           and case when r.line in ('stock_food', 'stock_drink', 'stock_other') then 'stock' when r.line = 'employer_costs' then 'wages' else r.line end = x.figure
           and (r.source ~ ('^' || x.module) or r.source = x.both_names) and r.status <> 'not_connected'))) then
      v_out := v_out || array(
        select row(p_location, m0, u.area, u.line, null, 'choose_source', x.both_names)::private.fin_row
        from (select k.area, k.line from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure
              union select r.area, r.line from unnest(v_mod) r where r.status <> 'not_known') u);
      continue;
    end if;
    if f.owner = x.module and not f.connected then
      -- chosen, and switched off since. Wages say so further down, for each part of the business.
      if x.figure <> 'wages' then
        v_out := v_out || row(p_location, m0, case when x.figure = 'stock' then 'food_drink' else 'shared' end,
                              case when x.figure = 'stock' then 'stock_food' else x.figure end, null, 'not_connected', x.module)::private.fin_row;
      end if;
      continue;
    end if;
    if f.owner = 'bills' or (not f.chosen and cardinality(v_mod) = 0 and v_bills) then
      v_out := v_out || case when x.figure = 'stock' then array(select b from private.fin_bill_stock_rows(p_org, p_location, m0) b)
                             else array(select row(p_location, m0, k.area, k.line, k.pence, 'ok', k.source)::private.fin_row
                                        from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure) end;
      select coalesce(sum(k.one_off_pence), 0), count(k.one_off_pence) into v_one_off, v_n
      from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure and k.line <> all (v_asked);
      -- never wages: the memo would give them away
      if x.figure <> 'wages' then v_one_off_sum := v_one_off_sum + v_one_off; v_one_offs := v_one_offs + v_n; end if;
    elsif f.owner = x.module then
      -- the module's figures, less credit notes for the same line and area; a line without a cost stays missing
      v_out := v_out || array(
        select row(p_location, m0, coalesce(r.area, k.area), coalesce(r.line, k.line),
                   case when r.status in ('missing', 'not_known') then null else coalesce(r.amount_pence, 0) + coalesce(k.credit_pence, 0) end,
                   coalesce(r.status, 'estimate'), coalesce(r.source, x.module))::private.fin_row
        from unnest(v_mod) r
        full join (select h.area, h.line, h.credit_pence from private.fin_cost_rows(p_org, p_location, m0) h
                   where private.fin_line_figure(h.line) = x.figure and h.credit_pence <> 0 and (x.figure = 'stock' or not f.chosen)
                     -- those of food and drink are in the stock used already
                     and not (x.figure = 'stock' and h.area = 'food_drink')) k on k.area = r.area and k.line = r.line);
    end if;
  end loop;

  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, r.location_id, r.month, r.area, r.line, case when r.amount_pence is null or r.line <> all (v_asked) then r.amount_pence end,
         case when r.amount_pence is null or r.line <> all (v_asked) then r.status else 'choose_source' end,
         case when r.amount_pence is null or r.line <> all (v_asked) then r.source else 'business_and_accounts' end from unnest(v_out) r;
  if v_one_offs > 0 then
    insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
    values (p_org, p_location, m0, 'shared', 'memo_one_off', v_one_off_sum, 'ok', 'bills');
  end if;
  -- Costs that somebody said were nothing this month: a £0 that counts as entered, until there is an amount
  delete from private.fin_month_rows r using private.fin_nothing_spent n where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0 and r.status = 'not_known'
    and n.organisation_id = p_org and n.location_id is not distinct from p_location and n.month = m0 and n.line = r.line;
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, p_location, m0, case when n.line in ('stock_food', 'stock_drink') then 'food_drink' else 'shared' end, n.line, 0, 'ok', 'nothing_spent'
  from private.fin_nothing_spent n
  where n.organisation_id = p_org and n.location_id is not distinct from p_location and n.month = m0
    and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0 and r.line = n.line);
  end if;

  -- Depreciation, interest and tax that the business said it does not have: a £0 somebody confirmed
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, p_location, m0, 'shared', u.key, 0, 'ok', 'not_used'
  from private.fin_lines u where u.section = 'below' and private.fin_line_state(p_org, p_location, u.key, m0) = 'not_used'
  on conflict do nothing;

  if v_accounts and p_location is null then
    -- the accounts of the whole business answer for every property: what any of them uses must be in them
    for x in select l.key from private.fin_lines l
             where (l.needed or (l.key = 'stock_food' and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null
                                                                    and r.month = m0 and r.line = 'sales_food_drink')))
               and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null and r.month = m0
                               and (r.line = l.key or (l.key = 'stock_food' and r.line like 'stock\_%')))
               and exists (select 1 from private.fin_scope(p_org, null, m0, m0) z
                           cross join lateral private.fin_source(p_org, z.location_id, coalesce(private.fin_line_figure(l.key), ''), m0) o
                           where z.location_id is not null and private.fin_line_state(p_org, z.location_id, l.key, m0) <> 'not_used' and o.owner <> 'none') loop
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      select p_org, null, m0, a, x.key, 'missing', 'not_in_accounts'
      from unnest(case x.key when 'stock_food' then array['food_drink'] when 'wages' then array(
             select distinct r.area from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null and r.month = m0
               and r.line like 'sales\_%' union select 'shared') else array['shared'] end) a;
    end loop;
    insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
    select p_org, null, m0, 'other', 'sales_other', 'missing', 'not_in_accounts'
    where not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null and r.month = m0 and r.line like 'sales\_%');
  end if;

  if p_location is not null then
    -- Sales
    v_had := array(select distinct 'sales_' || r.stream from public.sales_records r
                   where r.organisation_id = p_org and r.location_id = p_location and r.source !~ '^mock_' and r.net_pence is not null
                   union select h.figure from private.fin_sales h where h.organisation_id = p_org and h.location_id = p_location);
    v_ever := cardinality(v_had) > 0;
    v_closed := (select count(*) from private.fin_closed_days d where d.location_id = p_location and d.day between m0 and m1) = m1 - m0 + 1;
    for x in select k as stream, 'sales_' || k as line, k as area
             from unnest(array['rooms', 'food_drink', 'events', 'spa', 'other']) k loop
      select * into f from private.fin_source(p_org, p_location, x.line, m0);
      if v_accounts then
        -- sales on another line are the answer for all; with none at all, the types sold here are missing
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        select p_org, p_location, m0, x.area, x.line, 'missing', 'not_in_accounts'
        where f.owner <> 'none' and not v_closed and (not v_ever or f.chosen or x.line = any (v_had))
          and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                          and r.line like 'sales\_%' and r.amount_pence is not null);
        continue;
      end if;
      -- not chosen: takings and the month's typed amount are both looked at, whichever is the usual one here
      v_owner := case when f.owner = 'typed' and not f.chosen then 'takings' else f.owner end;
      v_status := null; v_sum := null; v_n := 0; v_source := coalesce(f.provider, v_owner);
      select h.net_pence into v_typed from private.fin_sales h where h.location_id = p_location and h.figure = x.line and h.month = m0;
      if exists (select 1 from private.fin_sources h where h.location_id = p_location and h.figure = x.line and h.from_day > m0 and h.from_day <= m1 and h.owner <> f.owner) then
        -- a till that starts mid-month in a figure something else counts by now
        v_status := 'choose_source';
      elsif v_owner = 'takings' then
        select sum(t.net_pence), count(*), count(distinct t.source) filter (where t.source <> 'manual' and not t.chosen) into v_sum, v_n, v_systems
        from private.fin_takings(p_org, p_location, x.stream, m0, m1, s.day_ends_at) t;
        v_status := case
          when v_systems > 1 then 'choose_source'
          when v_n > 0 then 'ok'
          when v_closed then null
          -- nothing was ever recorded here: say so for every figure until the first sale arrives
          when not v_ever and not f.connected then 'not_connected'
          when not v_ever or x.line = any (v_had) or f.chosen then 'missing' end;
        if v_n = 0 and f.owner = 'typed' then v_source := 'not_entered'; end if;
      elsif v_owner = 'typed' then
        v_sum := v_typed;
        v_status := case when v_typed is not null then 'ok' when not v_closed then 'missing' end;
        if v_typed is null then v_source := 'not_entered'; end if;
      elsif f.owner in ('events', 'spa') and not f.connected then
        v_status := 'not_connected';
      elsif f.owner in ('events', 'spa') then
        select b.pence, b.status, b.source into c from private.fin_booked_sales(p_org, p_location, m0, f.owner) b;
        if found then v_sum := c.pence; v_status := c.status; v_source := c.source; v_n := 1; end if;
      end if;
      if v_typed is not null and not f.chosen then
        if v_n > 0 then
          v_status := 'choose_source'; v_source := 'typed_and_' || v_owner;
        elsif v_status is distinct from 'choose_source' then
          v_sum := v_typed; v_status := 'ok'; v_source := 'typed';
        end if;
      end if;
      if v_status is not null then
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
        values (p_org, p_location, m0, x.area, x.line, case when v_status in ('ok', 'estimate') then round(v_sum)::bigint end, v_status, v_source);
      end if;
    end loop;

    select * into f from private.fin_source(p_org, p_location, 'stock', m0);
    if f.owner = 'stock' and f.connected and not v_accounts then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
      select p_org, p_location, m0, 'food_drink', 'memo_waste', round(w.pence)::bigint, 'estimate', 'stock'
      from (with g as materialized (
              select m.kind, m.reason, sum(-m.quantity_change * m.unit_cost_exact) as pence from public.st_movements m
              where m.organisation_id = p_org and m.location_id = p_location
                and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < (m1 + 1)::timestamp at time zone 'Europe/London' group by m.kind, m.reason)
            select sum(g.pence) as pence from g where private.st_is_waste(g.kind, g.reason)) w
      where w.pence is not null;
    end if;
    -- Food or drink was sold and no stock was bought by any route: that is missing, not free.
    if f.owner <> 'none'
       and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                   and r.line = 'sales_food_drink' and r.amount_pence is not null)
       and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                       and r.line like 'stock\_%' and r.status <> 'not_known')
       and not private.fin_covered(p_org, p_location, 'stock_food', m0) then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      -- a bill would be refused where Stock counts the purchases
      values (p_org, p_location, m0, 'food_drink', 'stock_food', 'missing', 
              case when v_accounts and private.fin_line_state(p_org, p_location, 'stock_food', m0) <> 'business_wide' then 'not_in_accounts'
                   when f.owner = 'stock' then 'stock_not_entered' else 'not_entered' end)
      on conflict (organisation_id, location_id, month, area, line) do update set status = excluded.status, source = excluded.source;
    end if;

    -- Costs that every business has: missing until entered, marked as not used here, or covered by the whole business.
    for x in select l.key from private.fin_lines l
             where l.needed and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location
                               and r.month = m0 and r.line = l.key) loop
      if private.fin_covered(p_org, p_location, x.key, m0) then continue; end if;
      if x.key <> 'wages' then
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        values (p_org, p_location, m0, 'shared', x.key, 'missing',
                case when v_accounts and private.fin_line_state(p_org, p_location, x.key, m0) <> 'business_wide' then 'not_in_accounts' else 'not_entered' end);
        continue;
      end if;
      select * into f from private.fin_source(p_org, p_location, 'wages', m0);
      if f.owner = 'none' then continue; end if;
      -- Everybody who works here comes from an agency, and what that cost is entered: nobody's wages are missing. With one other person who has no hours or pay they
      -- can be: a salary that was never entered looks the same. So the month stays open until somebody who can see pay says that nothing was spent.
      v_beside := not v_accounts and f.connected
         and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.line = 'agency' and r.amount_pence is not null);
      if v_beside and (select coalesce(bool_and(coalesce(sp.employment_type = 'agency', false)), false)
              from public.employee_assignments ea join public.memberships m on m.id = ea.membership_id and m.deleted_at is null and (m.ends_on is null or m.ends_on >= m0)
              left join public.staff_profiles sp on sp.membership_id = m.id where ea.organisation_id = p_org and ea.location_id = p_location) then continue; end if;
      -- one row for each part of the business that sold something, so that no part shows a profit without wages
      foreach v_area in array array(select distinct r.area from private.fin_month_rows r
          where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.line like 'sales\_%' and r.amount_pence is not null
          union select 'shared') loop
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        values (p_org, p_location, m0, v_area, 'wages', case when f.connected or v_accounts then 'missing' else 'not_connected' end,
                case when v_accounts then 'not_in_accounts' when v_beside then 'beside_agency' else 'not_entered' end);
      end loop;
    end loop;

    -- A line that is not used here is not asked for. A choice between two sources stays: there is money in both.
    delete from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
      and r.status in ('missing', 'not_connected', 'not_known') and private.fin_line_state(p_org, p_location, r.line, m0) = 'not_used';

    -- Costs that the business holds for this property: said here, counted there.
    for x in select l.key, case when l.key in ('stock_food', 'stock_drink') then 'food_drink' else 'shared' end as area from private.fin_lines l
             where private.fin_line_state(p_org, p_location, l.key, m0) = 'business_wide' and private.fin_covered(p_org, p_location, l.key, m0) loop
      insert into private.fin_month_rows as r (organisation_id, location_id, month, area, line, status, source)
      values (p_org, p_location, m0, x.area, x.key, 'held_by_business', 'business_wide')
      on conflict (organisation_id, location_id, month, area, line) do update set source = r.source || '_partly_held_by_business'
        where r.amount_pence is not null and private.fin_line_figure(r.line) is distinct from 'wages';
    end loop;
    -- In the property's accounts and paid by the business too: perhaps the same money. The business says which.
    if v_accounts then
      update private.fin_month_rows r set status = 'choose_source', source = 'accounts_and_business', amount_pence = null
      where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.source ~ '^accounts' and r.amount_pence is not null
        and private.fin_line_state(p_org, p_location, r.line, m0) = 'business_wide' and private.fin_covered(p_org, p_location, r.line, m0);
    end if;
  end if;

  insert into private.fin_month_runs (organisation_id, location_id, month, seen, records, modules)
  values (p_org, p_location, m0, v_seen, v_records, v_modules)
  on conflict (organisation_id, location_id, month) do update set worked_out_at = now(), seen = excluded.seen, records = excluded.records, modules = excluded.modules;
end;
$function$
;
drop function private.fin_joined_credits(uuid, uuid, date, text);
drop function private.fin_has_joined_bill(private.fin_bills);
delete from supabase_migrations.schema_migrations where version = '20270119140080';
