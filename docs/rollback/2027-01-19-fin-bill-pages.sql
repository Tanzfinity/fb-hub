-- Undo supabase/migrations/20270119100020_fin_bill_pages.sql. Run docs/rollback/2027-01-19-stock-orders.sql and what comes after it first.
-- Which photo belongs to which bill is lost; the photos stay.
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
    'from_month', 'to_month', 'line', 'area', 'net_pence', 'vat_pence', 'is_credit', 'is_capital', 'one_off', 'one_off_reason', 'note', 'people'];
begin
  -- Before anything is said about the content: the module, the permission and two-step sign-in.
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'This bill is not valid.' using errcode = '22023';
  end if;
  n := jsonb_populate_record(null::private.fin_bills, p);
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
  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, not n.is_capital, n.is_credit, n.from_month, n.to_month);
  if n.supplier_id is not null then
    select coalesce(n.supplier_name, s.name) into n.supplier_name from public.suppliers s where s.id = n.supplier_id and s.organisation_id = p_org;
    if not found then raise exception 'That supplier was not found.' using errcode = '22023'; end if;
  end if;
  perform private.fin_ensure_company(p_org);
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
  if not n.is_capital then perform private.fin_check_open(p_org, n.location_id, n.from_month, n.to_month); end if;
  if n.reference is not null and exists (
      select 1 from private.fin_bills b
      where b.organisation_id = p_org and b.voided_at is null and b.id is distinct from o.id and b.is_credit = n.is_credit
        and lower(btrim(b.supplier_name)) = lower(n.supplier_name) and lower(btrim(b.reference)) = lower(n.reference)
        and case when b.location_id is null then private.fin_whole_business(p_org) else b.location_id in (select private.fin_locations(p_org)) end
        and (private.fin_line_figure(b.line) is distinct from 'wages' or coalesce(private.fin_sees_pay(p_org), false))) then
    raise exception 'A bill from this supplier with this reference is already entered.' using errcode = '22023';
  end if;

  if o.id is null then
    insert into private.fin_bills (organisation_id, location_id, company_id, supplier_id, supplier_name, reference, bill_date, due_date,
      from_month, to_month, line, area, net_pence, vat_pence, is_credit, is_capital, one_off, one_off_reason, note, people, created_by)
    values (p_org, n.location_id, n.company_id, n.supplier_id, n.supplier_name, n.reference, n.bill_date, n.due_date,
      n.from_month, n.to_month, n.line, n.area, n.net_pence, n.vat_pence, n.is_credit, n.is_capital, n.one_off, n.one_off_reason,
      n.note, n.people, (select auth.uid()))
    returning id into n.id;
  else
    update private.fin_bills b set location_id = n.location_id, company_id = n.company_id, supplier_id = n.supplier_id,
      supplier_name = n.supplier_name, reference = n.reference, bill_date = n.bill_date, due_date = n.due_date,
      from_month = n.from_month, to_month = n.to_month, line = n.line, area = n.area, net_pence = n.net_pence, vat_pence = n.vat_pence,
      is_credit = n.is_credit, is_capital = n.is_capital, one_off = n.one_off, one_off_reason = n.one_off_reason,
      note = n.note, people = n.people, updated_at = clock_timestamp()
    where b.id = o.id;
    perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, o.from_month, o.to_month);
  end if;
  -- a cost of the whole business can cover any property
  perform private.fin_mark_stale(p_org, n.location_id is null, n.location_id, n.from_month, n.to_month);
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_bills', n.id,
    array(select k from jsonb_object_keys(p) k where k not in ('id', 'seen') order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or data_exception then
    -- our own messages come through as they are
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the bill: supplier, dates, up to 36 months, an amount above £0, and a reason if it is a one-off. A number of people is for wages only.' using errcode = '22023';
end;
$function$;

do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.fin_void_bill(uuid,uuid,text)'::regprocedure);
  execute replace(d, $q$  update private.fin_bill_photos x set status = 'waiting', bill_id = null, location_id = o.location_id where x.bill_id = p_id;
$q$, '');
  execute replace(pg_get_functiondef('public.fin_bill_paid_out(uuid,uuid,jsonb)'::regprocedure), ', ''same_ok'', true)', ')');
end
$mig$;
create or replace function private.rls_can_see_bill_file(p_path text)
returns boolean
language plpgsql stable security definer set search_path = '' cost 1000 as $$
declare
  v_org constant uuid := private.try_uuid(split_part(p_path, '/', 1));
  p private.fin_bill_photos;
begin
  if v_org is null or not coalesce(private.module_member(v_org, 'finance'), false) then return false; end if;
  select * into p from private.fin_bill_photos x where x.pages @> array[p_path] and x.organisation_id = v_org order by x.sent_at limit 1;
  if p.id is null then return false; end if;
  return coalesce(p.sent_by = (select auth.uid()) and private.has_permission(v_org, 'finance.send_bill'), false)
    or coalesce(private.fin_can(v_org, 'finance.bills') and case when p.location_id is null then private.fin_whole_business(v_org) else p.location_id in (select private.fin_locations(v_org)) end, false);
end;
$$;
drop function if exists public.fin_bill(uuid, uuid), private.fin_bill_name(private.fin_bills), private.fin_same_words(text);
alter table private.fin_bills drop column if exists pages;
