-- Taventra Hub · HR and pay follow property limits: who the caller covers (owner approved 29/12/2026).
-- Someone limited to certain properties, with an HR or pay permission and two-step sign-in, could open and
-- change HR and pay records of people at other properties. These helpers hold the rule; 20270115200090 and
-- 20270115200100 use them. Test: supabase/tests/hr_property_limits_test.sql.
-- Rollback: docs/rollback/2026-12-29-hr-people-scope.sql.

-- Whether the caller covers a person: themself, anyone when the caller has every property, else somebody
-- who works at one of the caller's properties (one in common is enough). A person with no property is
-- covered only by people with every property, and somebody lent from another property only by their own
-- (as in private.can_view_member). Department limits do not apply to HR and pay.
create function private.covers_person(p_membership uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships target
    join public.memberships me on me.organisation_id = target.organisation_id
      and me.user_id = (select auth.uid()) and me.status = 'active'
    where target.id = p_membership
      and (me.id = target.id
           or exists (select 1 from public.role_permissions rp
                      where rp.role_id = me.role_id and rp.permission_key = 'locations.access_all')
           or exists (select 1 from public.employee_assignments mine
                      join public.employee_assignments theirs on theirs.location_id = mine.location_id
                      where mine.membership_id = me.id and theirs.membership_id = target.id
                        and (not theirs.added_from_elsewhere or not exists (
                          select 1 from public.employee_assignments o
                          where o.membership_id = theirs.membership_id and not o.added_from_elsewhere)))));
$$;

-- private.hr_can() for one person's record. Every hr_ and pay_ function about a person uses this.
create function private.hr_can_person(p_membership uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_can(private.membership_org(p_membership), p_perm)
                  and private.covers_person(p_membership), false);
$$;

-- The same as a set, for lists and policies.
create function private.rls_hr_people(p_perm text)
returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  with me as materialized (
    select m.id, m.organisation_id, m.role_id from public.memberships m
    where m.user_id = (select auth.uid()) and m.status = 'active' and private.hr_can(m.organisation_id, p_perm)
  )
  select t.id from me join public.memberships t on t.organisation_id = me.organisation_id
  where exists (select 1 from public.role_permissions rp
                where rp.role_id = me.role_id and rp.permission_key = 'locations.access_all')
  union
  select theirs.membership_id from me
  join public.employee_assignments mine on mine.membership_id = me.id
  join public.employee_assignments theirs on theirs.location_id = mine.location_id
  where (not theirs.added_from_elsewhere or not exists (
        select 1 from public.employee_assignments o
        where o.membership_id = theirs.membership_id and not o.added_from_elsewhere))
  union
  select me.id from me;
end;
$$;

revoke all on function private.covers_person(uuid) from public;
revoke all on function private.hr_can_person(uuid, text) from public;
revoke all on function private.rls_hr_people(text) from public;
-- Used in the storage policies, which run as the caller.
grant execute on function private.rls_hr_people(text) to authenticated;
