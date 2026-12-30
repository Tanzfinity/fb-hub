-- Undo supabase/migrations/20270119140060_fin_bill_till_payment.sql. Run the rollbacks of what comes after it first.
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
      if private.fin_lines_total(b.id) > b.net_pence then
        raise exception 'The lines beside the delivery come to more than the bill. Change the lines first.' using errcode = '22023';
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
CREATE OR REPLACE FUNCTION private.fin_ask_approval(p_bill uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b private.fin_bills; x private.fin_bills;
  s private.fin_bill_settings;
  v_first boolean;
begin
  select * into b from private.fin_bills q where q.id = p_bill;
  if b.id is null or b.voided_at is not null then return; end if;
  s := private.fin_bill_settings_of(b.organisation_id);
  if s.approve_from is null or s.approve_from > private.org_today(b.organisation_id) then
    if b.approval = 'approved' then
      update private.fin_bills q set approval = 'not_needed', approved_alone = false where q.id = b.id;
      perform private.fin_bill_step(b, 'changed', (select auth.uid()));
    end if;
    return;
  end if;
  if (select sum(t.pence) from private.fin_bill_together(b) t) <= coalesce(s.small_pence, 0) then
    if b.approval <> 'not_needed' then
      update private.fin_bills q set approval = 'not_needed', approved_alone = false where q.id = b.id;
      perform private.fin_bill_step(b, 'changed', (select auth.uid()));
    end if;
    return;
  end if;
  update private.fin_bills q set approval = 'waiting', approved_alone = false where q.id = b.id;
  v_first := not exists (select 1 from private.fin_bill_steps z where z.bill_id = b.id);
  -- typed in and joined to its delivery in one go is one step
  if v_first or not coalesce((select z.at >= now() and z.step in ('sent', 'changed') and z.by_person is not distinct from (select auth.uid())
                              from private.fin_bill_steps z where z.bill_id = b.id order by z.at desc limit 1), false) then
    perform private.fin_bill_step(b, case when v_first then 'sent' else 'changed' end, (select auth.uid()));
  end if;
  perform private.fin_tell_bill_waits(b);
  -- small ones of the same day, not paid yet, that needed no approval on their own
  for x in select q.* from private.fin_bills q where q.id in (select t.id from private.fin_bill_together(b) t where t.id <> b.id) and q.approval = 'not_needed'
             and (q.created_at at time zone 'Europe/London')::date >= s.approve_from order by q.id for update loop
    if private.fin_bill_paid(x.id) = 0 then
      update private.fin_bills q set approval = 'waiting', updated_at = clock_timestamp() where q.id = x.id;
      perform private.fin_bill_step(x, case when exists (select 1 from private.fin_bill_steps z where z.bill_id = x.id) then 'changed' else 'sent' end, x.created_by);
    end if;
  end loop;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_save_bill_setup(p_org uuid, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
declare
  o private.fin_bill_settings; n private.fin_bill_settings;
  me record; l record; q record;
  v_from date;
  v_fields text[];
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  if jsonb_typeof(p) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p) k where k <> all (array['approve_from', 'small_pence', 'needs_photo', 'ask_over_pence', 'remind_days', 'limits']))
     or (p ? 'limits' and jsonb_typeof(p -> 'limits') is distinct from 'array') then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  -- read after the lock: somebody else may just have changed it
  select * into me from private.fin_bill_limit(p_org, null, (select auth.uid()));
  insert into private.fin_bill_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into o from private.fin_bill_settings x where x.organisation_id = p_org for update;

  v_from := case when p ? 'approve_from' then (p ->> 'approve_from')::date else o.approve_from end;
  if v_from is distinct from o.approve_from then
    perform private.fin_check_day(v_from);
    if v_from < private.org_today(p_org) then
      raise exception 'Choose today or a later day. Bills that are in already stay as they are.' using errcode = '22023';
    end if;
    if v_from > private.org_today(p_org) + 366 then
      raise exception 'That date is too far away. Check the year.' using errcode = '22023';
    end if;
    if o.approve_from is not null and (v_from is null or v_from > o.approve_from) and not (me.allowed and me.max_pence is null) then
      raise exception 'Only somebody who can approve any amount can turn approval off, or start it later.' using errcode = '22023';
    end if;
  end if;
  begin
    update private.fin_bill_settings x set
      approve_from = v_from,
      small_pence = case when p ? 'small_pence' then (p ->> 'small_pence')::bigint else x.small_pence end,
      needs_photo = case when p ? 'needs_photo' then (p ->> 'needs_photo')::boolean else x.needs_photo end,
      ask_over_pence = case when p ? 'ask_over_pence' then (p ->> 'ask_over_pence')::bigint else x.ask_over_pence end,
      remind_days = case when p ? 'remind_days' then (p ->> 'remind_days')::integer else x.remind_days end,
      updated_by = (select auth.uid()), updated_at = now()
    where x.organisation_id = p_org returning * into n;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'Those settings are not valid.' using errcode = '22023';
  end;
  if n.small_pence > coalesce(o.small_pence, 0) and not (me.allowed and (me.max_pence is null or me.max_pence >= n.small_pence)) then
    raise exception 'You can''t let bills through without approval above your own limit.' using errcode = '22023';
  end if;
  if n.approve_from is null and o.approve_from is not null then
    update private.fin_bills b set approval = 'not_needed', updated_at = clock_timestamp() where b.organisation_id = p_org and b.approval in ('waiting', 'sent_back');
  end if;
  select array_agg(k order by k) into v_fields from unnest(array['approve_from', 'small_pence', 'needs_photo', 'ask_over_pence', 'remind_days']) k where to_jsonb(o) -> k is distinct from to_jsonb(n) -> k;
  if v_fields is not null then perform private.fin_audit(p_org, 'update', 'fin_bill_settings', null, v_fields); end if;

  begin
    for l in select (e ->> 'role_id')::uuid as id, (e ->> 'allowed')::boolean as allowed, (e ->> 'max_pence')::bigint as max_pence
             from jsonb_array_elements(coalesce(p -> 'limits', '[]')) e order by 1 loop
      if l.id is null or l.allowed is null or not exists (
           select 1 from public.roles r where r.id = l.id and r.organisation_id = p_org and r.archived_at is null
             and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'finance.approve_bills')) then
        raise exception 'That role can''t approve bills. Change that in Roles first.' using errcode = '22023';
      end if;
      select * into q from private.fin_role_limit(l.id);
      if q.fixed then
        if l.allowed and l.max_pence is null then continue; end if;
        raise exception 'The Owner can always approve any amount.' using errcode = '22023';
      end if;
      if q.allowed = l.allowed and (not l.allowed or q.max_pence is not distinct from l.max_pence) then continue; end if;
      -- more than it was, and more than the person's own
      if l.allowed and (not q.allowed or (q.max_pence is not null and (l.max_pence is null or l.max_pence > q.max_pence)))
         and not (me.allowed and (me.max_pence is null or coalesce(l.max_pence <= me.max_pence, false))) then
        raise exception 'You can''t set a limit above your own.' using errcode = '22023';
      end if;
      if l.allowed then
        insert into private.fin_bill_limits (role_id, organisation_id, max_pence) values (l.id, p_org, l.max_pence)
        on conflict (role_id) do update set max_pence = excluded.max_pence;
      else
        delete from private.fin_bill_limits x where x.role_id = l.id;
      end if;
      perform private.fin_audit(p_org, 'update', 'fin_bill_limits', l.id, array['limit']);
    end loop;
  exception
    when check_violation or data_exception then
      if sqlstate = '22023' then raise; end if;
      raise exception 'Those limits are not valid.' using errcode = '22023';
  end;
exception
  when data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Those settings are not valid.' using errcode = '22023';
end;
$function$
;
drop function private.fin_till_payment(uuid);
delete from supabase_migrations.schema_migrations where version = '20270119140060';
