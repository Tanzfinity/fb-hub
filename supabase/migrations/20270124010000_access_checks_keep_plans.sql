-- Taventra Hub · the access checks keep their plans, and a module check looks up one module (31/12/2026).
--
-- "My work" asks the same small access questions many times. As SQL functions with SECURITY DEFINER
-- they are never inlined, so PostgreSQL 17 planned them again in every statement that used them. As
-- PL/pGSQL each connection plans them once (as 20261211000100 did for the set-based helpers).
--   · ten checks change language only: each query is copied word for word;
--   · module_enabled and rls_module_orgs ask about the one module (private.org_module_granted)
--     instead of working out every module of the business each time.
-- Measured on the local harness, Oakmere's owner: later calls 68 ms → 49 ms, the first call on
-- a new connection 184 ms → 163 ms.
--
-- #variable_conflict use_column keeps names meaning columns, as in the SQL functions.
-- Same signatures, STABLE, SECURITY DEFINER and search_path ''; CREATE OR REPLACE keeps the grants.
-- The access rules do not change. Test: supabase/tests/access_checks_plans_test.sql.
-- Rollback: docs/rollback/2027-01-24-access-checks-keep-plans.sql.

create or replace function private.has_permission(org uuid, perm text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    join public.role_permissions rp on rp.role_id = m.role_id
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.archived_at is null
      and o.suspended_at is null
      and rp.permission_key = perm
  )
  );
end;
$$;

create or replace function private.is_org_member(org uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.archived_at is null
      and o.suspended_at is null
  )
  );
end;
$$;

create or replace function private.my_membership(org uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select m.id from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
  );
end;
$$;

create or replace function private.my_permission_keys(org uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select coalesce(array_agg(distinct rp.permission_key), '{}')
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.organisation_id = org
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and o.archived_at is null
    and o.suspended_at is null
  );
end;
$$;

create or replace function private.shares_organisation_with(other_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.organisation_id = mine.organisation_id
    join public.organisations o on o.id = mine.organisation_id and o.suspended_at is null
    where mine.user_id = (select auth.uid())
      and mine.status = 'active'
      and theirs.user_id = other_user
  )
  );
end;
$$;

create or replace function private.can_access_location(org uuid, loc uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select private.is_org_member(org)
    and (
      private.has_permission(org, 'locations.access_all')
      or exists (
        select 1
        from public.employee_assignments ea
        join public.memberships m on m.id = ea.membership_id
        where ea.organisation_id = org
          and ea.location_id = loc
          and m.user_id = (select auth.uid())
          and m.status = 'active'
      )
    )
  );
end;
$$;

create or replace function private.can_manage_department(org uuid, loc uuid, dept uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select exists (
    select 1
    from public.memberships m
    where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
      and (
        exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                and rp.permission_key in ('locations.access_all', 'departments.access_all'))
        or exists (select 1 from public.employee_assignments ea
                   where ea.membership_id = m.id and ea.location_id = loc
                     and (ea.department_id is null or ea.department_id = dept))
      )
  )
  );
end;
$$;

create or replace function private.org_today(org uuid)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select (now() at time zone coalesce((select timezone from public.organisations where id = org), 'Europe/London'))::date
  );
end;
$$;

create or replace function private.sop_ack_required(p_version uuid, p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select exists (
    select 1
    from public.sop_versions v
    join public.sop_documents d on d.id = v.document_id and d.current_version_id = v.id and d.archived_at is null
    join public.memberships m on m.organisation_id = v.organisation_id and m.user_id = p_user and m.status = 'active'
    where v.id = p_version
      and v.status = 'published'
      and v.requires_acknowledgement
      and (cardinality(v.target_role_ids) = 0 or m.role_id = any (v.target_role_ids))
      and (
        cardinality(v.target_location_ids) = 0
        or exists (select 1 from public.role_permissions rp
                   where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
        or exists (select 1 from public.employee_assignments ea
                   where ea.membership_id = m.id and ea.location_id = any (v.target_location_ids))
      )
  )
  );
end;
$$;

create or replace function private.briefing_audience(org uuid, loc uuid, dept uuid, person uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return (
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = person and m.status = 'active'
      and (
        -- Whole-organisation briefing with no department: everyone.
        (loc is null and dept is null)
        -- Otherwise: people assigned there, plus anyone who can see every property
        -- (they need to know what their teams were told).
        or exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
        or exists (
          select 1 from public.employee_assignments ea
          where ea.membership_id = m.id
            and (loc is null or ea.location_id = loc)
            and (dept is null or ea.department_id = dept)
        )
      )
  )
  );
end;
$$;

-- Whether the business has a grant for this module, by itself or in a package, and for every module
-- it needs. The same answer as `module in (select private.org_granted_modules(org))`: a module that
-- needs others is still worked out there.
create or replace function private.org_module_granted(org uuid, module text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_needs text[];
begin
  select m.depends_on into v_needs from public.modules m where m.key = module;
  if v_needs is null then
    return false;
  end if;
  if cardinality(v_needs) > 0 then
    return module in (select private.org_granted_modules(org));
  end if;
  return exists (
    select 1
    from public.subscription_entitlements se
    where se.organisation_id = org and se.kind = 'module' and se.module_key = module
      and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
  ) or exists (
    select 1
    from public.subscription_entitlements se
    join public.plans p on p.key = se.package_key
    where se.organisation_id = org and se.kind = 'package' and module = any (p.module_keys)
      and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
  );
end;
$$;

revoke all on function private.org_module_granted(uuid, text) from public, anon, authenticated;

create or replace function private.module_enabled(org uuid, module text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return exists (
    select 1
    from public.organisation_modules om
    where om.organisation_id = org
      and om.module_key = module
      and om.disabled_at is null
  ) and private.org_module_granted(org, module);
end;
$$;

create or replace function private.rls_module_orgs(p_module text)
returns SETOF uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
    and exists (select 1 from public.organisation_modules om
                where om.organisation_id = m.organisation_id and om.module_key = p_module
                  and om.disabled_at is null)
    and private.org_module_granted(m.organisation_id, p_module)
    and private.person_module_ok(m.organisation_id, m.user_id, p_module);
end;
$$;
