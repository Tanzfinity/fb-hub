-- Taventra Hub · Finance Part 2 (8/9): "Cash may go below your minimum" (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 8.
--  * Once a night, for every company with a balance that is no older than 14 days: the first week with a day below its minimum, guests' money left out,
--    as the page counts it. Without a minimum: below £0, or below the overdrafts.
--  * Told once for a week, and again only when the first low week comes earlier, or when a low week comes back after the forecast had recovered.
--  * A balance older than a week: "Enter your bank balance", once a week at most, and no longer after eight weeks.
--  * To people who may open the cash flow: finance.cash, the whole business and access to pay. Never an amount in the text, and nothing in the title.
--  * One business that fails doesn't stop the others.
-- One new scheduled job, 56 4 * * * (UTC): a minute that no other job uses.
-- Tests: supabase/tests/fin_cash_alerts_test.sql

create table private.fin_cash_alerts (
  company_id uuid primary key,
  organisation_id uuid not null,
  low_week date,                            -- the low week that people know about; null once the forecast has recovered
  told date[] not null default '{}',        -- every week that was told
  asked_on date,                            -- when a new balance was last asked for
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_cash_alerts_company_idx on private.fin_cash_alerts (company_id, organisation_id);
create index fin_cash_alerts_org_idx on private.fin_cash_alerts (organisation_id);
alter table private.fin_cash_alerts enable row level security;
revoke all on private.fin_cash_alerts from public, anon, authenticated;

create function private.fin_cash_people(p_org uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.memberships m
  where m.organisation_id = p_org and m.status = 'active' and m.user_id is not null
    and not exists (select 1 from unnest(array['finance.cash', 'pay.manage']) k where not exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = k))
    and (not private.module_enabled(p_org, 'hr_pay') or private.person_module_ok(p_org, m.user_id, 'hr_pay'))
    and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
         or not exists (
           select 1 from public.locations l where l.organisation_id = p_org and l.archived_at is null
             and not exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.location_id = l.id
                             and (a.department_id is null or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all')))));
$$;

-- The Monday of the first week that ends too low; null: none does, or there is no balance.
create function private.fin_cash_low_week(p_org uuid, p_company uuid)
returns date
language sql stable security definer set search_path = '' as $$
  with b as (select * from private.fin_cash_balance(p_company)),
  q as materialized (select array(select m from private.fin_cash_moves(p_org, p_company) m where m.state not in ('left', 'back', 'unsure')) as moves),
  d as materialized (select x.* from q cross join lateral private.fin_cash_deposits(p_org, p_company) x),
  s as (select (select x.lowest_pence from private.fin_cash_settings x where x.company_id = p_company) as lowest,
               coalesce((select x.tips_owed_pence from private.fin_cash_settings x where x.company_id = p_company), 0) + private.fin_cash_vouchers(p_org, p_company) as others),
  -- what is there today, and every day from today on which something moves: a low day earlier this week is over
  w as (select private.org_today(p_org) as today, date_trunc('week', private.org_today(p_org))::date + 90 as last),
  days as (select w.today - 1 as day from w union select m.on_day from w cross join q cross join lateral unnest(q.moves) m where m.on_day between w.today and w.last)
  select min(date_trunc('week', greatest(x.day, w.today))::date) from b cross join q cross join s cross join w cross join days x
  where b.pence + coalesce((select sum(m.pence) from unnest(q.moves) m where m.on_day <= x.day), 0)
        - case when s.lowest is null then 0 else s.others + greatest(0, coalesce((select sum(d.pence) from d where d.event_day > x.day), 0)
          + coalesce((select sum(m.pence) from unnest(q.moves) m where m.part = 'events' and m.on_day <= x.day and m.event_day > x.day), 0)) end
        < coalesce(s.lowest, -b.overdraft);
$$;

create function private.fin_cash_check()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  v_today date;
  v_monday date;
  v_week date;
  a private.fin_cash_alerts;
begin
  for c in
    select x.id, x.organisation_id as org, b.on_day, count(*) over (partition by x.organisation_id) > 1 as several, x.name
    from private.fin_companies x cross join lateral private.fin_cash_balance(x.id) b
    where x.archived_at is null and private.module_enabled(x.organisation_id, 'finance') and b.on_day > current_date - 60
    order by x.organisation_id, x.id
  loop
    begin
      v_today := private.org_today(c.org); v_monday := date_trunc('week', v_today)::date; v_week := null;
      insert into private.fin_cash_alerts (company_id, organisation_id) values (c.id, c.org) on conflict do nothing;
      select * into a from private.fin_cash_alerts x where x.company_id = c.id for update;
      if c.on_day >= v_today - 14 then
        perform private.fin_ensure(c.org, null, (v_today - interval '4 months')::date, v_today, null);
        v_week := private.fin_cash_low_week(c.org, c.id);
        if v_week is not null and v_week <> all (a.told) and (a.low_week is null or a.low_week < v_monday or v_week < a.low_week) then
          -- the title shows on a locked phone: what it is about is in the text
          perform private.notify(c.org, p, 'finance.cash_low', 'Look at your cash flow',
            format('Cash may go below %s in the week of %s. ', case when exists (select 1 from private.fin_cash_settings s where s.company_id = c.id and s.lowest_pence is not null) then 'your minimum' else 'zero' end, to_char(v_week, 'DD/MM/YYYY'))
            || case when c.several then c.name || '. ' else '' end || 'Open it to see what goes out in that week.', '/finance/cash-flow?company=' || c.id) from private.fin_cash_people(c.org) p;
          a.told := a.told || v_week; a.low_week := v_week;
        elsif v_week is null or a.low_week < v_monday then
          a.low_week := v_week;
        end if;
      end if;
      if c.on_day < v_today - 7 and c.on_day > v_today - 56 and (a.asked_on is null or a.asked_on <= v_today - 7) then
        perform private.notify(c.org, p, 'finance.cash_balance', 'Enter your bank balance', case when c.several then c.name || '. ' else '' end || format('The last one is of %s. The cash flow starts from it.', to_char(c.on_day, 'DD/MM/YYYY')), '/finance/cash-flow?company=' || c.id || '&new=balance')
        from private.fin_cash_people(c.org) p;
        a.asked_on := v_today;
      end if;
      update private.fin_cash_alerts x set low_week = a.low_week, told = array(select w from unnest(a.told) w where w >= v_monday), asked_on = a.asked_on where x.company_id = c.id;
    exception when others then
      raise warning 'fin_cash_check: % %', c.id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function private.fin_cash_people(uuid), private.fin_cash_low_week(uuid, uuid), private.fin_cash_check() from public, anon, authenticated;
select cron.schedule('fin-cash-check', '56 4 * * *', 'select private.fin_cash_check()');
