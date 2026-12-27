-- Taventra Hub · Finance Part 3, 4/8: the days and their month.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 4.
--
--  * Events and Spa are rounded for each event and each treatment, as a day shows them, so that closed days add up to their month. A closed month keeps its rows; if it
--    was worked out the old way, it can say that a record changed when only a penny of rounding did.
--  * Closing a month: a day that changed after it was signed stops it. Days that nobody closed are named and asked about, like days without takings. Neither is asked of a
--    property that does not use daily close, or of a month that comes from uploaded accounts.
--  * People who may sign are told that a day is ready: once for each day on one date, with no amount, and not those who counted or handed it in.

alter table private.fin_months add column open_days date[];
alter table private.fin_days add column told_on date;

create or replace function private.fin_booked_sales(p_org uuid, p_location uuid, p_month date, p_owner text)
returns table (pence numeric, status text, source text)
language sql stable security definer set search_path = '' as $$
  select case when not x.bad and x.known then x.net end,
    case when x.bad or not x.known then 'missing' when x.guess or x.late then 'estimate' else 'ok' end,
    case when x.late then p_owner || '_not_completed' else p_owner end
  from (select sum(i.net) filter (where i.billed is not null) as net, bool_or(i.done and i.billed is null) as bad,
               bool_or(i.billed is not null) as known, bool_or(i.billed = 'estimate') as guess, bool_or(not i.done) as late, count(*) as n
        from private.fin_booked_items(p_org, p_location, date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month - 1 day')::date, p_owner) i
        -- a day shows what ended an hour ago; the month waits a day for somebody to say that it took place
        where i.settled) x
  where x.n > 0;
$$;

-- "13/11/2026, 14/11/2026 and 3 more"
create function private.fin_day_list(p_days date[])
returns text
language sql immutable set search_path = '' as $$
  select string_agg(to_char(x.d, 'DD/MM/YYYY'), ', ' order by x.d) filter (where x.n <= 10) || case when count(*) > 10 then format(' and %s more', count(*) - 10) else '' end
  from (select u.d, row_number() over (order by u.d) as n from unnest(p_days) u(d)) x;
$$;

-- What a month still needs from the daily close: days nobody closed, up to yesterday, and closed days that no longer say what was signed. Empty without daily close.
create function private.fin_days_left(p_org uuid, p_location uuid, p_month date)
returns table (open date[], changed date[])
language sql stable security definer set search_path = '' as $$
  with t as (
    select greatest(date_trunc('month', p_month)::date, s.from_day) as a, least((date_trunc('month', p_month) + interval '1 month - 1 day')::date, private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at) - 1) as b
    from private.fin_close_settings s where s.location_id = p_location and s.organisation_id = p_org and s.from_day is not null
  )
  select array(select g::date from t cross join generate_series(t.a, t.b, interval '1 day') g
               where not private.fin_day_signed(p_location, g::date) and not exists (select 1 from private.fin_closed_days c where c.location_id = p_location and c.day = g::date) order by 1),
         array(select distinct c.day from t cross join lateral private.fin_days_changed(p_org, p_location, t.a, t.b) c order by 1);
$$;

-- For To do and Close the month: each property with daily close that this person covers. The days to sign are of any month; "mine": this person may sign it.
create function public.fin_close_left(p_org uuid, p_month date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_sign boolean;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_check_day(p_month);
  v_sign := coalesce(private.fin_can(p_org, 'finance.close_day'), false);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'open', to_jsonb(x.open), 'changed', to_jsonb(x.changed), 'confirmed', coalesce(cardinality(m.open_days), 0), 'not_banked_pence', private.fin_not_banked(p_org, l.id),
      'to_sign', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'mine', v_sign and (not s.second_person or private.fin_day_part(l.id, d.day, (select auth.uid())) is null)) order by d.day), '[]')
                  from private.fin_days d where d.location_id = l.id and d.status = 'handed_in')) order by l.name, l.id), '[]')
    from public.locations l join private.fin_close_settings s on s.location_id = l.id and s.from_day is not null
    left join private.fin_latest_months(p_org) m on m.location_id = l.id and m.month = date_trunc('month', p_month)::date and m.status = 'locked'
    cross join lateral (select case when m.id is null then y.open else '{}' end as open, case when m.id is null then y.changed else '{}' end as changed from private.fin_days_left(p_org, l.id, p_month) y) x
    where l.organisation_id = p_org and l.archived_at is null and l.id in (select private.fin_locations(p_org)));
end;
$$;

