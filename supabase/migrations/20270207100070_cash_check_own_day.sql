-- Taventra Hub · The low-cash check counts 60 days from the day at the business, as the rest of the function does, not from the day of the server.
-- Roll back: docs/rollback/2027-02-07-cash-check-own-day.sql
CREATE OR REPLACE FUNCTION private.fin_cash_check()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    where x.archived_at is null and private.module_enabled(x.organisation_id, 'finance') and b.on_day > private.org_today(x.organisation_id) - 60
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
            || case when c.several then c.name || '. ' else '' end || 'Open it to see what goes out in that week.' || coalesce((select ' It counts the money held in ' || string_agg(initcap(m.module), ' and ' order by m.module) || ', which is not connected.'
                 from private.fin_cash_held(c.org, c.id) h cross join unnest(h.off) m(module) where exists (select 1 from private.fin_cash_settings s where s.company_id = c.id and s.lowest_pence is not null)), ''), '/finance/cash-flow?company=' || c.id) from private.fin_cash_people(c.org) p;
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
$function$
;
