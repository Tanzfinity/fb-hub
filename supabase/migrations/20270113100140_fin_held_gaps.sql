-- Taventra Hub · Finance Part 3 (14): what the second review of the money held found, and a faster cash flow (28/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, tasks 8 and 10.
--  * A credit note can't eat into a deposit that somebody said they keep: that answer is taken back first. The lock is the booking's, as for refunds and answers.
--    Where both are there already, the money that is owed back counts as held, not as kept.
--  * With Events or Spa off, the cash flow says that it doesn't know the money held there, as long as there is some, and gives no amount that can be spent.
--    The check at night counts that money, so a low week is not missed, and the message says so.
--  * Money held says how much a credit note says is owed back: the cash flow takes it as given back today.
--  * The cash flow works out the money held once, not five times, and adds up the invoices of the events once, not for every event. No amount changes.
-- Previous versions: fin_held_moves, fin_held_vouchers, fin_cash_deposits, fin_cash_flow, fin_money_held 20270113100120; fin_cash_vouchers, fin_cash_tips, fin_cash_low_week 20270113100110;
--   fin_cash_gaps, fin_cash_events 20270112100060; fin_cash_check 20270112100070; ev_issue_invoice 20270103100020.
-- Tests: supabase/tests/fin_money_held_test.sql (F9, F10), fin_cash_alerts_test.sql, scripts/db-local/races.sh (R21, R22)

-- Deposits that are kept, as far as no credit note says that they are owed back: the oldest answers first.
create function private.ev_kept_counted(p_org uuid)
returns table (invoice_id uuid, location_id uuid, event_id uuid, kept_on date, pence bigint)
language sql stable security definer set search_path = '' as $$
  with k as (
    select x.invoice_id, x.kept_on, x.amount_pence, sum(x.amount_pence) over (partition by x.invoice_id order by x.kept_on, x.recorded_at, x.id) as upto
    from private.ev_kept x where x.organisation_id = p_org and x.reversed_at is null
  )
  select k.invoice_id, m.location_id, m.event_id, k.kept_on, (least(k.upto, c.most) - least(k.upto - k.amount_pence, c.most))::bigint
  from k cross join lateral private.ev_invoice_money(p_org, null, null, k.invoice_id) m cross join lateral (select greatest(0, least(m.paid_pence, m.total_pence - m.credited_pence)) as most) c
  where k.upto - k.amount_pence < c.most;
$$;

-- What a company holds for others at the end of today, besides the deposits of events. off: the modules that are off and hold something, so vouchers lacks vouchers_off.
-- It reads fin_held_moves(uuid, boolean), which is made below.
set check_function_bodies = off;
create function private.fin_cash_held(p_org uuid, p_company uuid)
returns table (tips bigint, company_tips bigint, vouchers bigint, vouchers_off bigint, off text[])
language sql stable security definer set search_path = '' as $$
  with p as materialized (select x.location_id from private.fin_cash_places(p_org, p_company) x),
  o as materialized (select private.module_enabled(p_org, 'events') as events, private.module_enabled(p_org, 'spa') as spa),
  m as materialized (
    select m.kind, m.location_id is null as nowhere, m.company_id is not distinct from p_company as own, exists (select 1 from p where p.location_id is not distinct from m.location_id) as here, sum(m.pence)::bigint as pence
    from private.fin_held_moves(p_org, true) m where m.day <= private.org_today(p_org) group by 1, 2, 3, 4
  ), s as (
    select sum(m.pence) filter (where m.kind = 'tips' and m.own) as tips, sum(m.pence) filter (where m.kind = 'tips' and m.own and m.nowhere) as company_tips,
      sum(m.pence) filter (where m.here and m.kind not in ('event_deposits', 'tips') and (o.spa or m.kind not like 'spa\_%')) as vouchers,
      sum(m.pence) filter (where m.here and m.kind like 'spa\_%' and not o.spa) as spa_off, sum(m.pence) filter (where m.here and m.kind = 'event_deposits' and not o.events) as events_off
    from m cross join o
  )
  select s.tips::bigint, coalesce(s.company_tips, 0)::bigint, coalesce(s.vouchers, 0)::bigint, coalesce(s.spa_off, 0)::bigint,
    array_remove(array[case when s.events_off > 0 then 'events' end, case when s.spa_off > 0 then 'spa' end], null) from s;
$$;
reset check_function_bodies;

do $patch$
declare
  r record;
  v_fn text; v_def text;
begin
  -- all the changes of one function, then the function. drops: its arguments change, so the old one goes first
  for r in select * from (values
    -- p_off: also what is kept in Events or Spa while they are off
    ('private.fin_held_vouchers(uuid)', true, $a$fin_held_vouchers(p_org uuid)$a$, $b$fin_held_vouchers(p_org uuid, p_off boolean default false)$b$),
    ('private.fin_held_vouchers(uuid)', true, $a$and private.module_enabled(p_org, 'spa')$a$, $b$and (p_off or private.module_enabled(p_org, 'spa'))$b$),
    ('private.fin_held_moves(uuid)', true, $a$fin_held_moves(p_org uuid)$a$, $b$fin_held_moves(p_org uuid, p_off boolean default false)$b$),
    ('private.fin_held_moves(uuid)', true, $a$f.reversed_at is null and private.module_enabled(p_org, 'events')$a$, $b$f.reversed_at is null and (p_off or private.module_enabled(p_org, 'events'))$b$),
    ('private.fin_held_moves(uuid)', true, $a$from private.fin_held_vouchers(p_org) x$a$, $b$from private.fin_held_vouchers(p_org, p_off) x$b$),
    ('private.fin_held_moves(uuid)', true, $a$select i.location_id, null, 'event_deposits', k.kept_on, 'kept', -k.amount_pence from private.ev_kept k join public.ev_invoices i on i.id = k.invoice_id join public.ev_events v on v.id = i.event_id
    where k.organisation_id = p_org and k.reversed_at is null and private.module_enabled(p_org, 'events')$a$, $b$select k.location_id, null, 'event_deposits', k.kept_on, 'kept', -k.pence from private.ev_kept_counted(p_org) k join public.ev_events v on v.id = k.event_id
    where (p_off or private.module_enabled(p_org, 'events'))$b$),
    ('private.fin_cash_deposits(uuid, uuid)', true, $a$fin_cash_deposits(p_org uuid, p_company uuid)$a$, $b$fin_cash_deposits(p_org uuid, p_company uuid, p_off boolean default false)$b$),
    ('private.fin_cash_deposits(uuid, uuid)', true, $a$select date '9999-12-31', m.pence from private.fin_held_moves(p_org) m where m.kind = 'event_deposits' and m.what = 'kept' and m.location_id in (select p.location_id from p)$a$,
      $b$select date '9999-12-31', -k.pence from private.ev_kept_counted(p_org) k join public.ev_events e on e.id = k.event_id
    where k.location_id in (select p.location_id from p) and private.fin_event_expected_on(e.status, (e.starts_at at time zone 'Europe/London')::date, private.org_today(p_org)) = date '9999-12-31'$b$),
    ('private.fin_cash_deposits(uuid, uuid)', true, $a$where private.module_enabled(p_org, 'events') group by 1$a$, $b$where p_off or private.module_enabled(p_org, 'events') group by 1$b$),
    -- p_off: the modules that are off and hold something
    ('private.fin_cash_gaps(uuid, uuid, private.fin_cash_move[])', true, $a$p_moves private.fin_cash_move[])$a$, $b$p_moves private.fin_cash_move[], p_off text[])$b$),
    ('private.fin_cash_gaps(uuid, uuid, private.fin_cash_move[])', true, $a$    union all select 4, 'sales', null, 1$a$, $b$    union all select 3, x.module || '_off', null, 1 from unnest(p_off) x(module)
    union all select 4, 'sales', null, 1$b$),
    ('public.ev_issue_invoice(uuid, uuid, text, text)', false, $a$  v_paid_on date := private.ev_deposit_paid_on(p_event);
begin$a$, $b$  v_paid_on date := private.ev_deposit_paid_on(p_event);
  v_kept integer; v_left integer;
begin$b$),
    ('public.ev_issue_invoice(uuid, uuid, text, text)', false, $a$  select coalesce(max(i.seq) + 1, s.first_number) into v_seq$a$, $b$  if p_kind = 'credit' then
    -- the booking is locked, as when a deposit is kept or given back
    select private.ev_kept_pence(m.invoice_id), greatest(0, m.total_pence - m.credited_pence - private.ev_kept_pence(m.invoice_id)) into v_kept, v_left from private.ev_invoice_money(p_org, null, null, (v #>> '{credits,id}')::uuid) m;
    if v_kept > 0 and (v ->> 'total_pence')::integer > v_left then
      raise exception '%', format('You said that you keep £%s of this invoice. Take that answer back first, or credit no more than £%s.', to_char(v_kept / 100.0, 'FM999,999,990.00'), to_char(v_left / 100.0, 'FM999,999,990.00')) using errcode = '22023';
    end if;
  end if;
  select coalesce(max(i.seq) + 1, s.first_number) into v_seq$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$select y.organisation_id, y.invoice_id, y.reversed_at, y.kept_on, -y.amount_pence from private.ev_kept y$a$, $b$select p_org, y.invoice_id, null, y.kept_on, -y.pence from private.ev_kept_counted(p_org) y$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$      'no_sale', (select$a$, $b$      -- a credit note says so, and nobody has given it back: the cash flow takes it as given back today
      'owed_back_pence', case when v_events and d = t then (select coalesce(sum(greatest(0, y.paid_pence - (y.total_pence - y.credited_pence))), 0) from private.ev_invoice_money(p_org, p_location, null, null) y join public.ev_events e on e.id = y.event_id
          where y.kind <> 'credit' and private.fin_event_expected_on(e.status, (e.starts_at at time zone 'Europe/London')::date, t) > t) else 0 end,
      'no_sale', (select$b$),
    ('private.fin_cash_check()', false, $a$|| 'Open it to see what goes out in that week.', $a$, $b$|| 'Open it to see what goes out in that week.' || coalesce((select ' It counts the money held in ' || string_agg(initcap(m.module), ' and ' order by m.module) || ', which is not connected.'
                 from private.fin_cash_held(c.org, c.id) h cross join unnest(h.off) m(module) where exists (select 1 from private.fin_cash_settings s where s.company_id = c.id and s.lowest_pence is not null)), ''), $b$),
    ('private.fin_cash_low_week(uuid, uuid)', false, $a$private.fin_cash_deposits(p_org, p_company) x)$a$, $b$private.fin_cash_deposits(p_org, p_company, true) x)$b$),
    ('private.fin_cash_low_week(uuid, uuid)', false, $a$coalesce(private.fin_cash_tips(p_org, p_company), 0) + private.fin_cash_vouchers(p_org, p_company) as others)$a$, $b$(select coalesce(h.tips, 0) + h.vouchers + h.vouchers_off from private.fin_cash_held(p_org, p_company) h) as others)$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$  v_moves private.fin_cash_move[];
begin$a$, $b$  v_moves private.fin_cash_move[];
  h record;
begin$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$  return v || jsonb_build_object($a$, $b$  select * into h from private.fin_cash_held(p_org, v_company);
  return v || jsonb_build_object($b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$'tips_owed_pence', private.fin_cash_tips(p_org, v_company))$a$, $b$'tips_owed_pence', h.tips)$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$coalesce((select sum(m.pence) from private.fin_held_moves(p_org) m where m.kind = 'tips' and m.location_id is null and m.company_id = v_company and m.day <= v_today), 0)$a$, $b$h.company_tips$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$case when private.fin_cash_tips(p_org, v_company) is null then$a$, $b$case when h.tips is null then$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$private.fin_cash_gaps(p_org, v_company, v_moves)$a$, $b$private.fin_cash_gaps(p_org, v_company, v_moves, h.off)$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$'vouchers', private.fin_cash_vouchers(p_org, v_company)$a$, $b$'vouchers', h.vouchers$b$)
  ) v(fn, drops, old_text, new_text) loop
    if r.fn is distinct from v_fn then
      if v_fn is not null then execute v_def; end if;
      v_fn := r.fn; v_def := pg_get_functiondef(r.fn::regprocedure);
      if r.drops then execute 'drop function ' || r.fn; end if;
    end if;
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once: %', r.fn, left(r.old_text, 80);
    end if;
    v_def := replace(v_def, r.old_text, r.new_text);
  end loop;
  execute v_def;
