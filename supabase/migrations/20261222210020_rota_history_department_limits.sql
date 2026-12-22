-- Taventra Hub · Rota history, published versions and override reasons follow the department rule.
-- Previous definitions: shift_history policy 20261203141522_rota_history_withdrawn;
-- rota_publications policy, rota_overrides table and policy 20261203140025_rota_versions_history.
--
-- Any rota manager at a property read every department's drafts, names, times and override
-- reasons. People who plan the whole property (or every department) see exactly what they did.
-- Someone who plans one or more departments now sees:
-- * history rows whose every version (before, after, and the published copies kept inside a
--   removal) is in their departments. A shift moved between two departments shows only to
--   someone who plans both: hiding the row is safer than a half-redacted one;
-- * published versions through rota_publication_versions(), cut down to their departments.
--   The full snapshots in rota_publications are for whole-property people only;
-- * override reasons they gave, those on their departments' shifts, and those about a person
--   they manage that belong to no single shift (weekly rest, 48 hours).

drop policy "Rota managers see the edit history at their properties; people see their announced removals"
  on public.shift_history;
do $p$
declare
  -- A version the person may see: absent, or in a department they plan at this property.
  v_ok constant text := $q$(
    jsonb_typeof(%1$s) is distinct from 'object'
    or coalesce((organisation_id, location_id, (%1$s ->> 'department_id')::uuid) in
         (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false)
  )$q$;
begin
  execute $q$
    create policy "Rota managers see their departments' history; own removals"
      on public.shift_history for select to authenticated
      using (
        coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
        and (
          (coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
           and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
                or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
           and (coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
                or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id
                     from private.rls_department_assignments() a where a.department_id is null), false)
                or ($q$ || format(v_ok, 'before') || ' and ' || format(v_ok, 'after')
                 || ' and ' || format(v_ok, '(before -> ''published_version'')')
                 || ' and ' || format(v_ok, '(before -> ''previous_version'')') || $q$)))
          or (action = 'cancelled' and was_published and announced_at is not null and withdrawn_at is null
              and coalesce((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a), false))
        )
      )
  $q$;
end;
$p$;

-- Published versions -------------------------------------------------------------------------
drop policy "Rota managers see publications at their properties" on public.rota_publications;
create policy "People who plan the whole property see its publications"
  on public.rota_publications for select to authenticated
  using (coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false));

