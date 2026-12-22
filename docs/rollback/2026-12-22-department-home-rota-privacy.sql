-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 10.
--
-- Taventra Hub · Rollback for the department home, task 2: rota and briefings
-- (migrations 20261222210000 to 20261222210050). Restores the previous policies and functions
-- exactly. Run as `postgres`, whole file, one transaction. Tested on the local harness: apply,
-- roll back, compare definitions with the originals, apply again.
--
-- WARNING: this reopens the leaks those migrations closed. Put the previous app version back
-- first: the new one calls rota_covers(), rota_publication_versions() and
-- rota_overridden_checks(), which this removes.
-- Only rota_overrides.department_id is lost, and applying the migration again fills it in.
begin;

drop policy "Rota managers see their departments' history; own removals" on public.shift_history;
drop policy "People who plan the whole property see its publications" on public.rota_publications;
drop policy "Rota managers see their departments' overrides" on public.rota_overrides;
drop policy "People who plan the whole property see budgets" on public.rota_budgets;
drop policy "People who plan the whole property see forecasts" on public.rota_forecasts;
drop policy "Rota managers see comments for what they plan" on public.rota_comments;
drop policy "Rota managers comment on days and their people" on public.rota_comments;
drop policy "Rota planners see the tags of people they plan" on public.rota_tag_members;
drop policy "Whole-property planners add to rota_budgets" on public.rota_budgets;
drop policy "Whole-property planners add to rota_forecasts" on public.rota_forecasts;
drop policy "Whole-property planners change rota_budgets" on public.rota_budgets;
drop policy "Whole-property planners change rota_forecasts" on public.rota_forecasts;
drop policy "Whole-property planners remove from rota_budgets" on public.rota_budgets;
drop policy "Whole-property planners remove from rota_forecasts" on public.rota_forecasts;
drop policy "Staff can view briefings addressed to them" on public.briefings;
drop policy "Managers can publish briefings" on public.briefings;
drop policy "Managers can archive briefings" on public.briefings;

create policy "Managers can archive briefings" on public.briefings for update to authenticated
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('briefings'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('briefings.publish'::text) AS rls_permission_orgs)), false) AND ((location_id IS NULL) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)))))
  with check (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('briefings.publish'::text) AS rls_permission_orgs)), false));

create policy "Managers can publish briefings" on public.briefings for insert to authenticated
  with check ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('briefings'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('briefings.publish'::text) AS rls_permission_orgs)), false) AND
CASE
    WHEN (location_id IS NULL) THEN COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false)
    ELSE (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
        a.location_id
       FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))
END));

create policy "Staff can view briefings addressed to them" on public.briefings for select to authenticated
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('briefings'::text) AS rls_module_orgs)), false) AND ((published_by = ( SELECT auth.uid() AS uid)) OR ((archived_at IS NULL) AND ( SELECT private.briefing_audience(briefings.organisation_id, briefings.location_id, briefings.department_id, ( SELECT auth.uid() AS uid)) AS briefing_audience)) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('briefings.publish'::text) AS rls_permission_orgs)), false) AND ((location_id IS NULL) OR (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)))))));

create policy "Rota managers add to rota_budgets" on public.rota_budgets for insert to authenticated
  with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers change rota_budgets" on public.rota_budgets for update to authenticated
  using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false))
  with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers remove from rota_budgets" on public.rota_budgets for delete to authenticated
  using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers see budgets" on public.rota_budgets for select to authenticated
  using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers comment" on public.rota_comments for insert to authenticated
  with check (((author_id = ( SELECT auth.uid() AS uid)) AND COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false)));

create policy "Rota managers see comments" on public.rota_comments for select to authenticated
  using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers add to rota_forecasts" on public.rota_forecasts for insert to authenticated
  with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers change rota_forecasts" on public.rota_forecasts for update to authenticated
  using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false))
  with check (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers remove from rota_forecasts" on public.rota_forecasts for delete to authenticated
  using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers see forecasts" on public.rota_forecasts for select to authenticated
  using (COALESCE(((organisation_id, location_id) IN ( SELECT x.o,
    x.l
   FROM private.rota_managed_locations() x(o, l))), false));

create policy "Rota managers see overrides at their properties" on public.rota_overrides for select to authenticated
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('rota'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('rota.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

create policy "Rota managers see publications at their properties" on public.rota_publications for select to authenticated
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('rota'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('rota.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

create policy "Rota planners see who has a tag" on public.rota_tag_members for select to authenticated
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('rota'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('rota.manage'::text) AS rls_permission_orgs)), false)));

create policy "Rota managers see the edit history at their properties; people " on public.shift_history for select to authenticated
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('rota'::text) AS rls_module_orgs)), false) AND ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('rota.manage'::text) AS rls_permission_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))) OR ((action = 'cancelled'::text) AND was_published AND (announced_at IS NOT NULL) AND (withdrawn_at IS NULL) AND COALESCE(((organisation_id, membership_id) IN ( SELECT a.organisation_id,
    a.membership_id
   FROM private.rls_my_memberships() a(organisation_id, membership_id))), false)))));

