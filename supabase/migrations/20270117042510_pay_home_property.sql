-- Taventra Hub · Payroll of one property: a person is paid once, and what the file can't hold is said (review of HR pay, 29/12/2026).
--
--  * Somebody at two properties had their whole salary, paid leave and sick pay in the file of each of them. Now they are in the file of
--    the person's main property only: private.pay_home(). Hours stay in the file of the property where they were worked.
--  * Somebody who had left (not active any more) lost paid leave and sick pay in the file of a property.
--  * payroll_checks() warns, and stops nothing new:
--      salary_missing  a salary, and no hours, shift, leave or sickness in the period, so no row in the file
--      salary_part     the file has a whole salary or none, and the person joined, left, changed pay or had unpaid leave in the period
--      salary_month, salary_week  the file has one month's (week's) salary, and the period has another length: two such files pay it twice
--      other_property  time at another property, which this property's file doesn't have
--      no_property     a person without a property: their salary, leave and sick pay are only in the file of all properties
-- The file of all properties is the same as before.
-- Previous payroll_export, payroll_checks: 20270115200100. Test: supabase/tests/pay_review_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay-review.sql.

create function private.pay_home(p_membership uuid)
returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select a.location_id from public.employee_assignments a join public.locations l on l.id = a.location_id and l.archived_at is null where a.membership_id = p_membership
     order by a.added_from_elsewhere, a.is_primary desc, a.created_at, a.id limit 1),
    -- nobody's property, in a business that has one
    (select case when count(*) = 1 then (array_agg(l.id))[1] end from public.locations l
     where l.organisation_id = private.membership_org(p_membership) and l.archived_at is null));
$$;

create function private.pay_file_notes(p_org uuid, p_from date, p_to date, p_location uuid)
returns table (check_key text, membership_id uuid, day date, n integer)
language sql stable security definer set search_path = '' as $$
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
$$;
revoke all on function private.pay_home(uuid), private.pay_file_notes(uuid, date, date, uuid) from public, anon, authenticated;

-- The rest of both functions is unchanged.
do $mig$
declare
  d text; r record;
begin
  d := pg_get_functiondef('public.payroll_export(uuid,date,date,uuid)'::regprocedure);
  for r in select * from (values
    ('where p_location is null or private.member_at_location(l.membership_id, p_location)', 'where p_location is null or private.pay_home(l.membership_id) = p_location'),
    ('where p_location is null or private.member_at_location(x.membership_id, p_location)', 'where p_location is null or private.pay_home(x.membership_id) = p_location'),
    ('from private.rate_on(m.id, p_to) r where r.pay_type = ''salary''), 0)', 'from private.rate_on(m.id, p_to) r where r.pay_type = ''salary'' and (p_location is null or private.pay_home(m.id) = p_location)), 0)')) v(o, n)
  loop
    if length(d) - length(replace(d, r.o, '')) <> length(r.o) then raise exception 'payroll_export is not the expected version; nothing changed.'; end if;
    d := replace(d, r.o, r.n);
  end loop;
  execute d;
  d := pg_get_functiondef('public.payroll_checks(uuid,date,date,uuid)'::regprocedure);
  for r in select * from (values
    ('where p_location is null or private.member_at_location(l.membership_id, p_location)', 'where p_location is null or private.pay_home(l.membership_id) = p_location'),
    ('and w.rate >= w.min_pence and w.rate < w.band_pence group by w.mid', 'and w.rate >= w.min_pence and w.rate < w.band_pence group by w.mid
    union all
    -- What a payroll file leaves out or can''t work out (20270117042510).
    select ''warn'', f.check_key, f.membership_id, f.day, f.n from private.pay_file_notes(p_org, p_from, p_to, p_location) f')) v(o, n)
  loop
    if length(d) - length(replace(d, r.o, '')) <> length(r.o) then raise exception 'payroll_checks is not the expected version; nothing changed.'; end if;
    d := replace(d, r.o, r.n);
  end loop;
  execute d;
end
$mig$;
