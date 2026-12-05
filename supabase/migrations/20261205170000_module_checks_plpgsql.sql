-- Taventra Hub · Faster module checks, same rules (05/12/2026).
--
-- The module plans access rule (20261205142000) made private.rls_module_orgs about five times
-- slower (0.5 ms → 2.7 ms a call): as LANGUAGE sql security definer functions these helpers are
-- never inlined and their queries are planned again on every call. Almost every module table's
-- policy calls rls_module_orgs, and the Action Centre calls module_member about 40 times a load.
-- PL/pgSQL caches each statement's plan for the session, so the same queries run in about 0.3 ms.
--
-- The bodies below are the current ones word for word; only the language changes.
-- Test: supabase/tests/module_check_speed_test.sql.

create or replace function private.org_granted_modules_raw(org uuid)
returns setof text
language plpgsql stable security definer set search_path = ''
as $$
begin
  return query
  select se.module_key
  from public.subscription_entitlements se
  where se.organisation_id = org and se.kind = 'module'
    and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
  union
  select unnest(p.module_keys)
  from public.subscription_entitlements se
  join public.plans p on p.key = se.package_key
  where se.organisation_id = org and se.kind = 'package'
    and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now());
end;
$$;

create or replace function private.person_module_ok(org uuid, person uuid, module text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return (
    select not coalesce((select md.department_scoped from public.modules md where md.key = module), true)
      or exists (
        select 1
        from public.memberships m
        where m.organisation_id = org and m.user_id = person and m.status = 'active'
          and (
            exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                    and rp.permission_key in ('locations.access_all', 'departments.access_all'))
            or not exists (
              select 1 from public.employee_assignments ea
              join public.locations l on l.id = ea.location_id and l.archived_at is null
              left join public.departments d on d.id = ea.department_id
              where ea.membership_id = m.id and (ea.department_id is null or d.archived_at is null))
            or exists (
              select 1 from public.employee_assignments ea
              join public.locations l on l.id = ea.location_id and l.archived_at is null
              left join public.departments d on d.id = ea.department_id
              where ea.membership_id = m.id
                and (ea.department_id is null
                     or (d.archived_at is null
                         and (not exists (select 1 from public.department_modules dm
                                          where dm.department_id = ea.department_id)
                              or exists (select 1 from public.department_modules dm
                                         where dm.department_id = ea.department_id
                                           and dm.module_key = module)))))
          )
      )
  );
end;
$$;

create or replace function private.module_enabled(org uuid, module text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return exists (
    select 1
    from public.organisation_modules om
    where om.organisation_id = org
      and om.module_key = module
      and om.disabled_at is null
  ) and module in (select private.org_granted_modules(org));
end;
$$;

create or replace function private.module_member(org uuid, module text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return private.is_org_member(org)
    and private.module_enabled(org, module)
    and private.person_module_ok(org, (select auth.uid()), module);
end;
$$;

create or replace function private.rls_module_orgs(p_module text)
returns setof uuid
language plpgsql stable security definer set search_path = ''
as $$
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
    and p_module in (select private.org_granted_modules(m.organisation_id))
    and private.person_module_ok(m.organisation_id, m.user_id, p_module);
end;
$$;
