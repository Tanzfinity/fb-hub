-- Leave by contract type (stream C), 7/7: absence report per person and period.
-- public.absence_report(org, from, to): for each person and absence type, how many times
-- (records overlapping the period) and how many days (in the period, on the person's working
-- days; else weekdays, or every day of absence falling only at a weekend). Absence types: any
-- type with an attendance kind (No-show, Unauthorised absence, Explained absence and custom
-- ones), statutory sick leave and unpaid leave. Confirmed (approved) records only.
-- Who: rota managers, for the people they manage (private.rls_manageable_members, the set-based
-- helper that keeps department managers to their own departments), never themselves.
-- No scoring (no Bradford factor). Periods up to a year.

create or replace function public.absence_report(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, full_name text, leave_type_id uuid, type_name text, system_key text,
               occurrences int, days int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(p_org);
begin
  if v_me is null or not private.module_member(p_org, 'rota') or not private.has_permission(p_org, 'rota.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  with recs as (
    select lr.id, lr.membership_id, lr.leave_type_id, lr.starts_on, lr.ends_on, rp.working_days
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id
    left join public.rota_people rp on rp.membership_id = lr.membership_id
    where lr.organisation_id = p_org
      and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
      and (lt.attendance_kind is not null or lt.system_key in ('sick', 'unpaid'))
      and lr.membership_id <> v_me
      and lr.membership_id in (select private.rls_manageable_members('rota.manage'))
  ),
  per_rec as (
    select r.membership_id, r.leave_type_id,
      (select count(*) from generate_series(greatest(r.starts_on, p_from), least(r.ends_on, p_to), interval '1 day') d
       where private.leave_counts_on(r.working_days, r.starts_on, r.ends_on, d::date))::int as days
    from recs r
  )
  select pr.membership_id,
    coalesce(p.preferred_name, p.full_name, p.email)::text,
    pr.leave_type_id, lt.name, lt.system_key,
    count(*)::int, sum(pr.days)::int
  from per_rec pr
  join public.leave_types lt on lt.id = pr.leave_type_id
  join public.memberships m on m.id = pr.membership_id
  join public.profiles p on p.id = m.user_id
  group by pr.membership_id, p.preferred_name, p.full_name, p.email, pr.leave_type_id, lt.name, lt.system_key, lt.sort_order
  order by 2, lt.sort_order, lt.name;
end;
$$;
revoke all on function public.absence_report(uuid, date, date) from public, anon;
grant execute on function public.absence_report(uuid, date, date) to authenticated;
