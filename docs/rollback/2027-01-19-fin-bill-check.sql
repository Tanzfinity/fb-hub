-- Undo supabase/migrations/20270119100040_fin_bill_check.sql. Run the rollbacks of what comes after it first.
-- Which bill belongs to which delivery is lost, and so are the credits that were asked for; bills and deliveries stay.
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
    'from_month', 'to_month', 'line', 'area', 'net_pence', 'vat_pence', 'is_credit', 'is_capital', 'one_off', 'one_off_reason', 'note', 'people', 'photo_id', 'pages', 'same_ok'];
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
  n := jsonb_populate_record(null::private.fin_bills, p - array['photo_id', 'pages', 'same_ok']);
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
    if o.id is null then raise exception 'That bill was not found.' using errcode = '22023'; end if;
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
  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, not n.is_capital, n.is_credit, n.from_month, n.to_month);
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
$function$;

CREATE OR REPLACE FUNCTION private.fin_check_cost(p_org uuid, p_location uuid, p_line text, p_area text, p_counts boolean, p_credit boolean, p_from date, p_to date)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l private.fin_lines;
  v_figure text := private.fin_line_figure(p_line);
  x record;
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_check_closed(p_org, p_location, p_to);
  select * into l from private.fin_lines f where f.key = p_line and f.section not in ('sales', 'unmatched', 'memo');
  if l.key is null then raise exception 'Choose a cost line.' using errcode = '22023'; end if;
  if l.section = 'below' and not private.fin_whole_business(p_org) then
    raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
  end if;
  if p_line = 'tax' and p_location is not null then
    raise exception 'Tax belongs to the company, not to a property.' using errcode = '22023';
  end if;
  if v_figure = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can enter wages.' using errcode = '42501';
  end if;
  if p_area is null or (not l.by_area and p_area <> 'shared') then
    raise exception 'Choose the part of the business this cost belongs to.' using errcode = '22023';
  end if;
  if v_figure is not null and p_counts then
    select loc.name, s.owner into x
    from public.locations loc
    -- as it is when the cost starts, and at each later choice in the months it covers
    cross join lateral (select p_from as day union select c.from_day from private.fin_sources c
                        where c.location_id = loc.id and c.figure = v_figure and c.from_day > p_from and (p_to is null or c.from_day <= p_to)) d
    cross join lateral private.fin_source(p_org, loc.id, v_figure, d.day) s
    where loc.organisation_id = p_org and (loc.id = p_location or (p_location is null and loc.archived_at is null)) and s.owner <> 'bills'
      -- cleaning and agency are often bought both ways: refused only once the business has chosen
      and (s.chosen or v_figure not in ('cleaning', 'agency'))
      and not (p_credit and v_figure = 'stock' and s.owner = 'stock')
    order by loc.name limit 1;
    if found then
      raise exception '% for % %. Change this in Finance settings to use bills instead.',
        case v_figure when 'stock' then 'Stock purchases' when 'repairs' then 'Repairs' when 'cleaning' then 'Cleaning materials'
             when 'agency' then 'Agency costs' else 'Wages' end, x.name,
        case x.owner when 'stock' then 'come from Stock' when 'maintenance' then 'come from Maintenance'
                     when 'clock' then 'come from Time & Attendance and pay' else 'are set as not used' end
        using errcode = '22023';
    end if;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fin_void_bill(p_org uuid, p_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o private.fin_bills;
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into o from private.fin_bills b where b.id = p_id and b.organisation_id = p_org for update;
  if o.id is null then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', o.location_id);
  if private.fin_line_figure(o.line) = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can change wages.' using errcode = '42501';
  end if;
  if exists (select 1 from private.fin_lines l where l.key = o.line and l.section = 'below') and not private.fin_whole_business(p_org) then
    raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
  end if;
  if o.voided_at is not null then raise exception 'This bill is already voided.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 300 then
    raise exception 'Say why the bill is voided.' using errcode = '22023';
  end if;
  update private.fin_bills b set voided_at = now(), voided_by = (select auth.uid()), void_reason = btrim(p_reason), updated_at = clock_timestamp() where b.id = p_id;
  update private.fin_bill_photos x set status = 'waiting', bill_id = null, location_id = o.location_id where x.bill_id = p_id;
  perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, o.from_month, o.to_month);
  perform private.fin_audit(p_org, 'update', 'fin_bills', p_id, array['voided_at', 'void_reason']);
end;
$function$;

CREATE OR REPLACE FUNCTION public.fin_bill(p_org uuid, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b private.fin_bills; q record;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  select * into b from private.fin_bills x where x.id = p_id and x.organisation_id = p_org;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  select * into q from private.fin_bill_state(b, (private.fin_settings_of(p_org)).payments_from, private.org_today(p_org));
  return (select jsonb_object_agg(k, v) from jsonb_each(to_jsonb(b)) e(k, v)
          where k = any (array['id', 'location_id', 'company_id', 'supplier_id', 'supplier_name', 'reference', 'bill_date', 'due_date', 'from_month', 'to_month', 'line', 'area', 'net_pence', 'vat_pence',
                               'is_credit', 'is_capital', 'one_off', 'one_off_reason', 'note', 'people', 'created_at', 'voided_at', 'void_reason', 'pages']))
    || jsonb_build_object('seen', b.updated_at::text, 'paid_pence', q.paid, 'left_pence', q.owed, 'pay_state', q.state,
         'typed_by', (select f.full_name from public.profiles f where f.id = b.created_by),
         'sent', (select coalesce(jsonb_agg(jsonb_build_object('by', f.full_name, 'at', x.sent_at) order by x.sent_at, x.id), '[]') from private.fin_bill_photos x left join public.profiles f on f.id = x.sent_by where x.bill_id = b.id));
end;
$function$;

drop function public.fin_check_bill(uuid, uuid, text, jsonb), public.fin_decide_line(uuid, uuid, text, uuid, text, text, text, boolean), public.fin_join_credit(uuid, uuid, text, uuid[]),
  public.fin_open_deliveries(uuid, uuid, text), public.fin_open_repairs(uuid, uuid), public.fin_credits_to_chase(uuid, uuid, text);
drop function private.fin_bill_checked(private.fin_bills), private.fin_bill_checks(uuid), private.fin_put_check(private.fin_bills, jsonb), private.fin_drop_repair(private.fin_bills), private.require_bill_change(uuid, uuid, text),
  private.fin_put_credits(private.fin_bills, jsonb), private.fin_unbilled(uuid, uuid[]), private.fin_counted(uuid, uuid, text, date), private.fin_delivered_lines(uuid[]), private.fin_arrived(uuid[]), private.fin_open_month(uuid, uuid, date);
drop table private.fin_credits_asked, private.fin_bill_lines, private.fin_bill_links;
