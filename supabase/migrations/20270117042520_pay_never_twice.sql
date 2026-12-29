-- Taventra Hub · A payroll file that would pay somebody twice has to be confirmed (review of HR pay, 29/12/2026).
--
--  * Making a file again, after the one in use was downloaded, asks what taking it back already asked: nobody was paid from it.
--  * A file over people and days of another file in use was made, and only then marked in the list. Now it is refused until somebody confirms.
--    Two files of two different properties are no such pair: each has the hours of its own property, and the rest is in one of them (20270117042510).
--  * A timesheet opened again between the checks and the rows no longer drops its hours without a word.
-- Previous pay_make_run, pay_runs: 20270117040100. Test: supabase/tests/pay_review_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay-review.sql.

create function private.pay_same_days(p_org uuid, p_from date, p_to date, p_scope text, p_members uuid[], p_not uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.pay_runs o where o.organisation_id = p_org and o.state = 'made' and o.id is distinct from p_not
                 and o.from_on <= p_to and o.to_on >= p_from and o.members && p_members
                 and not (o.scope like 'loc:%' and p_scope like 'loc:%' and o.scope <> p_scope));
$$;

-- For the page, before anything is made: would a file of this period need that confirmation?
create function public.pay_file_overlap(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_scope text;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  v_scope := private.pay_scope(p_org, p_location);
  return private.pay_same_days(p_org, p_from, p_to, v_scope, array(select private.rls_hr_people('pay.manage')),
    (select x.id from private.pay_runs x where x.organisation_id = p_org and x.from_on = p_from and x.to_on = p_to and x.scope = v_scope and x.state = 'made'));
end;
$$;

drop function public.pay_make_run(uuid, date, date, uuid, uuid);
-- p_seen: the live file of this period on the page, or null. Two people at once make one file: the second gets the first one's.
-- p_sure: the person says that nobody is paid twice. Needed when the file in use was downloaded, or another one has the same people and days.
create function public.pay_make_run(p_org uuid, p_from date, p_to date, p_location uuid, p_seen uuid, p_sure boolean default false)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_scope text; r private.pay_runs; v_rows jsonb; v_members uuid[]; v_id uuid; v_items jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance')
     or p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'You cannot make a payroll file.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  v_scope := private.pay_scope(p_org, p_location);
  perform private.pay_lock(p_org);
  select * into r from private.pay_runs x where x.organisation_id = p_org and x.from_on = p_from and x.to_on = p_to and x.scope = v_scope and x.state = 'made';
  if r.id is distinct from p_seen then
    -- somebody pressed at the same moment: their file is the answer
    if r.id is not null and r.replaces_id is not distinct from p_seen and r.made_at > now() - interval '2 minutes' and private.pay_run_reach(r) then return r.id; end if;
    raise exception 'Somebody else made or took back this payroll file in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  if r.id is not null and not private.pay_run_reach(r) then
    raise exception 'The payroll file of this period has people you do not cover. Somebody with every property has to make it again.' using errcode = 'P0001';
  end if;
  if r.downloaded_at is not null and not coalesce(p_sure, false) then
    raise exception 'The file in use was downloaded. Confirm that nobody was paid from it.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payroll_checks(p_org, p_from, p_to, p_location) c where c.severity = 'block') then
    raise exception 'Something still has to be put right before the payroll file can be made. Look at the checks.' using errcode = 'P0001';
  end if;

  -- what was in the file before, and what is agreed and in no file
  select coalesce(jsonb_agg(to_jsonb(d)), '[]') into v_items from (
    select e.source, e.source_id, e.membership_id, e.pence from private.pay_extras_due(p_org, 'infinity', null) e
     where r.id is not null and exists (select 1 from private.pay_run_items i where i.run_id = r.id and i.live and i.source = e.source and i.source_id = e.source_id)
    union
    select e.source, e.source_id, e.membership_id, e.pence from private.pay_extras_due(p_org, p_to, p_location) e
     where e.membership_id in (select private.rls_hr_people('pay.manage')) and not private.pay_in_file(e.source, e.source_id)) d;
  if r.id is not null and (select count(*) from private.pay_run_items i where i.run_id = r.id and i.live)
       > (select count(*) from jsonb_array_elements(v_items) x join private.pay_run_items i on i.run_id = r.id and i.live and i.source = x ->> 'source' and i.source_id = (x ->> 'source_id')::uuid) then
    raise exception 'A bonus or tips share of the last file could not be found, so no new file was made.' using errcode = 'P0001';
  end if;

  with e as (select to_jsonb(x) as j, x.membership_id as mid from public.payroll_export(p_org, p_from, p_to, p_location) x),
  b as (select (x ->> 'membership_id')::uuid as mid, coalesce(sum((x ->> 'pence')::bigint) filter (where x ->> 'source' = 'bonus'), 0) as bonus,
               coalesce(sum((x ->> 'pence')::bigint) filter (where x ->> 'source' = 'tips'), 0) as tips
        from jsonb_array_elements(v_items) x group by 1),
  -- somebody with a bonus or tips and no hours in the period, a leaver for example
  more as (
    select b.mid, jsonb_build_object('membership_id', m.id, 'full_name', coalesce(p.full_name, ''), 'payroll_id', sp.payroll_id, 'pay_type', rt.pay_type,
      'paid_minutes', 0, 'unapproved_entries', 0, 'rate_pence', case when rt.pay_type = 'hourly' then rt.amount_pence end, 'gross_pence', 0, 'rota_minutes', 0,
      'contracted_hours', null, 'leave_minutes', 0, 'leave_pence', 0, 'training_minutes', 0, 'training_pence', 0, 'holiday_basis', private.holiday_basis(m.id, p_to),
      'rolled_up_pence', 0, 'sick_days', 0, 'ssp_days', 0, 'ssp_estimate_pence', null, 'ssp_notes', '[]'::jsonb, 'salary_period_pence', 0,
      'holiday_rate_pence', null, 'holiday_weeks', null, 'holiday_pence', 0) as j
    from b join public.memberships m on m.id = b.mid left join public.profiles p on p.id = m.user_id left join private.staff_personal sp on sp.membership_id = m.id
    left join lateral private.rate_on(m.id, p_to) rt on true
    where not exists (select 1 from e where e.mid = b.mid)
  ), a as (
    select z.mid, z.j || jsonb_build_object('bonus_pence', coalesce(b.bonus, 0), 'tips_pence', coalesce(b.tips, 0)) as j
    from (select e.j, e.mid from e union all select more.j, more.mid from more) z left join b on b.mid = z.mid
  )
  select jsonb_agg(a.j order by a.j ->> 'full_name', a.mid), array_agg(a.mid) into v_rows, v_members from a;
  if v_rows is null then raise exception 'There is nothing to pay in this period.' using errcode = 'P0001'; end if;
  -- a timesheet was opened again between the checks and the rows: its hours are not in them
  if exists (select 1 from jsonb_array_elements(v_rows) x where (x ->> 'unapproved_entries')::int > 0) then
    raise exception 'Something still has to be put right before the payroll file can be made. Look at the checks.' using errcode = 'P0001';
  end if;
  if not coalesce(p_sure, false) and private.pay_same_days(p_org, p_from, p_to, v_scope, v_members, r.id) then
    raise exception 'Another payroll file in use has some of the same people and days. Confirm that nobody is paid twice.' using errcode = 'P0001';
  end if;
  if (select coalesce(sum((x ->> 'bonus_pence')::bigint + (x ->> 'tips_pence')::bigint), 0) from jsonb_array_elements(v_rows) x)
     <> (select coalesce(sum((x ->> 'pence')::bigint), 0) from jsonb_array_elements(v_items) x) then
    raise exception 'The bonuses and tips do not add up, so no file was made.' using errcode = 'P0001';
  end if;

  if r.id is not null then
    update private.pay_runs set state = 'replaced', closed_at = now(), closed_by = (select auth.uid()) where id = r.id;
    update private.pay_run_items set live = false where run_id = r.id;
  end if;
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members, made_by, replaces_id)
  values (p_org, p_from, p_to, p_location, v_scope, v_rows, v_members, (select auth.uid()), r.id) returning id into v_id;
  insert into private.pay_run_items (organisation_id, run_id, source, source_id, pence)
  select p_org, v_id, x ->> 'source', (x ->> 'source_id')::uuid, (x ->> 'pence')::bigint from jsonb_array_elements(v_items) x;
  perform private.hr_log(p_org, null, 'make_pay_run', jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location, 'run_id', v_id));
  return v_id;