drop trigger rota_overrides_department on public.rota_overrides;
drop function private.rota_override_department();
alter table public.rota_overrides drop column department_id;

drop function public.rota_covers(uuid, uuid, date, date);
drop function public.rota_publication_versions(uuid, uuid, date);
drop function public.rota_overridden_checks(uuid, uuid, date, date);

CREATE OR REPLACE FUNCTION public.rota_young_workers(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(membership_id uuid, band text, from_date date, to_date date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
comment on function public.rota_young_workers(uuid, date, date) is
  'Rota managers: who is under 16 (u16) or 16–17 (u18) on which dates in a range of up to 63 days. Never returns a date of birth.';

CREATE OR REPLACE FUNCTION public.report_labour(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return coalesce((
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and l.archived_at is null
        and (p_location is null or l.id = p_location)
    ),
    planned as (
      select s.location_id,
             sum(greatest(0, extract(epoch from (s.ends_at - s.starts_at)) / 60 - s.break_minutes))
               filter (where not s.is_training) as mins,
             sum(greatest(0, extract(epoch from (s.ends_at - s.starts_at)) / 60 - s.break_minutes))
               filter (where s.is_training) as training_mins,
             count(*) filter (where s.membership_id is null) as open_shifts
      from public.shifts s
      where s.organisation_id = p_org and s.status = 'published'
        and (s.starts_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or s.location_id = p_location)
      group by s.location_id
    ),
    worked as (
      select te.location_id,
             sum(greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)
                 - coalesce(te.break_minutes_override,
                     (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)
                      from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))))
               filter (where not coalesce(sh.is_training, false)) as mins
      from public.time_entries te
      left join public.shifts sh on sh.id = te.shift_id
      where te.organisation_id = p_org and te.clock_out_at is not null
        and (te.clock_in_at at time zone v_tz)::date between p_from and p_to
        and (p_location is null or te.location_id = p_location)
      group by te.location_id
    ),
    -- Weekly budgets spread evenly over the week's seven days, counting only days in the period.
    budget as (
      select b.location_id,
             sum(b.hours_budget * d.n / 7.0) as hours,
             sum(b.cost_budget_pence * d.n / 7.0) as cost_pence,
             count(*) filter (where b.hours_budget is not null) as weeks_with_hours,
             count(*) filter (where b.cost_budget_pence is not null) as weeks_with_cost
      from public.rota_budgets b
      cross join lateral (
        select (least(b.week_start + 6, p_to) - greatest(b.week_start, p_from) + 1) as n
      ) d
      where b.organisation_id = p_org
        and b.week_start between p_from - 6 and p_to
        and (p_location is null or b.location_id = p_location)
        and d.n > 0
      group by b.location_id
    ),
    forecast as (
      select f.location_id, sum(f.covers) as covers, sum(f.sales_pence) as sales_pence,
             count(*) filter (where f.covers is not null or f.sales_pence is not null) as days
      from public.rota_forecasts f
      where f.organisation_id = p_org and f.day between p_from and p_to
        and (p_location is null or f.location_id = p_location)
      group by f.location_id
    )
    select jsonb_agg(jsonb_build_object(
             'location_id', l.id, 'name', l.name,
             'planned_minutes', round(coalesce(p.mins, 0)),
             'training_minutes', round(coalesce(p.training_mins, 0)),
             'open_shifts', coalesce(p.open_shifts, 0),
             'worked_minutes', round(w.mins),
             'budget_hours', round(bu.hours::numeric, 1),
             'budget_cost_pence', round(bu.cost_pence),
             'forecast_covers', fc.covers,
             'forecast_sales_pence', fc.sales_pence,
             'forecast_days', coalesce(fc.days, 0)
           ) order by l.name)
    from locs l
    left join planned p on p.location_id = l.id
    left join worked w on w.location_id = l.id
    left join budget bu on bu.location_id = l.id
    left join forecast fc on fc.location_id = l.id
  ), '[]'::jsonb);
end;
$function$;

drop function private.rota_team_members();
drop function private.rota_property_locations();

delete from supabase_migrations.schema_migrations
where version in ('20261222210000', '20261222210010', '20261222210020', '20261222210030', '20261222210040', '20261222210050');

commit;
