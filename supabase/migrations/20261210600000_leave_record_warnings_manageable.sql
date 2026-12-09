-- Taventra Hub · Stream S review fix I1 (09/12/2026): leave_record_warnings().team_off counts only
-- colleagues the caller can manage.
--
-- The count runs in a SECURITY DEFINER function, so RLS does not limit it. It counted everyone
-- who shares any department with the person being recorded, so a Kitchen manager recording leave
-- for a Kitchen + Bar person learned how many Bar-only people were off, which breaks "department
-- managers never see other departments, counts included". It also counted people at other
-- properties for an organisation-wide department.
--
-- Rebuilt from its latest version (20261210101000_leave_record_overlaps.sql); the only change is
-- the line marked "Review I1" in the team count. Same signature, grants and behaviour otherwise.

create or replace function public.leave_record_warnings(
  p_org uuid, p_membership uuid, p_from date, p_to date,
  p_start_time time default null, p_end_time time default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_leave boolean;
  v_unavailability jsonb;
  v_team int;
begin
  if not private.module_member(p_org, 'rota') or not private.has_permission(p_org, 'rota.manage')
     or not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org)
     or not private.can_manage_member(p_membership, 'rota.manage')
     or p_membership = private.my_membership(p_org) then
    raise exception 'You cannot record leave for this person.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Check the dates.' using errcode = 'P0001';
  end if;
  if (p_start_time is null) <> (p_end_time is null) or p_end_time <= p_start_time then
    raise exception 'Check the times.' using errcode = 'P0001';
  end if;

  v_leave := private.leave_overlaps(p_org, p_membership, p_from, p_to, p_start_time, p_end_time, null);

  select coalesce(jsonb_agg(jsonb_build_object(
           'weekday', a.weekday, 'starts_on', a.starts_on, 'ends_on', a.ends_on,
           'start_time', to_char(a.start_time, 'HH24:MI'), 'end_time', to_char(a.end_time, 'HH24:MI'),
           'status', a.status, 'note', a.note)
         order by a.weekday nulls first, a.starts_on, a.start_time), '[]'::jsonb)
    into v_unavailability
  from public.availability a
  where a.organisation_id = p_org and a.membership_id = p_membership
    and a.status in ('pending', 'clarification_requested', 'approved')
    and (a.start_time is null or p_start_time is null
         or (a.start_time < p_end_time and p_start_time < a.end_time))
    and exists (
      select 1 from generate_series(p_from, p_to, interval '1 day') g(day)
      where (a.weekday is null and g.day::date between a.starts_on and a.ends_on)
         or (a.weekday = extract(isodow from g.day)::int
             and (a.starts_on is null or g.day::date >= a.starts_on)
             and (a.ends_on is null or g.day::date <= a.ends_on)));

  select count(distinct l.membership_id) into v_team
  from public.leave_requests l
  where l.organisation_id = p_org and l.membership_id <> p_membership
    and l.status in ('pending', 'clarification_requested', 'approved')
    and l.starts_on <= p_to and l.ends_on >= p_from
    -- Review I1: only colleagues the caller can manage (the same rule as the leave RLS).
    and l.membership_id in (select private.rls_manageable_members('rota.manage'))
    and exists (
      select 1 from public.employee_assignments mine
      join public.employee_assignments theirs on theirs.department_id = mine.department_id
      where mine.membership_id = p_membership and mine.department_id is not null
        and theirs.membership_id = l.membership_id);

  return jsonb_build_object('leave', v_leave, 'unavailability', v_unavailability, 'team_off', v_team);
end;
$$;
revoke all on function public.leave_record_warnings(uuid, uuid, date, date, time, time) from public, anon;
grant execute on function public.leave_record_warnings(uuid, uuid, date, date, time, time) to authenticated;
