-- Taventra Hub · Under-18 bands on the rota: only the manager's own people, and never a birthday.
-- Previous definition: 20261211000300_rota_young_workers.
--
-- It returned every under-18 in the business to any rota manager, and to_date was the day
-- before the birthday. Now:
-- * only people the caller may put on a rota (private.rota_team_members), or who have a shift in
--   those weeks in a department the caller plans, so the young-worker checks still cover everyone
--   on the caller's board;
-- * the band is the one that applied on the Monday, for the whole Monday to Sunday week. Someone
--   who turns 16 or 18 in the week keeps the younger band (the stricter rules) until Sunday, and
--   asking day by day gives the same answer as asking for the week.
-- What a manager can still work out about their own people is the week in which the band changes,
-- because the rules on the rota change then. No date of birth, and no birthday, leaves here.

create or replace function public.rota_young_workers(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, band text, from_date date, to_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tz text;
  v_first date;
  v_all boolean;
begin
  if not (private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a range of up to 63 days' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_first := date_trunc('week', p_from)::date;
  v_all := p_org in (select private.rls_all_department_orgs());
  return query
    with weeks as (
      select g::date as monday from generate_series(v_first, p_to, interval '7 days') g
    ),
    young as (
      select sp.membership_id as mid, w.monday,
             case when (sp.date_of_birth + interval '16 years')::date > w.monday then 'u16' else 'u18' end as band
      from private.staff_personal sp
      join public.memberships mb on mb.id = sp.membership_id
      cross join weeks w
      where sp.organisation_id = p_org and mb.organisation_id = p_org and mb.status = 'active'
        and (sp.date_of_birth + interval '18 years')::date > w.monday
    ),
    mine as (
      select t.mid from private.rota_team_members() t(mid)
      union
      select s.membership_id
      from public.shifts s
      join private.rls_department_assignments() a
        on a.organisation_id = s.organisation_id and a.location_id = s.location_id
       and (v_all or a.department_id is null or a.department_id = s.department_id)
      where s.organisation_id = p_org and s.membership_id is not null
        and s.starts_at >= (v_first::timestamp at time zone v_tz)
        and s.starts_at < ((date_trunc('week', p_to)::date + 7)::timestamp at time zone v_tz)
    )
    select y.mid, y.band, greatest(min(y.monday), p_from), least(max(y.monday) + 6, p_to)
    from young y
    where y.mid in (select m.mid from mine m)
    group by y.mid, y.band;
end;
$$;
comment on function public.rota_young_workers(uuid, date, date) is
  'Rota managers: which of the people they plan are under 16 (u16) or 16–17 (u18), by whole weeks (the band on the Monday), in a range of up to 63 days. Never returns a date of birth or a birthday.';