drop function public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text);
create function public.fin_set_month_status(p_org uuid, p_location uuid, p_month date, p_status text, p_reason text, p_confirm_missing_days boolean DEFAULT false, p_hidden text default null, p_confirm_open_days boolean default false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  o private.fin_months;
  v_from text;
  v_missing text;
  v_rows jsonb; v_counts jsonb; v_typed integer; v_accounts integer; v_pension integer; v_same boolean := false;
  v_days date[]; v_open date[]; v_changed date[];
  v_id uuid; v_says text;
  v_reason constant text := nullif(btrim(p_reason), '');
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if m0 is null or p_status is null or p_status not in ('open', 'provisional', 'locked') then
    raise exception 'Choose a month, and open, provisional or closed.' using errcode = '22023';
  end if;
  perform private.fin_check_months(p_org, m0, m0, 1);
  -- always in this order: working months out, then saving
  perform pg_advisory_xact_lock(private.fin_refresh_key(p_org));
  perform private.fin_lock(p_org);
  select * into o from private.fin_latest_months(p_org) m where m.location_id is not distinct from p_location and m.month = m0;
  v_from := coalesce(o.status, 'open');
  if exists (select 1 from private.fin_releases r join private.fin_months m on m.id = r.month_id where m.organisation_id = p_org and m.location_id is not distinct from p_location and m.month = m0)
     and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'The wage totals of this month were decided. Only somebody who can see pay can reopen or close it.' using errcode = '42501';
  end if;
  if v_from = p_status then raise exception 'The month already has this status.' using errcode = '22023'; end if;
  if v_from = 'locked' then
    perform private.require_finance(p_org, 'finance.manage', p_location);
    if v_reason is null then raise exception 'Say why the month is reopened.' using errcode = '22023'; end if;
  end if;
  if char_length(v_reason) < 2 then raise exception 'Give a reason of at least 2 letters.' using errcode = '22023'; end if;
  if char_length(v_reason) > 300 then raise exception 'The reason can have up to 300 letters.' using errcode = '22023'; end if;
  if p_status = 'locked' then
    if m0 >= date_trunc('month', private.org_today(p_org)) then
      raise exception 'A month can be closed once it has ended.' using errcode = '22023';
    end if;
    -- again when hours or pay were changed at that moment: everything that is kept comes from one statement
    for i in 1..3 loop
      perform private.fin_work_out_month(p_org, p_location, m0);
      select string_agg(distinct r.line, ', ') into v_missing from private.fin_rows_of(p_org, p_location, m0) r where r.status in ('choose_source', 'missing', 'not_connected') or r.line = 'accounts_not_matched';
      if v_missing is not null then
        raise exception 'This month cannot be closed yet: some figures are missing, not connected or need a choice.' using errcode = '22023', detail = v_missing;
      end if;
      if p_location is not null and not private.fin_has_accounts(p_org, p_location, m0) then
        v_days := nullif(array(select d.day from private.fin_days_without_takings(p_org, p_location, m0) d), '{}');
        if v_days is not null and not coalesce(p_confirm_missing_days, false) then
          raise exception 'Some days have no takings for sales that are usually made on them. Add them, mark the days as closed, or confirm that the month is right without them.'
            using errcode = '22023', detail = array_to_string(v_days, ', ');
        end if;
        -- the daily close: a day that changed after it was signed stops the month, and days that nobody closed are asked about
        select nullif(x.changed, '{}'), nullif(x.open, '{}') into v_changed, v_open from private.fin_days_left(p_org, p_location, m0) x;
        if v_changed is not null then
          raise exception 'Sales changed after these days were closed: %. Open each day again, look at it and close it.', private.fin_day_list(v_changed) using errcode = '22023';
        end if;
        if v_open is not null and not coalesce(p_confirm_open_days, false) then
          raise exception 'These days are not closed: %. Close them, mark them as days when the property was closed, or confirm that the month is right without them.', private.fin_day_list(v_open) using errcode = '22023';
        end if;
      end if;
      select k.k, private.fin_clock_same(p_org, p_location, m0, k.k), case when p_location is not null then private.fin_count_month(p_org, p_location, m0) end,
        private.fin_typed_people(p_org, p_location, m0), private.fin_account_people(p_org, p_location, m0), (private.fin_settings_of(p_org)).pension_bp
      into v_rows, v_same, v_counts, v_typed, v_accounts, v_pension from (select coalesce(jsonb_agg(to_jsonb(r)), '[]') as k from private.fin_rows_of(p_org, p_location, m0) r offset 0) k;
      exit when v_same;
    end loop;
    if not v_same then raise lock_not_available; end if;
  end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, typed_people, account_people, pension_bp, counts, missing_days, open_days, closed_by, reason)
  values (p_org, p_location, m0, coalesce(o.version, 0) + 1, p_status, v_rows, v_typed, v_accounts, v_pension, v_counts, v_days, v_open,
          (select auth.uid()), v_reason) returning id into v_id;
  if p_status = 'locked' and private.fin_sees_pay(p_org) then
    v_says := private.fin_release(v_id);
    if v_says is null then raise lock_not_available; end if;
    perform private.fin_accept_hidden(v_says, p_hidden);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['status'] || case when v_days is not null then array['missing_days'] else '{}' end || case when v_open is not null then array['open_days'] else '{}' end);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$$;

