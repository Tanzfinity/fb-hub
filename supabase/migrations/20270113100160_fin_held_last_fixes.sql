-- Taventra Hub · Finance Part 3 (15): what the last two reviews found in the money held (28/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 8.
--  * Tips typed in the set-up of the cash flow show in Money held with their amount only to a person who may see the cash flow. The others read that somebody typed an amount for the
--    whole company, the total says that it isn't complete, and nothing worked out from that amount (what came in or was used after it) reaches them.
--  * What was written down for a day can't be changed when that month, or one after it, is closed: those months start from it. The same for the tips of the cash flow. A voucher's price may still be recorded.
--  * The audit rows of these amounts say which day they are for. Never the amount.
--  * A voucher that is good at every property belongs to no company when there are two: each company's cash flow holds it back, the careful side, and says so with the amount.
--  * An event with invoices of two properties: a person who looks at one property gets no way to the invoice of the other.
-- Previous versions: 20270113100140 (fin_held_moves, fin_cash_held, fin_cash_gaps, fin_cash_flow, fin_money_held); 20270113100120 (fin_held_written); 20270113100110 (fin_save_held); 20270112100060 (fin_save_cash_settings); 20270113100130 (demo_finance_days).
-- Tests: supabase/tests/fin_money_held_test.sql (F11 to F14)

-- Like fin_audit, for a record of one day.
create function private.fin_audit_day(p_org uuid, p_action text, p_entity text, p_id uuid, p_day date, p_fields text[])
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), p_action, p_entity, p_id, jsonb_build_object('day', p_day, 'fields', to_jsonb(coalesce(p_fields, '{}'::text[]))));
$$;
revoke all on function private.fin_audit_day(uuid, text, text, uuid, date, text[]) from public, anon, authenticated;

set check_function_bodies = off;
drop function private.fin_cash_held(uuid, uuid);
-- everywhere: of the vouchers, those that are good at every property while there are several companies. They are held back in each.
create function private.fin_cash_held(p_org uuid, p_company uuid)
returns table (tips bigint, company_tips bigint, vouchers bigint, vouchers_off bigint, off text[], everywhere bigint)
language sql stable security definer set search_path = '' as $$
  with p as materialized (select x.location_id from private.fin_cash_places(p_org, p_company) x),
  o as materialized (select private.module_enabled(p_org, 'events') as events, private.module_enabled(p_org, 'spa') as spa),
  m as materialized (
    select m.kind, m.location_id is null as nowhere, m.company_id is not distinct from p_company as own, exists (select 1 from p where p.location_id is not distinct from m.location_id) as here, sum(m.pence)::bigint as pence
    from private.fin_held_moves(p_org, true) m where m.day <= private.org_today(p_org) group by 1, 2, 3, 4
  ), s as (
    select sum(m.pence) filter (where m.kind = 'tips' and m.own) as tips, sum(m.pence) filter (where m.kind = 'tips' and m.own and m.nowhere) as company_tips,
      sum(m.pence) filter (where (m.here or m.nowhere) and m.kind not in ('event_deposits', 'tips') and (o.spa or m.kind not like 'spa\_%')) as vouchers,
      sum(m.pence) filter (where (m.here or m.nowhere) and m.kind like 'spa\_%' and not o.spa) as spa_off, sum(m.pence) filter (where m.here and m.kind = 'event_deposits' and not o.events) as events_off,
      sum(m.pence) filter (where m.nowhere and not m.here and m.kind like 'spa\_%' and o.spa) as everywhere
    from m cross join o
  )
  select s.tips::bigint, coalesce(s.company_tips, 0)::bigint, coalesce(s.vouchers, 0)::bigint, coalesce(s.spa_off, 0)::bigint,
    array_remove(array[case when s.events_off > 0 then 'events' end, case when s.spa_off > 0 then 'spa' end], null), coalesce(s.everywhere, 0)::bigint from s;
$$;
revoke all on function private.fin_cash_held(uuid, uuid) from public, anon, authenticated;
reset check_function_bodies;

do $patch$
declare
  r record;
  v_fn text; v_def text;
