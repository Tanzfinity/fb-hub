-- Taventra Hub · Whole-property planning figures are for people who plan the whole property.
-- Previous policies: 20261203155711_rota_planning_calendar (budgets, forecasts, comments) and
-- 20261203153234_rota_staff_tags (who has a tag).
--
-- * Labour budgets and the forecast (covers, sales, notes): read and changed only by people who
--   plan the whole property (private.rota_property_locations).
-- * public.rota_covers(): forecast covers by day, and nothing else, for people at the property
--   who use the rota or events. Department managers plan with it.
-- * Comments: someone who plans one department reads their own and those about their people, and
--   writes about a day or their people. Day comments by others are for whole-property people.
-- * Tags (first aider, key holder …): read only for people the caller may put on a rota.

drop policy "Rota managers see budgets" on public.rota_budgets;
drop policy "Rota managers see forecasts" on public.rota_forecasts;
create policy "People who plan the whole property see budgets" on public.rota_budgets for select to authenticated
  using (coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false));
create policy "People who plan the whole property see forecasts" on public.rota_forecasts for select to authenticated
  using (coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false));

do $p$
declare tbl text;
begin
  foreach tbl in array array['rota_budgets', 'rota_forecasts'] loop
    execute format($f$
      drop policy "Rota managers add to %1$s" on public.%1$I;
      drop policy "Rota managers change %1$s" on public.%1$I;
      drop policy "Rota managers remove from %1$s" on public.%1$I;
      create policy "Whole-property planners add to %1$s" on public.%1$I for insert to authenticated
        with check (coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false));
      create policy "Whole-property planners change %1$s" on public.%1$I for update to authenticated
        using (coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false))
        with check (coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false));
      create policy "Whole-property planners remove from %1$s" on public.%1$I for delete to authenticated
        using (coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false));
    $f$, tbl);
  end loop;
end;
$p$;

create function public.rota_covers(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (day date, covers integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (private.module_enabled(p_org, 'rota')
          and private.can_access_location(p_org, p_location)
          and ((private.module_member(p_org, 'rota')
                and (private.has_permission(p_org, 'rota.view') or private.has_permission(p_org, 'rota.manage')))
            or (private.module_member(p_org, 'events')
                and (private.has_permission(p_org, 'events.view') or private.has_permission(p_org, 'events.manage'))))) then
    raise exception 'You cannot see the covers forecast here.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a range of up to 63 days' using errcode = '22023';
  end if;
  return query
    select f.day, f.covers
    from public.rota_forecasts f
    where f.organisation_id = p_org and f.location_id = p_location
      and f.day between p_from and p_to and f.covers is not null
    order by f.day;
end;
$$;
revoke all on function public.rota_covers(uuid, uuid, date, date) from public, anon;
grant execute on function public.rota_covers(uuid, uuid, date, date) to authenticated;
comment on function public.rota_covers(uuid, uuid, date, date) is
  'Forecast covers by day at a property (up to 63 days) for people there who use the rota or events. Covers only: no sales, notes or budgets. A day nobody forecast has no row.';

drop policy "Rota managers see comments" on public.rota_comments;
create policy "Rota managers see comments for what they plan" on public.rota_comments for select to authenticated
  using (
    coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false)
    and (
      coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false)
      or author_id = (select auth.uid())
      or coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
    )
  );
drop policy "Rota managers comment" on public.rota_comments;
create policy "Rota managers comment on days and their people" on public.rota_comments for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false)
    and (
      membership_id is null
      or coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false)
      or coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
    )
  );

drop policy "Rota planners see who has a tag" on public.rota_tag_members;
create policy "Rota planners see the tags of people they plan"
  on public.rota_tag_members for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
    and coalesce(membership_id in (select private.rota_team_members()), false)
  );
