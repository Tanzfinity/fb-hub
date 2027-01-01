-- Taventra Hub · Reports reach back to the first day (owner, 01/01/2027: a business sees its figures for as long as it uses Taventra Hub).
-- Six reports refused a period of more than ten years, so "Since the start" stopped working after ten years. Rota, hours and food safety left out a property that was
-- closed since, also for the years when it was open. The list of posts went back one year.
-- Roll back: docs/rollback/2027-02-06-old-years-in-reports.sql
do $p$
declare
  f text; d text; was text;
begin
  foreach f in array array['report_audits', 'report_event_enquiries', 'report_events', 'report_food_safety', 'report_labour', 'report_stock', 'report_operations'] loop
    d := pg_get_functiondef(('public.' || f || '(uuid,date,date,uuid)')::regprocedure);
    was := 'p_to - p_from > 3660';
    if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'public.% has changed: read it again.', f; end if;
    d := replace(replace(d, was, 'p_to - p_from > 36600'), 'Choose a period of up to ten years.', 'Choose a period of up to a hundred years.');
    if f in ('report_labour', 'report_food_safety') then
      was := 'l.organisation_id = p_org and l.archived_at is null';
      if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'public.% has changed: read it again.', f; end if;
      d := replace(d, was, 'l.organisation_id = p_org and (l.archived_at is null or (l.archived_at at time zone v_tz)::date > p_from)');
    end if;
    execute d;
  end loop;

  -- Rota and hours over many years: the days are asked as times, so that the indexes help.
  d := pg_get_functiondef('public.report_labour(uuid,date,date,uuid)'::regprocedure);
  foreach f in array array['s.starts_at', 'te.clock_in_at'] loop
    was := '(' || f || ' at time zone v_tz)::date between p_from and p_to';
    if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'public.report_labour has changed: read it again.'; end if;
    d := replace(d, was, f || ' >= (p_from::timestamp at time zone v_tz) and ' || f || ' < ((p_to + 1)::timestamp at time zone v_tz)');
  end loop;
  execute d;

  d := pg_get_functiondef('public.fs_cleaning_schedule(uuid,date,date)'::regprocedure);
  was := 'p_to - 3660';
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'public.fs_cleaning_schedule has changed: read it again.'; end if;
  execute replace(d, was, 'p_to - 36600');

  d := pg_get_functiondef('public.hr_headcount(uuid,date)'::regprocedure);
  was := 'v_today - 366)';
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'public.hr_headcount has changed: read it again.'; end if;
  execute replace(d, was, $q$least(v_today - 366, (select o.created_at::date from public.organisations o where o.id = p_org)))$q$);
end $p$;

-- Breaks were looked up for every clock-in, each time under the access rules: five seconds for twenty years. They are added up once here, and the report joins them to the
-- clock-ins the caller may see, so nobody learns of a break whose clock-in they can't see.
create function private.break_totals(p_org uuid, p_from timestamptz, p_to timestamptz) returns table (entry_id uuid, minutes numeric)
language plpgsql stable security definer set search_path = '' set jit = off as $$
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then return; end if;
  -- plpgsql, so that it is planned for the days asked: a month reads a month
  return query
    select tb.entry_id, sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60))
    from public.time_entries te join public.time_breaks tb on tb.entry_id = te.id
    where te.organisation_id = p_org and te.clock_in_at >= p_from and te.clock_in_at < p_to and tb.ended_at is not null
    group by tb.entry_id;
end $$;
revoke all on function private.break_totals(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function private.break_totals(uuid, timestamptz, timestamptz) to authenticated;
do $p$
declare
  d text := pg_get_functiondef('public.report_labour(uuid,date,date,uuid)'::regprocedure); r record;
begin
  for r in select * from (values
    ($q$(select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)
                      from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null)$q$, 'bt.minutes, 0'),
    ('left join public.shifts sh on sh.id = te.shift_id', $q$left join public.shifts sh on sh.id = te.shift_id
      left join private.break_totals(p_org, p_from::timestamp at time zone v_tz, (p_to + 1)::timestamp at time zone v_tz) bt on bt.entry_id = te.id$q$)) x(was, now)
  loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'public.report_labour has changed: read it again.'; end if;
    d := replace(d, r.was, r.now);
  end loop;
  execute d;
end $p$;
