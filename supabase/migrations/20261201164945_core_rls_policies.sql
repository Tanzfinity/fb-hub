-- F&B Hub · Phase 1 · Row Level Security policies and explicit grants
--
-- Rules:
--   * anon gets nothing.
--   * authenticated gets only the privileges listed here (column-level where
--     some columns must never change, e.g. organisation_id).
--   * Rows are visible only inside the caller's organisations.
--   * Writes need a permission key; role changes also need the caller to hold
--     every permission of the role involved (no privilege escalation).
--   * No DELETE on core records in Phase 1: archive instead.

-- organisations ----------------------------------------------------------------
grant select on public.organisations to authenticated;
grant update (name, business_types, timezone, locale, onboarding_completed_at)
  on public.organisations to authenticated;

create policy "Members can view their organisations"
  on public.organisations for select to authenticated
  using ((select private.is_org_member(id)));

create policy "Managers of the organisation can update it"
  on public.organisations for update to authenticated
  using ((select private.has_permission(id, 'org.manage')))
  with check ((select private.has_permission(id, 'org.manage')));

-- Organisations are created only through public.create_organisation().

-- profiles ---------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, preferred_name, preferred_locale, avatar_path)
  on public.profiles to authenticated;

create policy "Users can view their own profile and colleagues' profiles"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.shares_organisation_with(id)));

create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- locations --------------------------------------------------------------------
grant select on public.locations to authenticated;
grant insert (organisation_id, name, address_line1, address_line2, town, postcode, phone, timezone)
  on public.locations to authenticated;
grant update (name, address_line1, address_line2, town, postcode, phone, timezone, archived_at)
  on public.locations to authenticated;

create policy "Members can view locations they can access"
  on public.locations for select to authenticated
  using ((select private.can_access_location(organisation_id, id)));

create policy "Location managers can add locations"
  on public.locations for insert to authenticated
  with check ((select private.has_permission(organisation_id, 'locations.manage')));

create policy "Location managers can update locations"
  on public.locations for update to authenticated
  using ((select private.has_permission(organisation_id, 'locations.manage')))
  with check ((select private.has_permission(organisation_id, 'locations.manage')));

-- departments ------------------------------------------------------------------
grant select on public.departments to authenticated;
grant insert (organisation_id, location_id, name, kind) on public.departments to authenticated;
grant update (name, kind, archived_at) on public.departments to authenticated;

create policy "Members can view departments they can access"
  on public.departments for select to authenticated
  using (
    case when location_id is null then (select private.is_org_member(organisation_id))
         else (select private.can_access_location(organisation_id, location_id)) end
  );

create policy "Location managers can add departments"
  on public.departments for insert to authenticated
  with check ((select private.has_permission(organisation_id, 'locations.manage')));

create policy "Location managers can update departments"
  on public.departments for update to authenticated
  using ((select private.has_permission(organisation_id, 'locations.manage')))
  with check ((select private.has_permission(organisation_id, 'locations.manage')));

-- outlets ----------------------------------------------------------------------
grant select on public.outlets to authenticated;
grant insert (organisation_id, location_id, department_id, name) on public.outlets to authenticated;
grant update (name, department_id, archived_at) on public.outlets to authenticated;

create policy "Members can view outlets they can access"
  on public.outlets for select to authenticated
  using ((select private.can_access_location(organisation_id, location_id)));

create policy "Location managers can add outlets"
  on public.outlets for insert to authenticated
  with check ((select private.has_permission(organisation_id, 'locations.manage')));

create policy "Location managers can update outlets"
  on public.outlets for update to authenticated
  using ((select private.has_permission(organisation_id, 'locations.manage')))
  with check ((select private.has_permission(organisation_id, 'locations.manage')));

-- roles ------------------------------------------------------------------------
grant select on public.roles to authenticated;
grant insert (organisation_id, key, name, description) on public.roles to authenticated;
grant update (name, description, archived_at) on public.roles to authenticated;

create policy "Members can view roles"
  on public.roles for select to authenticated
  using ((select private.is_org_member(organisation_id)));

create policy "Role managers can create custom roles"
  on public.roles for insert to authenticated
  with check (not is_system and (select private.has_permission(organisation_id, 'roles.manage')));