end;
$patch$;

drop function private.fin_cash_vouchers(uuid, uuid);
drop function private.fin_cash_tips(uuid, uuid);

-- What confirmed events still have to pay beyond their invoices. As before; the invoices are added up by event first.
create or replace function private.fin_cash_events(p_org uuid, p_company uuid)
returns table (id uuid, event_type text, event_day date, pay_day date, rest bigint)
language sql stable security definer set search_path = '' as $$
  with m as materialized (
    select q.event_id, sum(q.total_pence - q.credited_pence) as asked, bool_or(q.kind = 'final' and q.credited_pence < q.total_pence) as final
    from private.ev_invoice_money(p_org, null, null, null) q where q.kind <> 'credit' group by q.event_id
  ), r as (
    select v.id, v.event_type, (v.starts_at at time zone 'Europe/London')::date as event_day,
      coalesce((select sum((l ->> 'price_pence')::numeric * (l ->> 'quantity')::numeric) from public.ev_invoice_drafts d
                cross join lateral jsonb_array_elements(case when jsonb_typeof(d.content -> 'lines') = 'array' then d.content -> 'lines' else '[]' end) l where d.event_id = v.id and d.kind = 'final'),
               (select d.quoted_total_pence from public.ev_event_details d where d.event_id = v.id)) - coalesce(m.asked, 0) as rest
    from public.ev_events v left join m on m.event_id = v.id
    where v.organisation_id = p_org and v.status in ('confirmed', 'completed') and v.starts_at > now() - interval '400 days' and private.module_enabled(p_org, 'events')
      and v.location_id in (select p.location_id from private.fin_cash_places(p_org, p_company) p) and m.final is not true
  )
  select r.id, r.event_type, r.event_day, private.fin_workday(p_org, r.event_day, 1), r.rest::bigint from r where r.rest > 0;
$$;

revoke all on function private.ev_kept_counted(uuid), private.fin_held_vouchers(uuid, boolean), private.fin_held_moves(uuid, boolean), private.fin_cash_deposits(uuid, uuid, boolean), private.fin_cash_gaps(uuid, uuid, private.fin_cash_move[], text[]),
  private.fin_cash_held(uuid, uuid) from public, anon, authenticated;
