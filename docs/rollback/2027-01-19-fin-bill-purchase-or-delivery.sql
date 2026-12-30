-- Undo supabase/migrations/20270119140050_fin_bill_purchase_or_delivery.sql. Run the rollbacks of what comes after it first.
CREATE OR REPLACE FUNCTION public.fin_link_bill(p_org uuid, p_bill uuid, p_purchase uuid, p_order uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
declare
  b private.fin_bills;
  p private.fin_purchases;
begin
  if not coalesce(private.fin_can(p_org, 'finance.capex'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org for update;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  p := private.require_purchase(p_org, coalesce(p_purchase, b.purchase_id), 'finance.capex', null, false);
  if p.stage = 'closed' then raise exception 'This purchase is closed. Open it again first.' using errcode = '22023'; end if;
  if p_purchase is null then
    update private.fin_bills x set purchase_id = null, order_id = null, updated_at = clock_timestamp() where x.id = p_bill;
  else
    if b.voided_at is not null then raise exception 'This bill was voided.' using errcode = '22023'; end if;
    if b.purchase_id is not null and b.purchase_id <> p_purchase then raise exception 'This bill already belongs to another purchase.' using errcode = '22023'; end if;
    if p.stage not in ('approved', 'ordered', 'in_use', 'cancelled') then raise exception 'Bills can be added once the purchase is approved.' using errcode = '22023'; end if;
    if b.location_id is distinct from p.location_id then raise exception 'This bill belongs to another property.' using errcode = '22023'; end if;
    if private.fin_line_figure(b.line) = 'wages' or exists (select 1 from private.fin_lines l where l.key = b.line and l.section = 'below') then
      raise exception 'Wages, depreciation, interest and tax are not part of a purchase.' using errcode = '22023';
    end if;
    if p_order is not null and not exists (select 1 from private.fin_purchase_orders o where o.id = p_order and o.purchase_id = p_purchase) then
      raise exception 'That order was not found.' using errcode = '22023';
    end if;
    -- it was a running cost until now: that is for people who may change bills, and those months change
    if not b.is_capital and not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
    if not b.is_capital then perform private.fin_check_open(p_org, b.location_id, b.from_month, b.to_month); end if;
    update private.fin_bills x set purchase_id = p_purchase, order_id = p_order, is_capital = true, updated_at = clock_timestamp() where x.id = p_bill;
    if not b.is_capital then perform private.fin_mark_stale(p_org, b.location_id is null, b.location_id, b.from_month, b.to_month); end if;
  end if;
  update private.fin_purchases x set revision = x.revision + 1 where x.id = p.id;
  perform private.fin_purchase_step(p.id, case when p_purchase is null then 'bill_unlinked' else 'bill_linked' end, b.supplier_name, case when b.is_credit then -b.net_pence else b.net_pence end);
  perform private.fin_audit(p_org, 'update', 'fin_bills', p_bill, array['purchase_id', 'order_id', 'is_capital']);
end;
$function$
;
delete from supabase_migrations.schema_migrations where version = '20270119140050';
