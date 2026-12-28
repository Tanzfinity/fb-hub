-- Taventra Hub · Finance Part 3 (17): the tips of a company are kept for each day (28/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 8.
--  * The set-up of the cash flow had room for one amount, so the amount of December took away that of a closed November. Now each day keeps its own: the newest one counts from its day on, as with
--    what a property writes down. Typing the same day again corrects that day. No amount takes away that day only. A day of a closed month, or before one, is refused as before.
--  * What somebody was paid from the till stays hidden from people who may not see pay when its wage bill is voided, also when the till is counted again, and they can't make another bill of it.
-- Previous versions: 20270112100050 (fin_cash_setup, tables), 20270113100120 (fin_held_company_tips, fin_cash_setup), 20270113100160 (fin_held_written, fin_held_moves, fin_save_cash_settings),
-- 20270113100170 (fin_day, fin_bill_paid_out), 20270113100050 (fin_hand_in_count).
-- Tests: supabase/tests/fin_money_held_test.sql (F21, F22), supabase/tests/fin_day_fixes_test.sql (F21); races R23.

create table private.fin_company_tips (
  company_id uuid not null,
  on_day date not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pence bigint not null check (pence between 0 and 100000000000),
  entered_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (company_id, on_day),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_company_tips_company_idx on private.fin_company_tips (company_id, organisation_id);
create index fin_company_tips_org_idx on private.fin_company_tips (organisation_id);
create index fin_company_tips_by_idx on private.fin_company_tips (entered_by);
alter table private.fin_company_tips enable row level security;
revoke all on private.fin_company_tips from public, anon, authenticated;

insert into private.fin_company_tips (company_id, on_day, organisation_id, pence, entered_by, updated_at)
select s.company_id, s.tips_on, s.organisation_id, s.tips_owed_pence, s.updated_by, s.updated_at from private.fin_cash_settings s where s.tips_owed_pence is not null;
alter table private.fin_cash_settings drop constraint fin_cash_settings_tips_check, drop column tips_owed_pence, drop column tips_on;

-- What a company with several properties (or none) typed: each amount counts until the next one. What a property wrote down itself is taken out of it; when every property has, nothing is left.
-- 'amount' rows are the amounts that count, with the day on which they stop; the others are what came and went.
drop function private.fin_held_company_tips(uuid);
create function private.fin_held_company_tips(p_org uuid)
returns table (company_id uuid, day date, what text, pence bigint, ends_on date)
language sql stable security definer set search_path = '' as $$
  with l as materialized (select x.id, private.fin_company_of(p_org, x.id) as company_id from public.locations x where x.organisation_id = p_org and x.archived_at is null),
  s as (
    select t.company_id, t.on_day as day, t.pence, lead(t.on_day) over (partition by t.company_id order by t.on_day) as next_day
    from private.fin_company_tips t join private.fin_companies c on c.id = t.company_id and c.archived_at is null
    where t.organisation_id = p_org and (select count(*) from l where l.company_id = t.company_id) <> 1
  ), o as (   -- what each property says of that day, and else the first that it says after it, until the next amount
    select s.company_id, s.day, l.id, b.pence + coalesce((select sum(t.pence) from private.fin_day_other t where t.location_id = l.id and t.kind = 'tips' and t.day > b.on_day and t.day <= s.day), 0) as then_pence, n.on_day as later_on, n.pence as later_pence
    from s join l on l.company_id = s.company_id
    left join lateral (select t.on_day, t.pence from private.fin_held_typed t where t.location_id = l.id and t.kind = 'tips' and t.on_day <= s.day order by t.on_day desc limit 1) b on true
    left join lateral (select t.on_day, t.pence from private.fin_held_typed t where b.on_day is null and t.location_id = l.id and t.kind = 'tips' and t.on_day > s.day and (s.next_day is null or t.on_day <= s.next_day) order by t.on_day limit 1) n on true
  ), r as (
    select s.company_id, s.day, s.next_day, count(o.id) filter (where o.then_pence is null) as open, count(o.id) = 0 or count(o.id) filter (where o.then_pence is null) > 0 as counts,
      case when count(o.id) = 0 or count(o.id) filter (where o.then_pence is null) > 0 then greatest(0, s.pence - coalesce(sum(o.then_pence), 0)) else 0 end::bigint as pence
    from s left join o on o.company_id = s.company_id and o.day = s.day group by s.company_id, s.day, s.next_day, s.pence
  ), f as (
    select r.company_id, r.day, r.open, o.later_on, row_number() over w as n, greatest(0, r.pence - sum(o.later_pence) over w)::bigint as rest, greatest(0, r.pence - (sum(o.later_pence) over w - o.later_pence))::bigint as before
    from r join o on o.company_id = r.company_id and o.day = r.day and o.later_on is not null window w as (partition by r.company_id, r.day order by o.later_on, o.id)
  ), e as (
    select r.*, z.ended, case when z.ended is not null then 0 else coalesce(z.rest, r.pence) end as left_pence
    from r left join lateral (select min(f.rest) as rest, max(f.later_on) filter (where f.n = f.open) as ended from f where f.company_id = r.company_id and f.day = r.day) z on true
  ), a as (
    select e.*, lag(e.left_pence) over w as before, coalesce(bool_or(e.counts) over (partition by e.company_id order by e.day rows between unbounded preceding and 1 preceding), false) as known
    from e window w as (partition by e.company_id order by e.day)
  )
  select a.company_id, a.day, case when not a.known then 'opening' when a.pence > a.before then 'received' else 'used' end, case when a.known then a.pence - a.before else a.pence end, null::date
  from a where a.counts and not a.known or a.known and a.pence <> a.before
  union all select f.company_id, f.later_on, 'opening', f.rest - f.before, null from f
  union all select f.company_id, f.later_on, 'used', -f.rest, null from f where f.n = f.open
  union all select a.company_id, a.day, 'amount', a.pence, coalesce(a.ended, a.next_day) from a where a.counts;
$$;
revoke all on function private.fin_held_company_tips(uuid) from public, anon, authenticated;

create or replace function private.fin_held_written(p_org uuid, p_cash boolean default true)
returns table (location_id uuid, company_id uuid, kind text, day date, pence bigint, ends_on date)
language sql stable security definer set search_path = '' as $$
  select t.location_id, private.fin_company_of(p_org, t.location_id), t.kind, t.on_day, t.pence, null::date from private.fin_held_typed t where t.organisation_id = p_org
  union all
  select l.id, s.company_id, 'tips', s.on_day, s.pence, null
  from private.fin_company_tips s join private.fin_companies c on c.id = s.company_id and c.archived_at is null
  cross join lateral (select (array_agg(x.id))[1] as id from public.locations x where x.organisation_id = p_org and x.archived_at is null and private.fin_company_of(p_org, x.id) = s.company_id having count(*) = 1) l
  where p_cash and s.organisation_id = p_org and not exists (select 1 from private.fin_held_typed t where t.location_id = l.id and t.kind = 'tips' and t.on_day = s.on_day)
  union all
  select null, x.company_id, 'tips', x.day, x.pence, x.ends_on from private.fin_held_company_tips(p_org) x where p_cash and x.what = 'amount';
$$;
revoke all on function private.fin_held_written(uuid, boolean) from public, anon, authenticated;

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('private.fin_held_moves(uuid, boolean, boolean)', $a$from private.fin_held_company_tips(p_org) x where p_cash$a$, $b$from private.fin_held_company_tips(p_org) x where p_cash and x.what <> 'amount'$b$),
    ('public.fin_cash_setup(uuid, uuid)', $a$to_jsonb(s) - array['company_id', 'organisation_id', 'updated_by'],$a$,
      $b$to_jsonb(s) - array['company_id', 'organisation_id', 'updated_by'] || coalesce(
      (select jsonb_build_object('tips_owed_pence', x.pence, 'tips_on', x.on_day) from private.fin_company_tips x where x.company_id = v_company order by x.on_day desc limit 1), '{"tips_owed_pence": null, "tips_on": null}'),$b$),
    ('public.fin_save_cash_settings(uuid, uuid, jsonb)', $a$  n private.fin_cash_settings;$a$, $b$  n private.fin_cash_settings;
  t private.fin_company_tips;
  v_pence bigint; v_was bigint;$b$),
    ('public.fin_save_cash_settings(uuid, uuid, jsonb)', $a$unnest(array[n.pay_start, n.tips_on]) d;$a$, $b$unnest(array[n.pay_start]) d;$b$),
    ('public.fin_save_cash_settings(uuid, uuid, jsonb)', $a$  -- typed for a day of a closed month or before one, or taken away from there. A newer day may follow: there is only one such amount
  if (n.tips_owed_pence, n.tips_on) is distinct from (o.tips_owed_pence, o.tips_on)
    and exists (select 1 from private.fin_cash_places(p_org, p_company) l where private.fin_month_locked(p_org, l.location_id, case when n.tips_owed_pence is null then o.tips_on else n.tips_on end, date '9999-12-01')) then
    raise exception 'This would change the money held of a month that is closed. Reopen the month first.' using errcode = '22023';
  end if;$a$, $b$  -- the tips have an amount for each day: this one adds a day, corrects it, or takes it away. What is not said is as in the newest one
  if p ? 'tips_owed_pence' or p ? 'tips_on' then
    select * into t from private.fin_company_tips x where x.company_id = p_company order by x.on_day desc limit 1;
    v_pence := case when p ? 'tips_owed_pence' then (p ->> 'tips_owed_pence')::bigint else t.pence end;
    if p ->> 'tips_on' is not null then t.on_day := (p ->> 'tips_on')::date;
    elsif v_pence is not null and p ? 'tips_on' then t.on_day := null; end if;
    perform private.fin_check_day(t.on_day);
    if v_pence is not null and (t.on_day is null or v_pence not between 0 and 100000000000) then
      raise exception 'Check the answers: one of them is not possible.' using errcode = '22023';
    elsif v_pence is not null and t.on_day > private.org_today(p_org) then
      raise exception 'Choose a day that is not in the future.' using errcode = '22023';
    end if;
    select x.pence into v_was from private.fin_company_tips x where x.company_id = p_company and x.on_day = t.on_day;
    if v_pence is null and v_was is null and exists (select 1 from private.fin_company_tips x where x.company_id = p_company) then
      raise exception 'There is no amount for that day. Choose the day of the amount that you want to take away.' using errcode = '22023';
    end if;
    if v_pence is distinct from v_was then
      -- the months after that day start from it
      if exists (select 1 from private.fin_cash_places(p_org, p_company) l where private.fin_month_locked(p_org, l.location_id, t.on_day, date '9999-12-01')) then
        raise exception 'This would change the money held of a month that is closed. Reopen the month first.' using errcode = '22023';
      end if;
      if v_pence is null then
        delete from private.fin_company_tips x where x.company_id = p_company and x.on_day = t.on_day;
      else
        insert into private.fin_company_tips (company_id, on_day, organisation_id, pence, entered_by) values (p_company, t.on_day, p_org, v_pence, (select auth.uid()))
        on conflict (company_id, on_day) do update set pence = excluded.pence, entered_by = excluded.entered_by, updated_at = now();
      end if;
      perform private.fin_audit_day(p_org, case when v_pence is null then 'delete' when v_was is null then 'insert' else 'update' end, 'fin_company_tips', p_company, t.on_day, array['tips']);
    end if;
    p := p - array['tips_owed_pence', 'tips_on'];
    if p = '{}' then return; end if;
  end if;$b$),
    ('public.fin_save_cash_settings(uuid, uuid, jsonb)', $a$sales_from = n.sales_from, tips_owed_pence = n.tips_owed_pence, tips_on = n.tips_on, updated_by$a$, $b$sales_from = n.sales_from, updated_by$b$),
    -- pay, also of a bill that was voided since
    ('public.fin_day(uuid, uuid, date)', $a$else jsonb_build_object('bill_id', b.id) end order by w.n)$a$, $b$else jsonb_build_object('bill_id', case when b.voided_at is null then b.id end) end order by w.n)$b$),
    ('public.fin_day(uuid, uuid, date)', $a$left join private.fin_bills b on b.id = y.bill_id and b.voided_at is null)) order by e.n)$a$, $b$left join private.fin_bills b on b.id = y.bill_id)) order by e.n)$b$),
    ('public.fin_bill_paid_out(uuid, uuid, jsonb)', $a$  if private.fin_line_figure(p ->> 'line') = 'wages' then$a$, $b$  -- it was somebody's pay: only a person who may see pay can say that it is something else
  if private.fin_line_figure(p ->> 'line') = 'wages' or not coalesce(private.fin_sees_pay(p_org), false) and exists (select 1 from private.fin_bills b where b.id = o.bill_id and private.fin_line_figure(b.line) = 'wages') then$b$),
    -- counted again: a line that was pay stays pay
    ('public.fin_hand_in_count(uuid, uuid, date, uuid, jsonb)', $a$    insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence)
    select p_org, v_till.location_id, v_id, btrim(e ->> 'what'), (e ->> 'pence')::bigint from jsonb_array_elements(v_paid) e;$a$, $b$    insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence, bill_id)
    select p_org, v_till.location_id, v_id, btrim(e ->> 'what'), (e ->> 'pence')::bigint,
      (select b.id from private.fin_paid_out o join private.fin_bills b on b.id = o.bill_id and b.voided_at is not null
       where o.count_id = v_old.id and private.fin_line_figure(b.line) = 'wages' and lower(o.what) = lower(btrim(e ->> 'what')) order by b.voided_at desc, b.id limit 1)
    from jsonb_array_elements(v_paid) e;$b$)
  ) v(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once: %', r.fn, left(r.old_text, 80);
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
