-- Taventra Hub · Finance Part 3 (16): what the last two reviews found in the daily close (28/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, tasks 3 to 5.
--  * Somebody who enters the day without the right to see figures gets no sales in a refusal.
--  * People's pay can't be billed from what was paid out of a till: wages have their own place. When such a bill is changed to wages later on, what the counter wrote
--    is shown only to people who may see pay; the others read the amount, which the till needs.
--  * The audit of the daily close's settings has the old and the new value of the two-person rule, the hidden till report and the amount that needs a reason. No personal data.
--  * A day that is handed in or signed, and a day of a closed month, can't be marked as shut or open again. The audit row says which day.
--  * Who can sign a day follows the same rule as opening Finance, also for a department that has the module off.
--  * What the daily close took in a month has the event deposits that a day counts, and keeps the days of a property that is not used any more.
-- Previous versions: 20270113100050 (fin_save_day, fin_day, fin_bill_paid_out, fin_people_who); 20270113100010 (fin_save_close_setup); 20270110100040 (fin_set_closed_day); 20270113100160 (fin_money_held).
-- Tests: supabase/tests/fin_day_fixes_test.sql (F15 to F20)

do $patch$
declare
  r record;
  v_fn text; v_def text;
begin
  for r in select * from (values
    ('public.fin_save_day(uuid, uuid, date, jsonb, integer)', $a$        raise exception 'Food and drink together must be %, the sales without VAT.', private.fin_pounds(v_net) using errcode = '22023';$a$,
      $b$        raise exception 'Food and drink together must be %the sales without VAT.', case when private.fin_can(p_org, 'finance.view') then private.fin_pounds(v_net) || ', ' else '' end using errcode = '22023';$b$),
    ('public.fin_bill_paid_out(uuid, uuid, jsonb)', $a$  if (p ->> 'net_pence')::numeric$a$, $b$  if private.fin_line_figure(p ->> 'line') = 'wages' then
    raise exception 'People''s pay is not added from the till. Add it under Wages, or choose another kind of cost.' using errcode = '22023';
  end if;
  if (p ->> 'net_pence')::numeric$b$),
    ('public.fin_day(uuid, uuid, date)', $a$  v_live jsonb; v_seen text;$a$, $b$  v_live jsonb; v_seen text;
  v_pay constant boolean := coalesce(private.fin_sees_pay(p_org), false);$b$),
    ('public.fin_day(uuid, uuid, date)', $a$select coalesce(jsonb_agg(o || jsonb_build_object('bill_id', (select b.id from private.fin_paid_out y join private.fin_bills b on b.id = y.bill_id and b.voided_at is null where y.id = (o ->> 'id')::uuid))), '[]') from jsonb_array_elements(e.e -> 'paid_out') o)$a$,
      $b$select coalesce(jsonb_agg(o || case when not v_pay and private.fin_line_figure(b.line) = 'wages' then '{"what": null, "bill_id": null, "pay": true}' else jsonb_build_object('bill_id', b.id) end order by w.n), '[]')
                   from jsonb_array_elements(e.e -> 'paid_out') with ordinality w(o, n) left join private.fin_paid_out y on y.id = (w.o ->> 'id')::uuid left join private.fin_bills b on b.id = y.bill_id and b.voided_at is null)$b$),
    ('public.fin_save_close_setup(uuid, uuid, jsonb)', $a$  v_types text[];
begin$a$, $b$  v_types text[];
  o private.fin_close_settings; n private.fin_close_settings;
begin$b$),
    ('public.fin_save_close_setup(uuid, uuid, jsonb)', $a$  insert into private.fin_close_settings (location_id, organisation_id) values (p_location, p_org) on conflict do nothing;$a$,
      $b$  insert into private.fin_close_settings (location_id, organisation_id) values (p_location, p_org) on conflict do nothing;
  select * into o from private.fin_close_settings x where x.location_id = p_location;$b$),
    ('public.fin_save_close_setup(uuid, uuid, jsonb)', $a$    where x.location_id = p_location;
  exception$a$, $b$    where x.location_id = p_location returning * into n;
  exception$b$),
    ('public.fin_save_close_setup(uuid, uuid, jsonb)', $a$  perform private.fin_audit(p_org, 'update', 'fin_close_settings', p_location, array(select k from jsonb_object_keys(p_payload) k order by k));$a$,
      $b$  -- what these three were and are: they decide who checks whom, and say nothing about a person
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  select p_org, (select auth.uid()), 'update', 'fin_close_settings', p_location, jsonb_build_object('fields', to_jsonb(array(select k from jsonb_object_keys(p_payload) k order by k)))
    || coalesce(jsonb_object_agg(k.k, jsonb_build_object('old', to_jsonb(o) -> k.k, 'new', to_jsonb(n) -> k.k)) filter (where to_jsonb(o) -> k.k is distinct from to_jsonb(n) -> k.k), '{}')
  from unnest(array['second_person', 'hide_report', 'reason_over_pence']) k(k);$b$),
    ('public.fin_set_closed_day(uuid, uuid, date, text)', $a$  if p_reason is null then$a$, $b$  -- in the same order as whoever closes the day or the month
  perform private.fin_lock_day(p_location, p_day);
  perform private.fin_lock(p_org);
  if private.fin_month_locked(p_org, p_location, p_day, p_day) then raise exception 'That month is closed. Reopen the month first.' using errcode = '22023'; end if;
  if exists (select 1 from private.fin_days d where d.location_id = p_location and d.day = p_day and d.status in ('handed_in', 'closed')) then
    raise exception 'That day is handed in or closed in the daily close. Send it back or open it again first.' using errcode = '22023';
  end if;
  if p_reason is null then$b$),
    ('public.fin_set_closed_day(uuid, uuid, date, text)', $a$private.fin_audit(p_org, 'update', 'fin_closed_days', p_location, array['day', 'reason'])$a$, $b$private.fin_audit_day(p_org, 'update', 'fin_closed_days', p_location, p_day, array['day', 'reason'])$b$),
    ('private.fin_people_who(uuid, uuid, text[])', $a$and m.status = 'active' and m.user_id is not null$a$, $b$and m.status = 'active' and m.user_id is not null and private.person_module_ok(p_org, m.user_id, 'finance')$b$),
    ('public.fin_money_held(uuid, uuid, date)', $a$      'days', (select jsonb_build_object('tips', sum(y.pence) filter (where y.kind = 'tips'), 'vouchers_sold', sum(y.pence) filter (where y.kind = 'vouchers_sold'), 'deposits', sum(y.pence) filter (where y.kind = 'deposits'))
               from private.fin_day_other y where y.organisation_id = p_org and y.day between m0 and d and y.location_id in (select l.id from l)),$a$,
      $b$      'days', (select jsonb_build_object('tips', sum(y.pence) filter (where y.kind = 'tips'), 'vouchers_sold', sum(y.pence) filter (where y.kind = 'vouchers_sold'),
                 -- of an event payment the day keeps no amount: it is read where it was recorded, as on the day itself
                 'deposits', sum(coalesce(y.pence, case when p.reversed_at is not null then 0 when p.refund then -p.amount_pence else p.amount_pence end)) filter (where y.kind = 'deposits'))
               from private.fin_day_other y left join public.ev_invoice_payments p on p.id = y.invoice_payment_id
               where y.organisation_id = p_org and y.day between m0 and d and (p_location is null or y.location_id = p_location)),$b$)
  ) v(fn, old_text, new_text) loop
    if r.fn is distinct from v_fn then
      if v_fn is not null then execute v_def; end if;
      v_fn := r.fn; v_def := pg_get_functiondef(r.fn::regprocedure);
    end if;
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once: %', r.fn, left(r.old_text, 80);
    end if;
    v_def := replace(v_def, r.old_text, r.new_text);
  end loop;
  execute v_def;
end;
$patch$;