create function public.rota_publication_versions(p_org uuid, p_location uuid, p_week date)
returns table (
  id uuid, published_at timestamptz, published_by uuid,
  new_count int, changed_count int, cancelled_count int,
  snapshot jsonb, whole_property boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_depts uuid[];
begin
  if not coalesce((p_org, p_location) in (select m.organisation_id, m.location_id from private.rota_managed_locations() m), false) then
    raise exception 'You cannot see this rota.' using errcode = '42501';
  end if;
  if (p_org, p_location) in (select w.organisation_id, w.location_id from private.rota_property_locations() w) then
    return query
      select p.id, p.published_at, p.published_by, p.new_count, p.changed_count, p.cancelled_count, p.snapshot, true
      from public.rota_publications p
      where p.organisation_id = p_org and p.location_id = p_location and p.week_start = p_week
      order by p.published_at desc, p.id;
    return;
  end if;
  select array_agg(a.department_id) into v_depts
  from private.rls_department_assignments() a
  where a.organisation_id = p_org and a.location_id = p_location and a.department_id is not null;
  -- Only the versions in which these departments' shifts differ from the one before, so another
  -- department's publishing does not show. The counts were for everything published at once and
  -- cannot be split by department, so they are left out (null).
  return query
    with cut as (
      select p.id, p.published_at, p.published_by,
             coalesce((select jsonb_agg(e.v order by e.v ->> 'starts_at', e.v ->> 'id')
                       from jsonb_array_elements(p.snapshot) e(v)
                       where (e.v ->> 'department_id')::uuid = any (v_depts)), '[]'::jsonb) as snap
      from public.rota_publications p
      where p.organisation_id = p_org and p.location_id = p_location and p.week_start = p_week
    ),
    seen as (
      select c.*, lag(c.snap, 1, '[]'::jsonb) over (order by c.published_at, c.id) as earlier from cut c
    )
    select s.id, s.published_at, s.published_by, null::int, null::int, null::int, s.snap, false
    from seen s where s.snap <> s.earlier
    order by s.published_at desc, s.id;
end;
$$;
revoke all on function public.rota_publication_versions(uuid, uuid, date) from public, anon;
grant execute on function public.rota_publication_versions(uuid, uuid, date) to authenticated;
comment on function public.rota_publication_versions(uuid, uuid, date) is
  'A week''s published versions at a property: complete for people who plan the whole property, otherwise only their departments'' shifts and only versions in which those changed (no counts).';

-- Override reasons ----------------------------------------------------------------------------
-- The department the shift was in when the reason was given (null: no single shift, or unknown).
alter table public.rota_overrides add column department_id uuid;
update public.rota_overrides o set department_id = d.id
from public.departments d
where o.shift_id is not null and d.organisation_id = o.organisation_id
  and d.id = coalesce(
    (select s.department_id from public.shifts s where s.id = o.shift_id),
    (select (coalesce(h.after, h.before) ->> 'department_id')::uuid
     from public.shift_history h where h.shift_id = o.shift_id
     order by h.changed_at desc, h.id limit 1));
alter table public.rota_overrides
  add constraint rota_overrides_department_fkey foreign key (department_id, organisation_id)
    references public.departments (id, organisation_id) on delete set null (department_id);
create index rota_overrides_department_idx on public.rota_overrides (department_id, organisation_id);

create function private.rota_override_department()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.department_id := (select s.department_id from public.shifts s
                        where s.id = new.shift_id and s.organisation_id = new.organisation_id);
  return new;
end;
$$;
revoke all on function private.rota_override_department() from public, anon, authenticated;
create trigger rota_overrides_department before insert on public.rota_overrides
  for each row execute function private.rota_override_department();

drop policy "Rota managers see overrides at their properties" on public.rota_overrides;
create policy "Rota managers see their departments' overrides"
  on public.rota_overrides for select to authenticated
  using (
    coalesce((organisation_id, location_id) in (select o, l from private.rota_managed_locations() x(o, l)), false)
    and (
      coalesce((organisation_id, location_id) in (select o, l from private.rota_property_locations() x(o, l)), false)
      or overridden_by = (select auth.uid())
      or coalesce((organisation_id, location_id, department_id) in
           (select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false)
      or (shift_id is null and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false))
    )
  );

-- Publishing checks the whole week at the property and asks for a reason unless one is already
-- recorded. Someone who runs one department can no longer read the others' reasons, so without
-- this they would be asked again (or stopped) for a problem already dealt with. It returns which
-- checks have a reason, never the reason or who gave it. For other departments that is only
-- checks anyone can work out from the shifts, not leave, availability, contracts or age.
create function public.rota_overridden_checks(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (rule text, shift_id uuid, membership_id uuid, shift_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_whole boolean;
begin
  if not coalesce((p_org, p_location) in (select m.organisation_id, m.location_id from private.rota_managed_locations() m), false) then
    raise exception 'You cannot see this rota.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a range of up to 63 days' using errcode = '22023';
  end if;
  v_whole := (p_org, p_location) in (select w.organisation_id, w.location_id from private.rota_property_locations() w);
  return query
    select distinct o.rule, o.shift_id, o.membership_id, o.shift_date
    from public.rota_overrides o
    where o.organisation_id = p_org and o.location_id = p_location
      and o.shift_date between p_from and p_to
      and (v_whole
           or o.rule in ('rest_between', 'break', 'weekly_rest', 'over_48_week', 'average_48', 'skills', 'understaffed')
           or o.overridden_by = (select auth.uid())
           or (o.location_id, o.department_id) in
                (select a.location_id, a.department_id from private.rls_department_assignments() a)
           or o.membership_id in (select private.rls_manageable_members('rota.manage')));
end;
$$;
revoke all on function public.rota_overridden_checks(uuid, uuid, date, date) from public, anon;
grant execute on function public.rota_overridden_checks(uuid, uuid, date, date) to authenticated;
comment on function public.rota_overridden_checks(uuid, uuid, date, date) is
  'Which rota checks already have an override reason at a property (rule, shift, person, date), for publishing. Never the reason or who gave it.';
