-- Taventra Hub · Roll back of the owner's decisions of 30/12/2026 (20270118030010 and later).
-- Put the app back to its earlier version first: the screens call functions that this takes away.
-- Run from the top: the last migration comes off first.

-- 20270118030020_salaries_in_file
CREATE OR REPLACE FUNCTION public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS TABLE(membership_id uuid, full_name text, payroll_id text, pay_type text, paid_minutes integer, unapproved_entries integer, rate_pence integer, gross_pence bigint, rota_minutes integer, contracted_hours numeric, leave_minutes integer, leave_pence bigint, training_minutes integer, training_pence bigint, holiday_basis text, rolled_up_pence bigint, sick_days integer, ssp_days integer, ssp_estimate_pence bigint, ssp_notes text[], salary_period_pence bigint, holiday_rate_pence integer, holiday_weeks integer, holiday_pence bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  perform private.hr_log(p_org, null, 'export_payroll',
    jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location));
  return query
  with entries as (
    select te.membership_id,
      (te.clock_in_at at time zone 'Europe/London')::date as work_date,
      te.status,
      coalesce(sh.is_training, false) as tr,
      -- Review C (I5): rolled-up holiday pay as it applied on the day worked.
      (private.rolled_up_on(p_org, (te.clock_in_at at time zone 'Europe/London')::date)
       and private.holiday_basis(te.membership_id, (te.clock_in_at at time zone 'Europe/London')::date) = 'irregular') as rolled,
      greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org
      and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  worked as (
    select e.membership_id,
      max(r.pay_type) as rtype,
      coalesce(sum(e.mins) filter (where e.status = 'approved'), 0)::int as mins,
      count(*) filter (where e.status <> 'approved')::int as unapproved,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and r.pay_type = 'hourly'), 0)::bigint as gross,
      coalesce(sum(e.mins) filter (where e.status = 'approved' and e.tr), 0)::int as tmins,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.tr and r.pay_type = 'hourly'), 0)::bigint as tpence,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.rolled and r.pay_type = 'hourly'), 0)::bigint as rgross
    from entries e
    left join lateral private.rate_on(e.membership_id, e.work_date) r on true
    group by e.membership_id
  ),
  rota as (
    select s.membership_id,
      sum(greatest(0, round(extract(epoch from (s.ends_at - s.starts_at)) / 60)::int - s.break_minutes))::int as mins
    from public.shifts s
    where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
      and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or s.location_id = p_location)
    group by s.membership_id
  ),
  lv as (
    select l.membership_id,
      sum(l.minutes)::int as mins,
      coalesce(sum(round(l.minutes * r.amount_pence * l.multiplier / 60.0))
        filter (where r.pay_type = 'hourly'), 0)::bigint as pence,
      max(r.pay_type) as rtype,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      -- Irregular-hours staff paid by the hour and not on rolled-up holiday pay that day: their
      -- paid leave is priced at the 52-week average (minutes × multiplier).
      coalesce(sum(l.minutes * l.multiplier) filter (where r.pay_type = 'hourly'
        and private.holiday_basis(l.membership_id, l.leave_date) = 'irregular'
        and not private.rolled_up_on(p_org, l.leave_date)), 0) as hmins
    from private.paid_leave_days(p_org, p_from, p_to) l
    left join lateral private.rate_on(l.membership_id, l.leave_date) r on true
    where p_location is null or private.pay_home(l.membership_id) = p_location
    group by l.membership_id
  ),
  sick as (
    select x.membership_id, x.sick_days, x.ssp_days, x.ssp_pence, x.notes
    from private.ssp_estimate(p_org, p_from, p_to) x
    where p_location is null or private.pay_home(x.membership_id) = p_location
  ),
  -- The 52-week rate only for the people with leave to price: the planner ran it for everybody.
  hol as materialized (
    select l.membership_id, h.rate_pence, h.weeks
    from lv l cross join lateral private.holiday_rate(l.membership_id, p_from) h
    where l.hmins > 0
  ),
  people as (
    select w.membership_id from worked w
    union select r.membership_id from rota r
    union select l.membership_id from lv l
    union select k.membership_id from sick k
  )
  select m.id,
    coalesce(p.full_name, '')::text,
    sp.payroll_id,
    coalesce(w.rtype, l.rtype, (select r.pay_type from private.rate_on(m.id, p_to) r)),
    coalesce(w.mins, 0),
    coalesce(w.unapproved, 0),
    coalesce(w.rate, l.rate),
    coalesce(w.gross, 0),
    coalesce(ro.mins, 0),
    rp.contracted_hours,
    coalesce(l.mins, 0),
    coalesce(l.pence, 0),
    coalesce(w.tmins, 0),
    coalesce(w.tpence, 0),
    private.holiday_basis(m.id, p_to),
    round(coalesce(w.rgross, 0) * 0.1207)::bigint,
    coalesce(k.sick_days, 0),
    coalesce(k.ssp_days, 0),
    k.ssp_pence,
    coalesce(k.notes, '{}'::text[]),
    coalesce((select round(r.amount_pence / case st.period when 'weekly' then 52.0 else 12.0 end)::bigint
              from private.rate_on(m.id, p_to) r where r.pay_type = 'salary' and (p_location is null or private.pay_home(m.id) = p_location)), 0),
    case when coalesce(l.hmins, 0) > 0 then round(hr.rate_pence)::int end,
    case when coalesce(l.hmins, 0) > 0 then hr.weeks end,
    case when coalesce(l.hmins, 0) > 0 and hr.rate_pence is not null
         then round(l.hmins * hr.rate_pence / 60.0)::bigint else 0 end
  from people x
  cross join (select coalesce((select s.holiday_pay_period from public.rota_settings s
                               where s.organisation_id = p_org), 'monthly') as period) st
  join public.memberships m on m.id = x.membership_id and m.organisation_id = p_org
  join public.profiles p on p.id = m.user_id
  left join worked w on w.membership_id = m.id
  left join rota ro on ro.membership_id = m.id
  left join lv l on l.membership_id = m.id
  left join sick k on k.membership_id = m.id
  left join public.rota_people rp on rp.membership_id = m.id
  left join private.staff_personal sp on sp.membership_id = m.id
  left join hol hr on hr.membership_id = m.id
  where m.id in (select private.rls_hr_people('pay.manage'))
  order by p.full_name;