create policy "Role managers can edit custom roles"
  on public.roles for update to authenticated
  using (not is_system and (select private.has_permission(organisation_id, 'roles.manage'))
         and (select private.holds_all_role_permissions(id)))
  with check (not is_system and (select private.has_permission(organisation_id, 'roles.manage')));

-- role_permissions -------------------------------------------------------------
grant select, delete on public.role_permissions to authenticated;
grant insert (organisation_id, role_id, permission_key) on public.role_permissions to authenticated;

create policy "Members can view role permissions"
  on public.role_permissions for select to authenticated
  using ((select private.is_org_member(organisation_id)));

-- You may only grant permissions you hold yourself, and never to system roles.
create policy "Role managers can grant permissions they hold to custom roles"
  on public.role_permissions for insert to authenticated
  with check (
    (select private.has_permission(organisation_id, 'roles.manage'))
    and (select private.has_permission(organisation_id, permission_key))
    and not exists (select 1 from public.roles r where r.id = role_id and r.is_system)
  );

create policy "Role managers can remove permissions from custom roles"
  on public.role_permissions for delete to authenticated
  using (
    (select private.has_permission(organisation_id, 'roles.manage'))
    and (select private.has_permission(organisation_id, permission_key))
    and not exists (select 1 from public.roles r where r.id = role_id and r.is_system)
  );

-- memberships ------------------------------------------------------------------
grant select on public.memberships to authenticated;
grant update (role_id, status) on public.memberships to authenticated;

create policy "Members can view memberships of their organisations"
  on public.memberships for select to authenticated
  using ((select private.is_org_member(organisation_id)));

-- Changing someone's role or status requires people.manage, and the caller must
-- hold every permission of both the current role and the new role. Nobody can
-- change their own membership.
create policy "People managers can change roles they fully hold"
  on public.memberships for update to authenticated
  using (
    user_id <> (select auth.uid())
    and (select private.has_permission(organisation_id, 'people.manage'))
    and (select private.holds_all_role_permissions(role_id))
  )
  with check (
    user_id <> (select auth.uid())
    and (select private.has_permission(organisation_id, 'people.manage'))
    and (select private.holds_all_role_permissions(role_id))
  );

-- New memberships arrive through create_organisation() now and invitations in Phase 2.

-- employee_assignments ---------------------------------------------------------
grant select, delete on public.employee_assignments to authenticated;
grant insert (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
  on public.employee_assignments to authenticated;
grant update (department_id, job_title, is_primary) on public.employee_assignments to authenticated;

create policy "Members can view assignments in their organisations"
  on public.employee_assignments for select to authenticated
  using ((select private.is_org_member(organisation_id)));

create policy "People managers can add assignments"
  on public.employee_assignments for insert to authenticated
  with check ((select private.has_permission(organisation_id, 'people.manage')));

create policy "People managers can update assignments"
  on public.employee_assignments for update to authenticated
  using ((select private.has_permission(organisation_id, 'people.manage')))
  with check ((select private.has_permission(organisation_id, 'people.manage')));

create policy "People managers can remove assignments"
  on public.employee_assignments for delete to authenticated
  using ((select private.has_permission(organisation_id, 'people.manage')));

-- organisation_modules ---------------------------------------------------------
grant select on public.organisation_modules to authenticated;
grant insert (organisation_id, module_key) on public.organisation_modules to authenticated;
grant update (disabled_at) on public.organisation_modules to authenticated;

create policy "Members can view enabled modules"
  on public.organisation_modules for select to authenticated
  using ((select private.is_org_member(organisation_id)));

-- Only modules whose catalogue status is 'available' can be switched on.
create policy "Module managers can enable available modules"
  on public.organisation_modules for insert to authenticated
  with check (
    (select private.has_permission(organisation_id, 'modules.manage'))
    and exists (select 1 from public.modules m where m.key = module_key and m.status = 'available')
  );

create policy "Module managers can disable or re-enable modules"
  on public.organisation_modules for update to authenticated
  using ((select private.has_permission(organisation_id, 'modules.manage')))
  with check ((select private.has_permission(organisation_id, 'modules.manage')));

-- subscription_entitlements ----------------------------------------------------
-- Read-only for clients. Written only by trusted server processes (future billing).
grant select on public.subscription_entitlements to authenticated;

create policy "Billing managers can view entitlements"
  on public.subscription_entitlements for select to authenticated
  using ((select private.has_permission(organisation_id, 'billing.manage')));
