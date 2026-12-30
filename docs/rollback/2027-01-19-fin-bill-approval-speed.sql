-- Undo supabase/migrations/20270119140100_fin_bill_approval_speed.sql. Run the rollbacks of what comes after it first.
CREATE OR REPLACE FUNCTION private.fin_bill_approval(b private.fin_bills)
 RETURNS TABLE(why text, pence bigint, together integer, max_pence bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me constant uuid := (select auth.uid());
  l record;
  v_authors uuid[];
  v_author boolean;
begin
  select sum(t.pence), count(*) into pence, together from private.fin_bill_together(b) t;
  select * into l from private.fin_bill_limit(b.organisation_id, b.location_id, v_me);
  max_pence := l.max_pence;
  v_authors := private.fin_bill_authors(b);
  v_author := coalesce(v_me = any (v_authors), false);
  why := case
    when not l.allowed or not coalesce(private.fin_can(b.organisation_id, 'finance.approve_bills'), false) or not private.fin_sees_bill(b) then 'cant'
    when l.max_pence < pence then 'over'
    when v_author and exists (select 1 from private.fin_bill_approvers(b, pence) a where a <> all (v_authors)) then 'author'
    when (private.fin_bill_settings_of(b.organisation_id)).needs_photo and cardinality(b.pages) = 0 then 'photo'
    when v_author then 'alone' else 'yes' end;
  return next;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_bills_to_approve(p_org uuid, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_ask bigint;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view') or private.fin_can(p_org, 'finance.approve_bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_location is not null and not private.fin_covers(p_org, p_location) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  v_ask := (private.fin_bill_settings_of(p_org)).ask_over_pence;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'location_id', b.location_id, 'supplier_name', b.supplier_name, 'reference', b.reference, 'bill_date', b.bill_date, 'due_date', b.due_date,
      'is_credit', b.is_credit, 'pence', b.net_pence + b.vat_pence, 'approval', b.approval, 'why', a.why, 'mine', (select auth.uid()) = any (private.fin_bill_authors(b)),
      'waits_for', case when a.why not in ('yes', 'alone') then private.fin_bill_waits_for(b, a.pence) end,
      -- beside a delivery or not, and on how many lines the two differ
      'checked', exists (select 1 from private.fin_bill_lines l where l.bill_id = b.id),
      'differences', case when exists (select 1 from private.fin_bill_lines l where l.bill_id = b.id)
        then (select count(*) from private.fin_bill_checks(b.id) c where greatest(c.short_pence, c.price_pence) > v_ask) else 0 end)
      order by b.due_date nulls last, b.bill_date, b.created_at, b.id), '[]')
    from private.fin_bills b cross join lateral private.fin_bill_approval(b) a
    where b.organisation_id = p_org and b.approval in ('waiting', 'sent_back') and b.voided_at is null and (p_location is null or b.location_id = p_location) and private.fin_sees_bill(b));
end;
$function$
;
CREATE OR REPLACE FUNCTION private.finance_attention(p_org uuid)
 RETURNS TABLE(kind text, severity integer, title text, detail text, due_at timestamp with time zone, link text, ref_id uuid, location_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_approves boolean; v_adds boolean;
begin
  if not coalesce(private.module_member(p_org, 'finance') and private.session_is_aal2(), false) then return; end if;
  v_approves := coalesce(private.has_permission(p_org, 'finance.approve_bills'), false);
  v_adds := coalesce(private.has_permission(p_org, 'finance.bills'), false);
  if v_approves then
    return query
    select 'bill_to_approve', 2, case when count(*) = 1 then '1 bill to approve' else count(*) || ' bills to approve' end, null::text,
      min(b.due_date)::timestamp at time zone 'Europe/London', '/finance/costs' || case when count(*) = 1 then '/' || min(b.id::text) else '' end, coalesce(b.location_id, p_org), b.location_id
    from private.fin_bills b cross join lateral private.fin_bill_approval(b) a
    where b.organisation_id = p_org and b.approval = 'waiting' and b.voided_at is null and a.why in ('yes', 'alone')
    group by b.location_id;
  end if;
  if v_adds then
    return query
    select 'bill_question', 2, 'There is a question about a bill', null::text, null::timestamptz, '/finance/costs/' || b.id, b.id, b.location_id
    from private.fin_bills b
    where b.organisation_id = p_org and b.approval = 'sent_back' and b.voided_at is null and (select auth.uid()) = any (private.fin_bill_authors(b)) and private.fin_sees_bill(b);
  end if;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.finance_bills_waiting(p_org uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not coalesce(private.fin_can(p_org, 'finance.approve_bills'), false) then return 0; end if;
  return (select count(*) from (
    select 1 from private.fin_bills b cross join lateral private.fin_bill_approval(b) a
    where b.organisation_id = p_org and b.approval = 'waiting' and b.voided_at is null and a.why in ('yes', 'alone') limit 50) x);
end;
$function$
;
drop function private.fin_bills_approval(uuid, uuid[]);
delete from supabase_migrations.schema_migrations where version = '20270119140100';