-- As before, and with the amount expected where the business chose to show it while somebody counts.
create or replace FUNCTION public.fin_my_tills(p_org uuid, p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
as $$
declare
  v_today date;
  v_day date;
begin
  perform private.require_count_till(p_org, null);
  v_today := private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at);
  v_day := least(coalesce(p_day, v_today), v_today);
  return jsonb_build_object('today', v_today, 'day', v_day, 'properties', coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name,
      'closed', private.fin_day_signed(l.id, v_day) or private.fin_month_locked(p_org, l.id, v_day, v_day),
      'tills', (
        select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'float_pence', t.float_pence, 'counted', c.id is not null,
          'mine', case when c.counted_by = (select auth.uid()) then jsonb_build_object(
            'notes', c.notes, 'coins_pence', c.coins_pence, 'counted_pence', c.counted_pence, 'float_pence', c.float_pence, 'card_pence', c.card_pence,
            'reason', c.reason, 'handed_in_at', c.handed_in_at,
            'paid_out', coalesce((select jsonb_agg(jsonb_build_object('what', o.what, 'pence', o.pence) order by o.what, o.id) from private.fin_paid_out o where o.count_id = c.id), '[]')) end)
          -- only where the business chose to show it, and once the report is typed
          || case when s.hide_report is false and h.pence is not null then jsonb_build_object('expected_pence', h.pence + t.float_pence) else '{}' end
          order by t.created_at, t.id)
        from private.fin_tills t left join private.fin_counts_of(l.id, v_day, v_day) c on c.till_id = t.id
        left join private.fin_close_settings s on s.location_id = l.id
        left join lateral (select max(y.reported_pence) as pence from private.fin_day_payments y where y.location_id = l.id and y.day = v_day and y.till_id = t.id and y.kind = 'cash') h on true
        where t.location_id = l.id and t.archived_at is null)) order by l.name, l.id)
    from public.locations l
    where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id) and private.fin_closes_days(l.id, v_day)
      and exists (select 1 from private.fin_tills t where t.location_id = l.id and t.archived_at is null)), '[]'));
end;
$$;

-- Who may sign a day at a property: finance.view and finance.close_day, and the whole of that property.
create function private.fin_sign_people(p_org uuid, p_location uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.memberships m
  where m.organisation_id = p_org and m.status = 'active' and m.user_id is not null
    and not exists (select 1 from unnest(array['finance.view', 'finance.close_day']) k where not exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = k))
    and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
         or exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.location_id = p_location
                    and (a.department_id is null or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all'))));
$$;

create function private.fin_tell_day_ready()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- once for this day on one date, however often it is sent back and handed in again
  update private.fin_days d set told_on = private.org_today(d.organisation_id) where d.id = new.id and d.told_on is distinct from private.org_today(d.organisation_id);
  if not found then return null; end if;
  perform private.notify(new.organisation_id, u.id, 'finance.day_ready', to_char(new.day, 'FMDay DD/MM/YYYY') || ' is ready to sign', (select l.name from public.locations l where l.id = new.location_id),
                         '/finance/daily-close/' || new.location_id || '/' || new.day)
  from private.fin_sign_people(new.organisation_id, new.location_id) u(id)
  where u.id is distinct from new.submitted_by
    and not ((private.fin_close_settings_of(new.organisation_id, new.location_id)).second_person and exists (select 1 from private.fin_till_counts c where c.location_id = new.location_id and c.day = new.day and c.counted_by = u.id));
  return null;
end;
$$;
create trigger fin_days_ready after insert or update of status on private.fin_days for each row when (new.status = 'handed_in') execute function private.fin_tell_day_ready();

-- Months that are open and have treatments or events are worked out again with the new rounding. Closed months are left as they are.
do $do$
declare x record;
begin
  for x in select r.organisation_id, r.location_id, r.month from private.fin_month_runs r
           where r.location_id is not null and not exists (select 1 from private.fin_latest_months(r.organisation_id) m where m.location_id = r.location_id and m.month = r.month and m.status = 'locked')
             and (exists (select 1 from public.spa_appointments a where a.location_id = r.location_id and a.organisation_id = r.organisation_id) or exists (select 1 from public.ev_events e where e.location_id = r.location_id and e.organisation_id = r.organisation_id)) loop
    perform private.fin_mark_stale(x.organisation_id, false, x.location_id, x.month, x.month);
  end loop;
end $do$;

revoke all on function private.fin_day_list(date[]), private.fin_days_left(uuid, uuid, date), private.fin_sign_people(uuid, uuid), private.fin_tell_day_ready() from public, anon, authenticated;
revoke all on function public.fin_close_left(uuid, date), public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text, boolean) from public, anon;
grant execute on function public.fin_close_left(uuid, date), public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text, boolean) to authenticated;