begin
  -- all the changes of one function, then the function. drops: its arguments change, so the old one goes first
  for r in select * from (values
    -- p_cash: also the tips of the cash flow's set-up
    ('private.fin_held_written(uuid)', true, $a$fin_held_written(p_org uuid)$a$, $b$fin_held_written(p_org uuid, p_cash boolean default true)$b$),
    ('private.fin_held_written(uuid)', true, $a$where s.organisation_id = p_org and s.tips_owed_pence is not null$a$, $b$where p_cash and s.organisation_id = p_org and s.tips_owed_pence is not null$b$),
    ('private.fin_held_written(uuid)', true, $a$from private.fin_held_company_tips(p_org) x group by$a$, $b$from private.fin_held_company_tips(p_org) x where p_cash group by$b$),
    ('private.fin_held_moves(uuid, boolean)', true, $a$p_off boolean DEFAULT false)$a$, $b$p_off boolean default false, p_cash boolean default true)$b$),
    ('private.fin_held_moves(uuid, boolean)', true, $a$from private.fin_held_written(p_org) x$a$, $b$from private.fin_held_written(p_org, p_cash) x$b$),
    ('private.fin_held_moves(uuid, boolean)', true, $a$from private.fin_held_company_tips(p_org) x$a$, $b$from private.fin_held_company_tips(p_org) x where p_cash$b$),
    ('private.fin_cash_gaps(uuid, uuid, private.fin_cash_move[], text[])', true, $a$p_off text[])$a$, $b$p_off text[], p_everywhere bigint)$b$),
    ('private.fin_cash_gaps(uuid, uuid, private.fin_cash_move[], text[])', true, $a$    union all select 4, 'sales', null, 1$a$, $b$    union all select 3, 'vouchers_everywhere', null, p_everywhere where p_everywhere > 0
    union all select 4, 'sales', null, 1$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$v_moves, h.off)$a$, $b$v_moves, h.off, h.everywhere)$b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$where o.ran_out_on is null and exists ($a$, $b$where o.ran_out_on is null and (o.location_id is null or exists ($b$),
    ('public.fin_cash_flow(uuid, uuid)', false, $a$p.location_id is not distinct from o.location_id)),$a$, $b$p.location_id is not distinct from o.location_id))),$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$  v_spa constant boolean := coalesce(private.module_enabled(p_org, 'spa'), false);$a$, $b$  v_spa constant boolean := coalesce(private.module_enabled(p_org, 'spa'), false);
  v_cash constant boolean := private.fin_cash_can(p_org);$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$from private.fin_held_moves(p_org) x$a$, $b$from private.fin_held_moves(p_org, false, v_cash) x$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$    w as materialized (select * from private.fin_held_written(p_org) x where (p_location is null or x.location_id = p_location) and x.day <= d),$a$,
      $b$    w as materialized (select * from private.fin_held_written(p_org, v_cash) x where (p_location is null or x.location_id = p_location) and x.day <= d),
    -- somebody typed tips in the cash flow that count on that day, and this person may not see the cash flow: that it is there, never how much
    c as materialized (select not v_cash and exists (
      select 1 from (select * from private.fin_held_written(p_org) x except all select * from private.fin_held_written(p_org, false) x) x
      where (p_location is null or x.location_id = p_location) and x.day <= d and coalesce(x.ends_on > d, true) and not exists (select 1 from w where w.kind = 'tips' and w.location_id = x.location_id and w.day > x.day)) as hidden),$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$      select g.*, r.day, r.started, z.missing, z.missing$a$, $b$      select g.*, r.day, r.started, g.kind = 'tips' and c.hidden as hidden, z.missing, z.missing$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$      from g cross join lateral ($a$, $b$      from g cross join c cross join lateral ($b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$when s.missing > 0 then 'partly' else 'ok' end,$a$, $b$when s.missing > 0 or s.hidden then 'partly' else 'ok' end, 'hidden', s.hidden,$b$),
    ('public.fin_money_held(uuid, uuid, date)', false, $a$where i.organisation_id = p_org and i.event_id in (select x.event_id from x)$a$, $b$where i.organisation_id = p_org and (p_location is null or i.location_id = p_location) and i.event_id in (select x.event_id from x)$b$),
    ('public.fin_save_held(uuid, uuid, text, date, bigint, bigint)', false, $a$  if v_now is not distinct from p_pence then return; end if;$a$, $b$  if v_now is not distinct from p_pence then return; end if;
  -- the months after that day start from it
  if private.fin_month_locked(p_org, p_location, p_on, date '9999-12-01') then
    raise exception 'This would change the money held of a month that is closed. Reopen the month first.' using errcode = '22023';
  end if;$b$),
    ('public.fin_save_held(uuid, uuid, text, date, bigint, bigint)', false, $a$perform private.fin_audit(p_org, $a$, $b$perform private.fin_audit_day(p_org, $b$),
    ('public.fin_save_held(uuid, uuid, text, date, bigint, bigint)', false, $a$'fin_held_typed', p_location, array[p_kind])$a$, $b$'fin_held_typed', p_location, p_on, array[p_kind])$b$),
    ('public.fin_save_cash_settings(uuid, uuid, jsonb)', false, $a$  -- an answer that belongs to another choice goes with it$a$, $b$  -- typed for a day of a closed month or before one, or taken away from there. A newer day may follow: there is only one such amount
  if (n.tips_owed_pence, n.tips_on) is distinct from (o.tips_owed_pence, o.tips_on)
    and exists (select 1 from private.fin_cash_places(p_org, p_company) l where private.fin_month_locked(p_org, l.location_id, case when n.tips_owed_pence is null then o.tips_on else n.tips_on end, date '9999-12-01')) then
    raise exception 'This would change the money held of a month that is closed. Reopen the month first.' using errcode = '22023';
  end if;
  -- an answer that belongs to another choice goes with it$b$),
    -- the example demo closes its older months first, so the amounts of the last of them are written down as they were before it closed
    ('private.demo_finance_days(uuid, uuid)', false, $a$    perform public.fin_save_held(o, r.loc, r.kind, m0 - 1, r.was);$a$,
      $b$    insert into private.fin_held_typed (organisation_id, location_id, kind, on_day, pence, entered_by) values (o, r.loc, r.kind, m0 - 1, r.was, p_login);$b$)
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
revoke all on function private.fin_held_written(uuid, boolean), private.fin_held_moves(uuid, boolean, boolean), private.fin_cash_gaps(uuid, uuid, private.fin_cash_move[], text[], bigint) from public, anon, authenticated;