end;
$$;

create or replace function public.pay_runs(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_scope text := private.pay_scope(p_org, null);
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') then raise exception 'You cannot see payroll files.' using errcode = '42501'; end if;
  return (
    with seen as materialized (
      select r.id, r.from_on, r.to_on, r.location_id, r.scope, r.members, r.made_by, r.made_at, r.state, r.closed_at, r.downloaded_at
      from private.pay_runs r where r.organisation_id = p_org
        and (private.has_permission(p_org, 'locations.access_all') or r.members <@ (select coalesce(array_agg(x), '{}') from private.rls_hr_people('pay.manage') x))
      order by r.made_at desc limit 200)
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'from', s.from_on, 'to', s.to_on, 'location_id', s.location_id, 'location', l.name,
        'mine', s.scope like 'mine:%', 'yours', s.location_id is not null or s.scope = v_scope, 'state', s.state, 'people', cardinality(s.members), 'made_at', s.made_at,
        'made_by', private.person_name(p.preferred_name, p.full_name), 'closed_at', s.closed_at, 'downloaded_at', s.downloaded_at,
        'bonus_pence', (select coalesce(sum(i.pence), 0) from private.pay_run_items i where i.run_id = s.id and i.source = 'bonus'),
        'tips_pence', (select coalesce(sum(i.pence), 0) from private.pay_run_items i where i.run_id = s.id and i.source = 'tips'),
        -- somebody would be paid twice for the same days
        'overlaps', s.state = 'made' and private.pay_same_days(p_org, s.from_on, s.to_on, s.scope, s.members, s.id))
      order by s.made_at desc, s.id), '[]'::jsonb)
    from seen s left join public.locations l on l.id = s.location_id left join public.profiles p on p.id = s.made_by);
end;
$$;

revoke all on function private.pay_same_days(uuid, date, date, text, uuid[], uuid) from public, anon, authenticated;
revoke all on function public.pay_file_overlap(uuid, date, date, uuid), public.pay_make_run(uuid, date, date, uuid, uuid, boolean) from public, anon;
grant execute on function public.pay_file_overlap(uuid, date, date, uuid), public.pay_make_run(uuid, date, date, uuid, uuid, boolean) to authenticated;
