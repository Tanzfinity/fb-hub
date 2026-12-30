-- Rollback for 20270119100060_fin_bill_limits.sql. The limits and choices about bills go; no bill changes.
-- Restores fin_open_deliveries and fin_bill as they were after 20270119100050.

CREATE OR REPLACE FUNCTION public.fin_open_deliveries(p_org uuid, p_location uuid DEFAULT NULL::uuid, p_supplier text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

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
    || private.fin_bill_checked(b) || jsonb_build_object('seen', b.updated_at::text, 'paid_pence', q.paid, 'left_pence', q.owed, 'pay_state', q.state,
         'typed_by', (select f.full_name from public.profiles f where f.id = b.created_by),
         'sent', (select coalesce(jsonb_agg(jsonb_build_object('by', f.full_name, 'at', x.sent_at) order by x.sent_at, x.id), '[]') from private.fin_bill_photos x left join public.profiles f on f.id = x.sent_by where x.bill_id = b.id));
end;
$function$
;

drop function public.fin_bill_setup(uuid), public.fin_save_bill_setup(uuid, jsonb);
drop function private.fin_bill_limit(uuid, uuid, uuid), private.fin_role_limit(uuid), private.fin_bill_settings_of(uuid);
drop table private.fin_bill_limits, private.fin_bill_settings;
delete from public.role_permissions where permission_key = 'finance.approve_bills';
delete from public.role_template_permissions where permission_key = 'finance.approve_bills';
delete from public.permissions where key = 'finance.approve_bills';
