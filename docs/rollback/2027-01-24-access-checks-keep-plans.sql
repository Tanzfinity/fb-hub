-- Rollback of 20270124010000_access_checks_keep_plans.sql: the earlier definitions, word for word.

CREATE OR REPLACE FUNCTION private.has_permission(org uuid, perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  );
$function$;

CREATE OR REPLACE FUNCTION private.is_org_member(org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.archived_at is null
      and o.suspended_at is null
  );
$function$;

CREATE OR REPLACE FUNCTION private.my_membership(org uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.id from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
$function$;

CREATE OR REPLACE FUNCTION private.my_permission_keys(org uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(distinct rp.permission_key), '{}')
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.organisation_id = org
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and o.archived_at is null
    and o.suspended_at is null;
$function$;

CREATE OR REPLACE FUNCTION private.shares_organisation_with(other_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.organisation_id = mine.organisation_id
    join public.organisations o on o.id = mine.organisation_id and o.suspended_at is null
    where mine.user_id = (select auth.uid())
      and mine.status = 'active'
      and theirs.user_id = other_user
  );
$function$;

CREATE OR REPLACE FUNCTION private.can_access_location(org uuid, loc uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    );
$function$;

CREATE OR REPLACE FUNCTION private.can_manage_department(org uuid, loc uuid, dept uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  );
$function$;

CREATE OR REPLACE FUNCTION private.org_today(org uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (now() at time zone coalesce((select timezone from public.organisations where id = org), 'Europe/London'))::date;
$function$;

CREATE OR REPLACE FUNCTION private.sop_ack_required(p_version uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  );
$function$;

CREATE OR REPLACE FUNCTION private.briefing_audience(org uuid, loc uuid, dept uuid, person uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  );
$function$;

CREATE OR REPLACE FUNCTION private.module_enabled(org uuid, module text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return exists (
    select 1
    from public.organisation_modules om
    where om.organisation_id = org
      and om.module_key = module
      and om.disabled_at is null
  ) and module in (select private.org_granted_modules(org));
end;
$function$;

CREATE OR REPLACE FUNCTION private.rls_module_orgs(p_module text)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

drop function private.org_module_granted(uuid, text);
