-- Undo supabase/migrations/20270119140040_fin_credit_in_part.sql. Run the rollbacks of what comes after it first.
-- Credits that came in part are one row a line again: the rows of a line are added up, joined to the first credit note of them.
with x as (select a.line_id, a.part, sum(a.pence) as pence, (array_agg(a.id order by a.credit_bill_id is null, a.dropped_in is null, a.created_at, a.id))[1] as id from private.fin_credits_asked a group by 1, 2 having count(*) > 1),
  gone as (delete from private.fin_credits_asked a using x where a.line_id = x.line_id and a.part = x.part and a.id <> x.id returning a.id)
update private.fin_credits_asked a set pence = x.pence from x where a.id = x.id;
drop index private.fin_credits_asked_open_once;
drop index private.fin_credits_asked_line_idx;
alter table private.fin_credits_asked add constraint fin_credits_asked_line_id_part_key unique (line_id, part);
CREATE OR REPLACE FUNCTION private.fin_credit_never(b private.fin_bills)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when b.is_credit then coalesce((
    select sum(least(a.pence, c.missing_pence)) from private.fin_credits_asked a join private.fin_bill_lines l on l.id = a.line_id
    cross join lateral private.fin_counted_lines(b.organisation_id, b.location_id, array[l.bill_id]) c
    where a.credit_bill_id = b.id and a.part = 'short' and c.line_id = l.id), 0)::bigint else 0 end;
$function$
;
CREATE OR REPLACE FUNCTION private.fin_put_credits(b private.fin_bills, p_claims jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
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
  if not private.fin_sees_bill(o) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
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
  declare v_months date[];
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
  update private.fin_bill_photos x set status = 'waiting', bill_id = null, location_id = o.location_id, for_pay = coalesce(private.fin_line_figure(o.line) = 'wages', false) where x.bill_id = p_id;
  perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, o.from_month, o.to_month);
  perform private.fin_audit(p_org, 'update', 'fin_bills', p_id, array['voided_at', 'void_reason']);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_decide_line(p_org uuid, p_bill uuid, p_seen text, p_line uuid, p_part text, p_decision text, p_reason text DEFAULT NULL::text, p_new_cost boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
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
$function$
;
drop function private.fin_free_credits(uuid, uuid[]);
delete from supabase_migrations.schema_migrations where version = '20270119140040';
