-- Taventra Hub · young-worker age bands for the rota (owner approval 09/12/2026).
-- docs/superpowers/specs/2026-12-09-rota-day-timeline-young-workers-design.md.
--
-- * public.rota_young_workers(org, from, to): for a rota manager, which people are under 16
--   ('u16') or 16–17 ('u18') on which dates in the range. Dates of birth stay in
--   private.staff_personal and never leave the function; no HR permission or aal2 is needed
--   because only the band is returned. People with no date of birth are not returned.
-- * The rota checks gain eight young-worker rules: private.valid_rota_rules and the
--   rota_overrides.rule check accept them.

create function public.rota_young_workers(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, band text, from_date date, to_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a range of up to 63 days' using errcode = '22023';
  end if;
  return query
    select x.membership_id, x.band, greatest(x.starts, p_from), least(x.ends, p_to)
    from (
      select sp.membership_id, 'u16'::text as band,
             sp.date_of_birth as starts,
             (sp.date_of_birth + interval '16 years')::date - 1 as ends
      from private.staff_personal sp
      join public.memberships mb on mb.id = sp.membership_id
      where sp.organisation_id = p_org and mb.organisation_id = p_org and mb.status = 'active'
        and sp.date_of_birth is not null
      union all
      select sp.membership_id, 'u18'::text,
             (sp.date_of_birth + interval '16 years')::date,
             (sp.date_of_birth + interval '18 years')::date - 1
      from private.staff_personal sp
      join public.memberships mb on mb.id = sp.membership_id
      where sp.organisation_id = p_org and mb.organisation_id = p_org and mb.status = 'active'
        and sp.date_of_birth is not null
    ) x
    where x.starts <= p_to and x.ends >= p_from;
end;
$$;

comment on function public.rota_young_workers(uuid, date, date) is
  'Rota managers: who is under 16 (u16) or 16–17 (u18) on which dates in a range of up to 63 days. Never returns a date of birth.';

revoke all on function public.rota_young_workers(uuid, date, date) from public, anon;
grant execute on function public.rota_young_workers(uuid, date, date) to authenticated;

create or replace function private.valid_rota_rules(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object'
    and not exists (
      select 1 from jsonb_each_text(p) e
      where e.key not in ('on_leave', 'unavailable', 'day_off', 'rest_between', 'break', 'weekly_rest',
                          'over_48_week', 'average_48', 'skills', 'understaffed', 'over_contract', 'blackout',
                          'young_daily_hours', 'young_weekly_hours', 'young_rest_between', 'young_weekly_rest',
                          'young_break', 'young_night_core', 'young_night_edge', 'under_16')
         or e.value not in ('block', 'override', 'warn', 'off'));
$$;

alter table public.rota_overrides drop constraint rota_overrides_rule_check;
alter table public.rota_overrides add constraint rota_overrides_rule_check
  check (rule in ('on_leave', 'unavailable', 'day_off', 'rest_between', 'break', 'weekly_rest',
                  'over_48_week', 'average_48', 'skills', 'understaffed', 'over_contract', 'blackout',
                  'young_daily_hours', 'young_weekly_hours', 'young_rest_between', 'young_weekly_rest',
                  'young_break', 'young_night_core', 'young_night_edge', 'under_16'));