end;
$function$;

CREATE OR REPLACE FUNCTION private.pay_file_notes(p_org uuid, p_from date, p_to date, p_location uuid)
 RETURNS TABLE(check_key text, membership_id uuid, day date, n integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with person as materialized (
    select m.id, private.pay_home(m.id) as home, (private.rate_on(m.id, p_from)).pay_type as before, (private.rate_on(m.id, p_to)).pay_type as after,
      -- a start date nobody entered is only the day the person was added to Taventra (as in private.fin_wage_parts_to)
      case when sp.start_date is not null or m.starts_on <> (m.joined_at at time zone 'Europe/London')::date then m.starts_on
           else least(m.starts_on, (select min(pr.effective_from) from private.pay_rates pr where pr.membership_id = m.id)) end as first_day,
      coalesce(m.ends_on, case when m.deleted_at is not null then (m.deleted_at at time zone 'Europe/London')::date
                               when m.status <> 'active' then (m.updated_at at time zone 'Europe/London')::date end) as last_day
    from public.memberships m left join public.staff_profiles sp on sp.membership_id = m.id where m.organisation_id = p_org
  ), here as materialized (
    select w.* from person w where w.first_day <= p_to and coalesce(w.last_day, p_to) >= p_from and (p_location is null or w.home = p_location)
  ), away as materialized (
    select l.membership_id as mid from private.paid_leave_days(p_org, p_from, p_to) l
    union
    select lr.membership_id from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    where lr.organisation_id = p_org and lr.status = 'approved' and lr.starts_on <= p_to and lr.ends_on >= p_from
  )
  select 'salary_missing', h.id, null::date, null::integer from here h
  where h.after = 'salary' and h.id not in (select a.mid from away a)
    and not exists (select 1 from public.time_entries te where te.membership_id = h.id and te.clock_out_at is not null and (p_location is null or te.location_id = p_location)
                    and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to)
    and not exists (select 1 from public.shifts s where s.membership_id = h.id and s.status = 'published' and (p_location is null or s.location_id = p_location)
                    and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to)
  union all
  select 'salary_part', x.id, min(x.day), null from (
    select h.id, h.first_day as day from here h where h.after = 'salary' and h.first_day > p_from
    union all
    select h.id, h.last_day from here h where h.after = 'salary' and h.last_day < p_to
    union all
    select h.id, pr.effective_from from here h join private.pay_rates pr on pr.membership_id = h.id and pr.effective_from > p_from and pr.effective_from <= p_to
    where h.after = 'salary' or h.before = 'salary' or pr.pay_type = 'salary'
    union all
    select h.id, greatest(lr.starts_on, p_from) from here h join public.leave_requests lr on lr.membership_id = h.id and lr.status = 'approved' and lr.start_time is null
      and lr.starts_on <= p_to and lr.ends_on >= p_from join public.leave_types lt on lt.id = lr.leave_type_id and lt.pay_type = 'unpaid'
    where h.after = 'salary') x group by x.id
  union all
  -- payroll_export() gives the salary of one month (28 to 31 days here) or one week, whatever the length of the period
  select 'salary_' || case z.weekly when true then 'week' else 'month' end, h.id, null, p_to - p_from + 1
  from here h cross join (select coalesce((select s.holiday_pay_period from public.rota_settings s where s.organisation_id = p_org) = 'weekly', false) as weekly) z
  where h.after = 'salary' and not case when z.weekly then p_to - p_from = 6 else p_to - p_from between 27 and 30 end
  union all
  select 'other_property', h.id, null, count(*)::integer from here h join public.time_entries te on te.membership_id = h.id
  where p_location is not null and te.location_id is distinct from p_location and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  group by h.id
  union all
  select 'no_property', p.id, null, null from person p
  where p_location is not null and p.home is null and p.first_day <= p_to and coalesce(p.last_day, p_to) >= p_from and (p.after = 'salary' or p.id in (select a.mid from away a));
$function$;

drop function private.pay_salaries(uuid, date, date, uuid);

-- 20270118030010_pay_second_off
CREATE OR REPLACE FUNCTION public.hr_setup(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s private.hr_settings;
  v_all boolean;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then
    raise exception 'You cannot see HR set-up.' using errcode = '42501';
  end if;
  s := private.hr_settings_of(p_org);
  v_all := private.has_permission(p_org, 'locations.access_all');
  return jsonb_build_object(
    'version', s.version,
    'can_edit', v_all,
    'can_switch_approvals', v_all and private.has_permission(p_org, 'hr.approve'),
    'updated_at', s.updated_at,
    'settings', jsonb_build_object(
      -- somebody limited to some properties sees the choices, not the names of people elsewhere
      'report_readers', case when v_all then to_jsonb(s.report_readers) else '[]'::jsonb end,
      'outside_name', s.outside_name, 'outside_phone', s.outside_phone,
      'reports_without_name', s.reports_without_name,
      'dpia', (select coalesce(jsonb_object_agg(e.key, jsonb_build_object('on', e.value -> 'on', 'recorded_at', e.value -> 'recorded_at',
                 'by_name', private.person_name(p.preferred_name, p.full_name))), '{}'::jsonb)
               from jsonb_each(s.dpia) e left join public.profiles p on p.id = (e.value ->> 'by')::uuid),
      'parts', (select jsonb_object_agg(x, x = any (s.parts_on)) from unnest('{cases,accidents,surveys,applicants}'::text[]) x),
      'vacancy_approval', s.vacancy_approval, 'job_page', s.job_page, 'pay_second_person', s.pay_second_person,
      'tips_by', s.tips_by, 'tips_way', s.tips_way, 'one_to_one_every_weeks', s.one_to_one_every_weeks,
      'share_one_to_ones', s.share_one_to_ones, 'service_reminder', s.service_reminder, 'service_reminder_days', s.service_reminder_days,
      'key_figures', s.key_figures, 'thanks_seen_by', s.thanks_seen_by,
      'survey_min_answers', s.survey_min_answers, 'survey_written', s.survey_written, 'help_lines', s.help_lines),
    'speak_up_on', private.hr_part_on(p_org, 'speak_up'),
    -- the chosen readers who still count
    'readers', case when v_all then (select coalesce(jsonb_agg(r), '[]'::jsonb) from private.hr_report_readers(p_org) r) else '[]'::jsonb end,
    -- who can be chosen: people who may handle cases
    'people', case when v_all then (
        select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name))
                                  order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]'::jsonb)
        from public.memberships m
        join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases'
        left join public.profiles p on p.id = m.user_id
        where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null) else '[]'::jsonb end,
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]'::jsonb)
                  from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'retention', (select jsonb_agg(jsonb_build_object('kind', k.kind, 'months', private.hr_keep_months(p_org, k.kind),
                    'starts_as', k.default_months, 'least', k.min_months, 'most', k.max_months, 'by_law', k.law_line is not null)
                    order by k.sort)
                  from private.hr_retention_kinds k));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_save_setup(p_org uuid, p_seen integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_allowed constant text[] := '{report_readers,outside_name,outside_phone,reports_without_name,dpia,parts,vacancy_approval,job_page,pay_second_person,tips_by,tips_way,one_to_one_every_weeks,share_one_to_ones,service_reminder,service_reminder_days,key_figures,thanks_seen_by,survey_min_answers,survey_written,help_lines,retention}';
  c_parts constant text[] := '{cases,accidents,surveys,applicants}';
  c_figures constant text[] := '{checks_on_time,procedures_read,certificates_in_date,issues_on_time,bookings_served,rooms_finished}';
  c_check constant text := 'Please check the details and try again.';
  v_uid constant uuid := (select auth.uid());
  s private.hr_settings;
  o private.hr_settings;
  k text; v jsonb; e record; r record; n integer; v_day date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change HR set-up.' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 60000 then raise exception '%', c_check using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k <> all (c_allowed) then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  insert into private.hr_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.hr_settings where organisation_id = p_org for update;
  if p_seen is distinct from s.version then
    raise exception 'Somebody else changed HR set-up in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  o := s;

  -- yes or no
  foreach k in array '{reports_without_name,vacancy_approval,pay_second_person,share_one_to_ones,service_reminder,survey_written}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;
  -- whole numbers
  foreach k in array '{one_to_one_every_weeks,service_reminder_days,survey_min_answers}'::text[] loop
    if p_payload ? k and not (jsonb_typeof(p_payload -> k) = 'number' and p_payload ->> k ~ '^[0-9]{1,3}$')
       and not (k = 'one_to_one_every_weeks' and jsonb_typeof(p_payload -> k) = 'null') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
  end loop;
  -- words
  foreach k in array '{outside_name,outside_phone,tips_by,tips_way,thanks_seen_by}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) not in ('string', 'null') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  if p_payload ? 'reports_without_name' then s.reports_without_name := (p_payload ->> 'reports_without_name')::boolean; end if;
  if p_payload ? 'vacancy_approval' then s.vacancy_approval := (p_payload ->> 'vacancy_approval')::boolean; end if;
  if p_payload ? 'pay_second_person' then s.pay_second_person := (p_payload ->> 'pay_second_person')::boolean; end if;
  if (o.vacancy_approval and not s.vacancy_approval or o.pay_second_person and not s.pay_second_person)
     and not private.has_permission(p_org, 'hr.approve') then
    raise exception 'Only somebody who may approve can switch an approval off.' using errcode = '42501';
  end if;
  if p_payload ? 'service_reminder' then s.service_reminder := (p_payload ->> 'service_reminder')::boolean; end if;
  if p_payload ? 'share_one_to_ones' then s.share_one_to_ones := (p_payload ->> 'share_one_to_ones')::boolean; end if;
  if p_payload ? 'survey_written' then s.survey_written := (p_payload ->> 'survey_written')::boolean; end if;
  if p_payload ? 'one_to_one_every_weeks' then
    s.one_to_one_every_weeks := (p_payload ->> 'one_to_one_every_weeks')::integer;
    if s.one_to_one_every_weeks not between 1 and 52 then raise exception 'Choose 1 to 52 weeks between one-to-ones.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'service_reminder_days' then
    s.service_reminder_days := (p_payload ->> 'service_reminder_days')::integer;
    if s.service_reminder_days not between 1 and 150 then raise exception 'Choose 1 to 150 days for the six-month reminder.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'survey_min_answers' then
    s.survey_min_answers := (p_payload ->> 'survey_min_answers')::integer;
    if s.survey_min_answers not between 5 and 50 then raise exception 'Survey results need at least 5 answers (50 at most).' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'thanks_seen_by' then
    s.thanks_seen_by := p_payload ->> 'thanks_seen_by';
    if s.thanks_seen_by is null or s.thanks_seen_by not in ('person', 'team') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end if;

  if p_payload ? 'tips_by' then s.tips_by := nullif(p_payload ->> 'tips_by', ''); end if;
  if p_payload ? 'tips_way' then s.tips_way := nullif(p_payload ->> 'tips_way', ''); end if;
  if s.tips_by not in ('we', 'tronc') or s.tips_way not in ('hours', 'equal', 'points') then raise exception '%', c_check using errcode = 'P0001'; end if;
  if s.tips_way is not null and s.tips_by is distinct from 'we' then
    if p_payload ->> 'tips_way' is not null then
      raise exception 'With an independent tronc operator, the operator decides how tips are shared.' using errcode = 'P0001';
    end if;
    s.tips_way := null;
  end if;

  if p_payload ? 'outside_name' then s.outside_name := nullif(btrim(p_payload ->> 'outside_name'), ''); end if;
  if p_payload ? 'outside_phone' then s.outside_phone := nullif(btrim(p_payload ->> 'outside_phone'), ''); end if;
  if num_nonnulls(s.outside_name, s.outside_phone) = 1 or char_length(s.outside_name) not between 2 and 80 or s.outside_phone !~ '^[0-9+() ]{3,30}$' then
    raise exception 'Give the name and the phone number of the person outside the business.' using errcode = 'P0001';
  end if;

  if p_payload ? 'report_readers' then
    v := p_payload -> 'report_readers';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then raise exception '%', c_check using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct m.id), '{}') into s.report_readers
    from jsonb_array_elements_text(v) x
    join public.memberships m on m.id = private.try_uuid(x) and m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases';
    if cardinality(s.report_readers) <> jsonb_array_length(v) then
      raise exception 'Choose people who are allowed to handle cases, each one once.' using errcode = 'P0001';
    end if;
    if cardinality(s.report_readers) = 1 then
      raise exception 'Choose at least two people to receive confidential reports.' using errcode = 'P0001';
    end if;
  end if;

  -- the dates first, then the switches, so both can come together
  if p_payload ? 'dpia' then
    v := p_payload -> 'dpia';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each_text(v) loop
      if e.key <> all (c_parts) then raise exception '%', c_check using errcode = 'P0001'; end if;
      if nullif(e.value, '') is null then
        s.dpia := s.dpia - e.key;
      else
        begin v_day := e.value::date; exception when others then raise exception '%', c_check using errcode = 'P0001'; end;
        if v_day > private.org_today(p_org) or v_day < date '2018-05-25' then
          raise exception 'The date your DPIA was signed can''t be in the future.' using errcode = 'P0001';
        end if;
        if s.dpia -> e.key ->> 'on' is distinct from v_day::text then
          s.dpia := s.dpia || jsonb_build_object(e.key, jsonb_build_object('on', v_day, 'by', v_uid, 'recorded_at', now()));
        end if;
      end if;
    end loop;
  end if;
  if p_payload ? 'parts' then
    v := p_payload -> 'parts';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      if e.key <> all (c_parts) or jsonb_typeof(e.value) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
      s.parts_on := array_remove(s.parts_on, e.key);
      if e.value::boolean then s.parts_on := s.parts_on || e.key; end if;
    end loop;
  end if;
  foreach k in array s.parts_on loop
    if s.dpia -> k ->> 'on' is null then
      raise exception 'Record the date of your DPIA first. This part stays off without it.' using errcode = 'P0001';
    end if;
  end loop;

  if p_payload ? 'job_page' then
    v := p_payload -> 'job_page';
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'on') is distinct from 'boolean'
       or jsonb_typeof(coalesce(v -> 'text', '""')) <> 'string' or char_length(coalesce(v ->> 'text', '')) > 2000
       or jsonb_typeof(coalesce(v -> 'questions', '[]')) <> 'array' or jsonb_typeof(coalesce(v -> 'pictures', '[]')) <> 'array' then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(v -> 'questions', '[]')) > 5 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'questions', '[]')) q
         where jsonb_typeof(q) <> 'string' or char_length(btrim(q #>> '{}')) not between 3 and 200) then
      raise exception 'Up to 5 questions of your own, 3 to 200 characters each.' using errcode = 'P0001';
    end if;
    -- pictures: only files of this business with a made-up name; the store for them comes with the job page
    if jsonb_array_length(coalesce(v -> 'pictures', '[]')) > 6 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'pictures', '[]')) q
         where jsonb_typeof(q) <> 'string' or q #>> '{}' !~ ('^' || p_org || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')) then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if (v ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
      raise exception 'Switch on applicants first, with the date of your DPIA. The job page needs it.' using errcode = 'P0001';
    end if;
    s.job_page := jsonb_build_object('on', v -> 'on', 'text', btrim(coalesce(v ->> 'text', '')), 'pictures', coalesce(v -> 'pictures', '[]'),
      'questions', (select coalesce(jsonb_agg(btrim(q) order by i), '[]') from jsonb_array_elements_text(coalesce(v -> 'questions', '[]')) with ordinality x(q, i)));
  elsif (s.job_page ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
    s.job_page := s.job_page || '{"on": false}';
  end if;

  if p_payload ? 'key_figures' then
    v := p_payload -> 'key_figures';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    s.key_figures := '{}';
    for e in select * from jsonb_each(v) loop
      if jsonb_typeof(e.value) <> 'array' or exists (select 1 from jsonb_array_elements(e.value) f where f #>> '{}' <> all (c_figures))
         or not exists (select 1 from public.job_positions j where j.id = private.try_uuid(e.key) and j.organisation_id = p_org) then
        raise exception '%', c_check using errcode = 'P0001';
      end if;
      if jsonb_array_length(e.value) > 0 then
        s.key_figures := s.key_figures || jsonb_build_object(e.key, (select jsonb_agg(distinct f) from jsonb_array_elements(e.value) f));
      end if;
    end loop;
  end if;

  if p_payload ? 'help_lines' then
    v := p_payload -> 'help_lines';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 10 or exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'object') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if exists (select 1 from jsonb_array_elements(v) x
               where char_length(btrim(coalesce(x ->> 'name', ''))) not between 2 and 80
                  or coalesce(btrim(x ->> 'phone'), '') = '' and coalesce(btrim(x ->> 'web'), '') = ''
                  or coalesce(btrim(x ->> 'phone'), '') !~ '^[0-9+() ]{0,30}$'
                  or coalesce(btrim(x ->> 'web'), '') !~ '^(https://[^[:space:]<>"]+)?$'
                  or char_length(coalesce(x ->> 'web', '')) > 300) then
      raise exception 'Each help line needs a name, and a phone number or a web address that starts with https://' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('name', btrim(x ->> 'name'), 'phone', coalesce(btrim(x ->> 'phone'), ''), 'web', coalesce(btrim(x ->> 'web'), '')) order by i), '[]')
      into s.help_lines from jsonb_array_elements(v) with ordinality y(x, i);
  end if;

  if p_payload ? 'retention' then
    v := p_payload -> 'retention';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      select * into r from private.hr_retention_kinds x where x.kind = e.key;
      if not found or jsonb_typeof(e.value) <> 'number' or e.value #>> '{}' !~ '^[0-9]{1,3}$' then raise exception '%', c_check using errcode = 'P0001'; end if;
      n := (e.value #>> '{}')::integer;
      if n < r.min_months then
        raise exception '% can''t be kept for less than %.%', r.name, private.hr_months_words(r.min_months),
          case when r.law_line is null then '' else ' This follows ' || r.law_line || '.' end using errcode = 'P0001';
      elsif n > r.max_months then
        raise exception '% can''t be kept for longer than %.', r.name, private.hr_months_words(r.max_months) using errcode = 'P0001';
      end if;
      insert into private.hr_retention (organisation_id, kind, months) values (p_org, e.key, n)
      on conflict (organisation_id, kind) do update set months = excluded.months;
    end loop;
  end if;

  s.version := o.version + 1; s.updated_by := v_uid; s.updated_at := now();
  update private.hr_settings x set
    version = s.version, report_readers = s.report_readers, outside_name = s.outside_name, outside_phone = s.outside_phone,
    reports_without_name = s.reports_without_name, dpia = s.dpia, parts_on = s.parts_on, vacancy_approval = s.vacancy_approval,
    job_page = s.job_page, pay_second_person = s.pay_second_person, tips_by = s.tips_by, tips_way = s.tips_way,
    one_to_one_every_weeks = s.one_to_one_every_weeks, share_one_to_ones = s.share_one_to_ones, service_reminder = s.service_reminder, service_reminder_days = s.service_reminder_days,
    key_figures = s.key_figures, thanks_seen_by = s.thanks_seen_by, survey_min_answers = s.survey_min_answers,
    survey_written = s.survey_written, help_lines = s.help_lines, updated_by = s.updated_by, updated_at = s.updated_at
  where x.organisation_id = p_org;
  if o.pay_second_person and not s.pay_second_person or o.vacancy_approval and not s.vacancy_approval then
    perform private.notify(p_org, x.u, 'hr.approval_off', 'An approval step was switched off', 'Open HR set-up to see it. If you did not expect this, ask who changed it.', '/staff/hr-setup')
    from private.members_with_permission(p_org, 'hr.approve') x(u);
  end if;
  -- which choices, never what they were set to
  perform private.hr_log(p_org, null, 'save_setup', jsonb_build_object('changed', (select jsonb_agg(x order by x) from jsonb_object_keys(p_payload) x)));
  return jsonb_build_object('version', s.version);
end;
$function$;

drop function public.hr_answer_second_off(uuid, text);
drop function public.hr_ask_second_off(uuid, boolean);
drop function private.hr_second_off_do(private.hr_second_off, boolean);
drop function private.hr_second_off_people(uuid);
drop table private.hr_second_off;
delete from private.hr_access_log where action = 'ask_second_off';
delete from private.hr_log_actions where action = 'ask_second_off';

