-- Taventra Hub · Roll back of the owner's decisions of 30/12/2026 (20270118030010 and later).
-- Put the app back to its earlier version first: the screens call functions that this takes away.
-- Run from the top: the last migration comes off first.

-- 20270118030070_demos_stay_inside
drop function private.demo_stays_inside() cascade;

-- 20270118030060_shared_demo_read_only
CREATE OR REPLACE FUNCTION public.workspace_context(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with me as (
    select (select auth.uid()) as uid
  ),
  org as (
    select o.* from public.organisations o
    where o.slug = lower(p_slug) and o.archived_at is null
  ),
  membership as (
    select m.id, m.role_id, r.key as role_key, r.name as role_name
    from public.memberships m
    join org on org.id = m.organisation_id
    join me on m.user_id = me.uid
    join public.roles r on r.id = m.role_id and r.organisation_id = m.organisation_id
    where m.status = 'active'
  ),
  mods as (
    select private.workspace_modules(org.id) as j from org
  ),
  perms as (
    select array_agg(rp.permission_key) as keys
    from public.role_permissions rp join membership on rp.role_id = membership.role_id
  ),
  assignments as (
    select ea.location_id, ea.department_id, ea.job_position_id
    from public.employee_assignments ea join membership on ea.membership_id = membership.id
  ),
  -- Departments this person can see (departments RLS), not archived.
  visible_departments as (
    select d.id, d.location_id from public.departments d join org on d.organisation_id = org.id
    where d.archived_at is null
  ),
  -- 20261210600200: the departments the person runs, by the single level rule (empty below
  -- department level; private.workspace_managed_departments, under the caller's RLS).
  managed as (
    select x.id from org, private.workspace_managed_departments(org.id) as x(id)
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((select to_jsonb(keys) from perms where keys is not null), '[]'::jsonb),
    'modules', coalesce((select j -> 'modules' from mods), '[]'::jsonb),
    'org_modules', coalesce((select j -> 'org_modules' from mods), '[]'::jsonb),
    'granted_modules', coalesce((select j -> 'granted_modules' from mods), '[]'::jsonb),
    'plan', (select j -> 'plan' from mods),
    'profile', (
      select jsonb_build_object('full_name', p.full_name, 'preferred_name', p.preferred_name)
      from public.profiles p join me on p.id = me.uid),
    'organisations', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug) order by o.name)
      from public.organisations o where o.archived_at is null), '[]'::jsonb),
    'unread', (
      select count(*) from public.notifications n join org on org.id = n.organisation_id
      join me on n.recipient_id = me.uid where n.read_at is null),
    'assigned_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a), '[]'::jsonb),
    'department_ids', coalesce((
      select jsonb_agg(distinct a.department_id) from assignments a
      join visible_departments vd on vd.id = a.department_id), '[]'::jsonb),
    'department_kinds', coalesce((
      select jsonb_agg(distinct d.kind) from assignments a
      join public.departments d on d.id = a.department_id
      join visible_departments vd on vd.id = d.id), '[]'::jsonb),
    'whole_property_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a where a.department_id is null), '[]'::jsonb),
    'managed_department_ids', coalesce((select jsonb_agg(id order by id) from managed), '[]'::jsonb),
    'job_positions', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id)
      from public.job_positions p
      where p.id in (select a.job_position_id from assignments a)), '[]'::jsonb),
    -- 20261210600200: the single level rule (private.workspace_level).
    'workspace_level', (select private.workspace_level(org.id) from org),
    -- 20261217090000: properties and policy acceptances for the shell.
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'created_at', l.created_at)
                       order by l.name, l.id)
      from public.locations l join org on l.organisation_id = org.id
      where l.archived_at is null), '[]'::jsonb),
    'aup_versions', coalesce((
      select jsonb_agg(distinct la.version)
      from public.legal_acceptances la join me on la.user_id = me.uid
      where la.document = 'acceptable-use-policy'), '[]'::jsonb),
    -- 20270105100000: this session still has to pass two-step sign-in. Never in a demo (20270118030050).
    'two_step_pending', (select not org.is_demo and private.two_step_pending() from org)
  ) end;
$function$;

drop policy "Nothing is uploaded to the shared demo's staff records" on storage.objects;
drop function private.shared_demo_read_only() cascade;
drop function private.shared_demo();

-- 20270118030050_two_step_not_in_demos
CREATE OR REPLACE FUNCTION private.fin_can(p_org uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(p_org, 'finance')
    and private.has_permission(p_org, p_perm)
    and private.session_is_aal2();
$function$;

CREATE OR REPLACE FUNCTION private.fin_sees_pay(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when private.module_enabled(p_org, 'hr_pay') then private.hr_can(p_org, 'pay.manage')
              else private.is_org_member(p_org) and private.has_permission(p_org, 'pay.manage') and private.session_is_aal2() end;
$function$;

CREATE OR REPLACE FUNCTION private.hr_can(org uuid, perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(org, 'hr_pay')
    and private.has_permission(org, perm)
    and private.session_is_aal2();
$function$;

CREATE OR REPLACE FUNCTION private.hr_interview_for(p_id uuid)
 RETURNS private.hr_interviews
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i private.hr_interviews;
begin
  select x.* into i from private.hr_interviews x join private.hr_applicants a on a.id = x.applicant_id and a.decided_on is null
  join private.hr_scores s on s.interview_id = x.id and s.membership_id = private.my_membership(x.organisation_id)
  where x.id = p_id and not x.cancelled and private.hr_part_on(x.organisation_id, 'applicants') and private.module_member(x.organisation_id, 'hr_pay') and private.session_is_aal2()
    and not private.hr_applicant_is(a, (select auth.uid()));
  if i.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  return i;
end;
$function$;

CREATE OR REPLACE FUNCTION private.require_spa_consult(p_org uuid, p_appt uuid)
 RETURNS spa_appointments
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.spa_appointments;
begin
  select * into a from public.spa_appointments x where x.id = p_appt and x.organisation_id = p_org;
  if a.id is null or not private.session_is_aal2()
     or not coalesce(private.spa_can_at(p_org, a.location_id, a.department_id, 'spa.consult'), false) then
    raise exception 'You cannot open this consultation.' using errcode = '42501';
  end if;
  return a;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_my_interviews(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_org is null or not private.module_member(p_org, 'hr_pay') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'on_date', i.on_date, 'at_time', to_char(i.at_time, 'HH24:MI'), 'place', i.place, 'job', j.name,
        'name', case when private.session_is_aal2() then a.name end, 'given', s.given_at is not null) order by i.on_date, i.at_time, i.id), '[]')
    from private.hr_scores s join private.hr_interviews i on i.id = s.interview_id and not i.cancelled
    join private.hr_applicants a on a.id = i.applicant_id and a.decided_on is null join private.hr_vacancies v on v.id = a.vacancy_id join public.job_positions j on j.id = v.position_id
    where s.organisation_id = p_org and s.membership_id = private.my_membership(p_org) and not private.hr_applicant_is(a, (select auth.uid())));
end;
$function$;

CREATE OR REPLACE FUNCTION public.integration_delete_connection(p_connection uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
begin
  if not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to remove a connection.' using errcode = '42501';
  end if;
  delete from vault.secrets s where s.id in (v.credential_secret_id, v.webhook_secret_id);
  delete from public.integration_connections where id = v.id;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'deleted', 'provider', v.provider));
end;
$function$;

CREATE OR REPLACE FUNCTION public.integration_rotate_webhook_secret(p_connection uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
  v_value text := encode(extensions.gen_random_bytes(32), 'hex');
  v_secret uuid;
begin
  if not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to change the signing secret.' using errcode = '42501';
  end if;
  if not exists (select 1 from private.integration_providers p where p.key = v.provider and p.supports_webhooks) then
    raise exception 'This system does not send updates to Taventra Hub.' using errcode = 'P0001';
  end if;
  if v.webhook_secret_id is not null
     and exists (select 1 from vault.secrets s where s.id = v.webhook_secret_id) then
    perform vault.update_secret(v.webhook_secret_id, v_value);
  else
    v_secret := vault.create_secret(v_value, 'integration_webhook_' || p_connection::text,
                                    'Taventra Hub: integration webhook signing secret');
    update public.integration_connections set webhook_secret_id = v_secret where id = v.id;
  end if;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'webhook_secret_rotated'));
  return v_value;
end;
$function$;

CREATE OR REPLACE FUNCTION public.integration_set_credential(p_connection uuid, p_secret text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
  v_name text := 'integration_credential_' || p_connection::text;
  v_secret uuid;
begin
  if not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to store a credential.' using errcode = '42501';
  end if;
  if p_secret is null or char_length(p_secret) not between 1 and 4000 then
    raise exception 'Enter the credential.' using errcode = 'P0001';
  end if;
  if v.credential_secret_id is not null
     and exists (select 1 from vault.secrets s where s.id = v.credential_secret_id) then
    perform vault.update_secret(v.credential_secret_id, p_secret);
  else
    v_secret := vault.create_secret(p_secret, v_name, 'Taventra Hub: integration connection credential');
    update public.integration_connections set credential_secret_id = v_secret where id = v.id;
  end if;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'credential_set'));
end;
$function$;

CREATE OR REPLACE FUNCTION public.pms_save_connection(p_location uuid, p_mode text, p_site_id text, p_interface_id integer, p_operator_code text, p_password text, p_endpoint_key text, p_rooms_to_sell integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_pms_manage(p_location);
  v_id uuid;
  v_site text := nullif(btrim(p_site_id), '');
  v_operator text := nullif(btrim(p_operator_code), '');
  v_endpoint text := nullif(btrim(p_endpoint_key), '');
  v_has_password boolean;
begin
  if p_password is not null and not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to set the hotel system password.' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('practice', 'live') then
    raise exception 'Choose practice or live.' using errcode = 'P0001';
  end if;
  if p_rooms_to_sell is not null and p_rooms_to_sell not between 1 and 5000 then
    raise exception 'Rooms to sell must be between 1 and 5,000.' using errcode = 'P0001';
  end if;
  if v_endpoint is not null and not exists (select 1 from private.pms_endpoints e where e.key = v_endpoint) then
    raise exception 'Choose an endpoint from the list.' using errcode = 'P0001';
  end if;
  if (v_site is not null and char_length(v_site) > 40)
     or (v_operator is not null and char_length(v_operator) > 40)
     or (p_interface_id is not null and p_interface_id < 1)
     or (p_password is not null and char_length(p_password) not between 1 and 200) then
    raise exception 'Check the connection details and try again.' using errcode = 'P0001';
  end if;

  select c.id into v_id from public.pms_connections c where c.location_id = p_location for update;
  v_has_password := p_password is not null
    or (v_id is not null and exists (select 1 from private.pms_credentials pc where pc.connection_id = v_id));
  if p_mode = 'live' and (v_site is null or p_interface_id is null or v_operator is null
                          or v_endpoint is null or not v_has_password) then
    raise exception 'Live mode needs the site, interface, operator code, password and endpoint.' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.pms_connections (organisation_id, location_id, provider, mode, site_id, interface_id,
                                        operator_code, endpoint_key, rooms_to_sell, created_by)
    values (v_org, p_location, 'rezlynx', p_mode, v_site, p_interface_id, v_operator, v_endpoint,
            p_rooms_to_sell, (select auth.uid()))
    returning id into v_id;
  else
    update public.pms_connections
    set mode = p_mode, site_id = v_site, interface_id = p_interface_id, operator_code = v_operator,
        endpoint_key = v_endpoint, rooms_to_sell = p_rooms_to_sell, enabled = true,
        last_status = null, last_error_code = null
    where id = v_id;
    -- new details: a later failure may alert again
    delete from private.pms_sync_alerts where connection_id = v_id;
  end if;

  if p_password is not null then
    insert into private.pms_credentials (connection_id, password_enc, updated_at)
    values (v_id, extensions.pgp_sym_encrypt(p_password, private.pms_key()), now())
    on conflict (connection_id) do update
      set password_enc = excluded.password_enc, updated_at = now();
  end if;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v_org, (select auth.uid()), 'event', 'pms_connection', v_id,
          jsonb_build_object('what', 'saved', 'location_id', p_location, 'mode', p_mode, 'site_id', v_site,
                             'interface_id', p_interface_id, 'endpoint_key', v_endpoint,
                             'rooms_to_sell', p_rooms_to_sell, 'password_changed', p_password is not null));
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spa_consult_log(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(at timestamp with time zone, action text, appointment_id uuid, actor_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.module_member(p_org, 'spa') and private.has_permission(p_org, 'audit.view')
          and private.session_is_aal2()
          and exists (select 1 from private.rls_spa_locations() x where x.organisation_id = p_org)) then
    raise exception 'You cannot read the consultation log.' using errcode = '42501';
  end if;
  return query
    select l.at, l.action, l.appointment_id, coalesce(p.full_name, '')
    from private.spa_access_log l
    left join public.profiles p on p.id = l.actor_id
    where l.organisation_id = p_org
      and (l.at at time zone 'Europe/London')::date between p_from and p_to
      and (p_org in (select private.rls_all_department_orgs())
           or exists (select 1 from public.spa_appointments a
                      where a.id = l.appointment_id
                        and (a.organisation_id, a.location_id) in (select x.organisation_id, x.location_id
                                                                   from private.rls_spa_locations() x))
           or exists (select 1 from public.spa_bookings b
                      where b.id = l.booking_id
                        and (b.organisation_id, b.location_id) in (select x.organisation_id, x.location_id
                                                                   from private.rls_spa_locations() x)))
    order by l.at desc, l.id desc
    limit 1000;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spa_set_consultations(p_org uuid, p_location uuid, p_enabled boolean, p_retention_months integer, p_dpia_signed_off boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.spa_require_manage(p_org, p_location);
  if not private.session_is_aal2() then
    raise exception 'Sign in with two steps to change consultations.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org) then
    raise exception 'Save the spa settings first.' using errcode = '55000';
  end if;
  if coalesce(p_enabled, false) then
    if not coalesce(p_dpia_signed_off, false) then
      raise exception 'Record the DPIA sign-off first.' using errcode = '22023';
    end if;
    if p_retention_months is null or p_retention_months not between 1 and 120 then
      raise exception 'Choose how long to keep answers (1 to 120 months).' using errcode = '22023';
    end if;
    update public.spa_settings
    set consult_enabled = true, consult_retention_months = p_retention_months,
        dpia_signed_off_at = now(), dpia_signed_off_by = (select auth.uid())
    where location_id = p_location and organisation_id = p_org;
  else
    update public.spa_settings set consult_enabled = false
    where location_id = p_location and organisation_id = p_org;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_two_step_pending()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select private.two_step_pending();
$function$;

CREATE OR REPLACE FUNCTION public.workspace_context(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with me as (
    select (select auth.uid()) as uid
  ),
  org as (
    select o.* from public.organisations o
    where o.slug = lower(p_slug) and o.archived_at is null
  ),
  membership as (
    select m.id, m.role_id, r.key as role_key, r.name as role_name
    from public.memberships m
    join org on org.id = m.organisation_id
    join me on m.user_id = me.uid
    join public.roles r on r.id = m.role_id and r.organisation_id = m.organisation_id
    where m.status = 'active'
  ),
  mods as (
    select private.workspace_modules(org.id) as j from org
  ),
  perms as (
    select array_agg(rp.permission_key) as keys
    from public.role_permissions rp join membership on rp.role_id = membership.role_id
  ),
  assignments as (
    select ea.location_id, ea.department_id, ea.job_position_id
    from public.employee_assignments ea join membership on ea.membership_id = membership.id
  ),
  -- Departments this person can see (departments RLS), not archived.
  visible_departments as (
    select d.id, d.location_id from public.departments d join org on d.organisation_id = org.id
    where d.archived_at is null
  ),
  -- 20261210600200: the departments the person runs, by the single level rule (empty below
  -- department level; private.workspace_managed_departments, under the caller's RLS).
  managed as (
    select x.id from org, private.workspace_managed_departments(org.id) as x(id)
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((select to_jsonb(keys) from perms where keys is not null), '[]'::jsonb),
    'modules', coalesce((select j -> 'modules' from mods), '[]'::jsonb),
    'org_modules', coalesce((select j -> 'org_modules' from mods), '[]'::jsonb),
    'granted_modules', coalesce((select j -> 'granted_modules' from mods), '[]'::jsonb),
    'plan', (select j -> 'plan' from mods),
    'profile', (
      select jsonb_build_object('full_name', p.full_name, 'preferred_name', p.preferred_name)
      from public.profiles p join me on p.id = me.uid),
    'organisations', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug) order by o.name)
      from public.organisations o where o.archived_at is null), '[]'::jsonb),
    'unread', (
      select count(*) from public.notifications n join org on org.id = n.organisation_id
      join me on n.recipient_id = me.uid where n.read_at is null),
    'assigned_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a), '[]'::jsonb),
    'department_ids', coalesce((
      select jsonb_agg(distinct a.department_id) from assignments a
      join visible_departments vd on vd.id = a.department_id), '[]'::jsonb),
    'department_kinds', coalesce((
      select jsonb_agg(distinct d.kind) from assignments a
      join public.departments d on d.id = a.department_id
      join visible_departments vd on vd.id = d.id), '[]'::jsonb),
    'whole_property_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a where a.department_id is null), '[]'::jsonb),
    'managed_department_ids', coalesce((select jsonb_agg(id order by id) from managed), '[]'::jsonb),
    'job_positions', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id)
      from public.job_positions p
      where p.id in (select a.job_position_id from assignments a)), '[]'::jsonb),
    -- 20261210600200: the single level rule (private.workspace_level).
    'workspace_level', (select private.workspace_level(org.id) from org),
    -- 20261217090000: properties and policy acceptances for the shell.
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'created_at', l.created_at)
                       order by l.name, l.id)
      from public.locations l join org on l.organisation_id = org.id
      where l.archived_at is null), '[]'::jsonb),
    'aup_versions', coalesce((
      select jsonb_agg(distinct la.version)
      from public.legal_acceptances la join me on la.user_id = me.uid
      where la.document = 'acceptable-use-policy'), '[]'::jsonb),
    -- 20270105100000: this session still has to pass two-step sign-in.
    'two_step_pending', (select private.two_step_pending())
  ) end;
$function$;

drop function public.my_sign_in_is_shared();
drop function private.two_step_owed();
drop function private.two_step_ok(uuid);

-- 20270118030040_changes_dpia
CREATE OR REPLACE FUNCTION public.hr_setup(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s private.hr_settings;
  v_all boolean;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then
    raise exception 'You cannot see HR set-up.' using errcode = '42501';
  end if;
  s := private.hr_settings_of(p_org);
  v_all := private.has_permission(p_org, 'locations.access_all');
  return jsonb_build_object(
    'version', s.version,
    'can_edit', v_all,
    'can_switch_approvals', v_all and private.has_permission(p_org, 'hr.approve'),
    'updated_at', s.updated_at,
    -- switching the second person for pay changes off takes two people: who else could confirm, and the question that waits
    'second_off', jsonb_build_object(
      'can_ask', (select auth.uid()) in (select private.hr_second_off_people(p_org)),
      'others', case when v_all then (select coalesce(jsonb_agg(private.person_name(p.preferred_name, p.full_name) order by lower(private.person_name(p.preferred_name, p.full_name)), p.id), '[]'::jsonb)
                 from private.hr_second_off_people(p_org) u join public.profiles p on p.id = u where u <> (select auth.uid())) else '[]'::jsonb end,
      'waiting', case when v_all then (select jsonb_build_object('id', w.id, 'asked_at', w.asked_at, 'mine', w.asked_by is not distinct from (select auth.uid()),
                          'by_name', private.person_name(p.preferred_name, p.full_name))
                 from private.hr_second_off w left join public.profiles p on p.id = w.asked_by where w.organisation_id = p_org and w.state = 'waiting') end),
    'settings', jsonb_build_object(
      -- somebody limited to some properties sees the choices, not the names of people elsewhere
      'report_readers', case when v_all then to_jsonb(s.report_readers) else '[]'::jsonb end,
      'outside_name', s.outside_name, 'outside_phone', s.outside_phone,
      'reports_without_name', s.reports_without_name,
      'dpia', (select coalesce(jsonb_object_agg(e.key, jsonb_build_object('on', e.value -> 'on', 'recorded_at', e.value -> 'recorded_at',
                 'by_name', private.person_name(p.preferred_name, p.full_name))), '{}'::jsonb)
               from jsonb_each(s.dpia) e left join public.profiles p on p.id = (e.value ->> 'by')::uuid),
      'parts', (select jsonb_object_agg(x, x = any (s.parts_on)) from unnest('{cases,accidents,surveys,applicants}'::text[]) x),
      'vacancy_approval', s.vacancy_approval, 'job_page', s.job_page, 'pay_second_person', s.pay_second_person,
      'tips_by', s.tips_by, 'tips_way', s.tips_way, 'one_to_one_every_weeks', s.one_to_one_every_weeks,
      'share_one_to_ones', s.share_one_to_ones, 'service_reminder', s.service_reminder, 'service_reminder_days', s.service_reminder_days,
      'key_figures', s.key_figures, 'thanks_seen_by', s.thanks_seen_by,
      'survey_min_answers', s.survey_min_answers, 'survey_written', s.survey_written, 'help_lines', s.help_lines),
    'speak_up_on', private.hr_part_on(p_org, 'speak_up'),
    -- the chosen readers who still count
    'readers', case when v_all then (select coalesce(jsonb_agg(r), '[]'::jsonb) from private.hr_report_readers(p_org) r) else '[]'::jsonb end,
    -- who can be chosen: people who may handle cases
    'people', case when v_all then (
        select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name))
                                  order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]'::jsonb)
        from public.memberships m
        join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases'
        left join public.profiles p on p.id = m.user_id
        where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null) else '[]'::jsonb end,
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]'::jsonb)
                  from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'retention', (select jsonb_agg(jsonb_build_object('kind', k.kind, 'months', private.hr_keep_months(p_org, k.kind),
                    'starts_as', k.default_months, 'least', k.min_months, 'most', k.max_months, 'by_law', k.law_line is not null)
                    order by k.sort)
                  from private.hr_retention_kinds k));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_save_setup(p_org uuid, p_seen integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_allowed constant text[] := '{report_readers,outside_name,outside_phone,reports_without_name,dpia,parts,vacancy_approval,job_page,pay_second_person,tips_by,tips_way,one_to_one_every_weeks,share_one_to_ones,service_reminder,service_reminder_days,key_figures,thanks_seen_by,survey_min_answers,survey_written,help_lines,retention}';
  c_parts constant text[] := '{cases,accidents,surveys,applicants}';
  c_figures constant text[] := '{checks_on_time,procedures_read,certificates_in_date,issues_on_time,bookings_served,rooms_finished}';
  c_check constant text := 'Please check the details and try again.';
  v_uid constant uuid := (select auth.uid());
  s private.hr_settings;
  o private.hr_settings;
  k text; v jsonb; e record; r record; n integer; v_day date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change HR set-up.' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 60000 then raise exception '%', c_check using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k <> all (c_allowed) then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  insert into private.hr_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.hr_settings where organisation_id = p_org for update;
  if p_seen is distinct from s.version then
    raise exception 'Somebody else changed HR set-up in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  o := s;

  -- yes or no
  foreach k in array '{reports_without_name,vacancy_approval,pay_second_person,share_one_to_ones,service_reminder,survey_written}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;
  -- whole numbers
  foreach k in array '{one_to_one_every_weeks,service_reminder_days,survey_min_answers}'::text[] loop
    if p_payload ? k and not (jsonb_typeof(p_payload -> k) = 'number' and p_payload ->> k ~ '^[0-9]{1,3}$')
       and not (k = 'one_to_one_every_weeks' and jsonb_typeof(p_payload -> k) = 'null') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
  end loop;
  -- words
  foreach k in array '{outside_name,outside_phone,tips_by,tips_way,thanks_seen_by}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) not in ('string', 'null') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  if p_payload ? 'reports_without_name' then s.reports_without_name := (p_payload ->> 'reports_without_name')::boolean; end if;
  if p_payload ? 'vacancy_approval' then s.vacancy_approval := (p_payload ->> 'vacancy_approval')::boolean; end if;
  if p_payload ? 'pay_second_person' then s.pay_second_person := (p_payload ->> 'pay_second_person')::boolean; end if;
  if (o.vacancy_approval and not s.vacancy_approval or o.pay_second_person and not s.pay_second_person)
     and not private.has_permission(p_org, 'hr.approve') then
    raise exception 'Only somebody who may approve can switch an approval off.' using errcode = '42501';
  end if;
  if o.pay_second_person and not s.pay_second_person then
    raise exception 'Switching off the second person for pay changes takes two people. Ask for it in HR set-up.' using errcode = 'P0001';
  end if;
  if p_payload ? 'service_reminder' then s.service_reminder := (p_payload ->> 'service_reminder')::boolean; end if;
  if p_payload ? 'share_one_to_ones' then s.share_one_to_ones := (p_payload ->> 'share_one_to_ones')::boolean; end if;
  if p_payload ? 'survey_written' then s.survey_written := (p_payload ->> 'survey_written')::boolean; end if;
  if p_payload ? 'one_to_one_every_weeks' then
    s.one_to_one_every_weeks := (p_payload ->> 'one_to_one_every_weeks')::integer;
    if s.one_to_one_every_weeks not between 1 and 52 then raise exception 'Choose 1 to 52 weeks between one-to-ones.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'service_reminder_days' then
    s.service_reminder_days := (p_payload ->> 'service_reminder_days')::integer;
    if s.service_reminder_days not between 1 and 150 then raise exception 'Choose 1 to 150 days for the six-month reminder.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'survey_min_answers' then
    s.survey_min_answers := (p_payload ->> 'survey_min_answers')::integer;
    if s.survey_min_answers not between 5 and 50 then raise exception 'Survey results need at least 5 answers (50 at most).' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'thanks_seen_by' then
    s.thanks_seen_by := p_payload ->> 'thanks_seen_by';
    if s.thanks_seen_by is null or s.thanks_seen_by not in ('person', 'team') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end if;

  if p_payload ? 'tips_by' then s.tips_by := nullif(p_payload ->> 'tips_by', ''); end if;
  if p_payload ? 'tips_way' then s.tips_way := nullif(p_payload ->> 'tips_way', ''); end if;
  if s.tips_by not in ('we', 'tronc') or s.tips_way not in ('hours', 'equal', 'points') then raise exception '%', c_check using errcode = 'P0001'; end if;
  if s.tips_way is not null and s.tips_by is distinct from 'we' then
    if p_payload ->> 'tips_way' is not null then
      raise exception 'With an independent tronc operator, the operator decides how tips are shared.' using errcode = 'P0001';
    end if;
    s.tips_way := null;
  end if;

  if p_payload ? 'outside_name' then s.outside_name := nullif(btrim(p_payload ->> 'outside_name'), ''); end if;
  if p_payload ? 'outside_phone' then s.outside_phone := nullif(btrim(p_payload ->> 'outside_phone'), ''); end if;
  if num_nonnulls(s.outside_name, s.outside_phone) = 1 or char_length(s.outside_name) not between 2 and 80 or s.outside_phone !~ '^[0-9+() ]{3,30}$' then
    raise exception 'Give the name and the phone number of the person outside the business.' using errcode = 'P0001';
  end if;

  if p_payload ? 'report_readers' then
    v := p_payload -> 'report_readers';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then raise exception '%', c_check using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct m.id), '{}') into s.report_readers
    from jsonb_array_elements_text(v) x
    join public.memberships m on m.id = private.try_uuid(x) and m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases';
    if cardinality(s.report_readers) <> jsonb_array_length(v) then
      raise exception 'Choose people who are allowed to handle cases, each one once.' using errcode = 'P0001';
    end if;
    if cardinality(s.report_readers) = 1 then
      raise exception 'Choose at least two people to receive confidential reports.' using errcode = 'P0001';
    end if;
  end if;

  -- the dates first, then the switches, so both can come together
  if p_payload ? 'dpia' then
    v := p_payload -> 'dpia';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each_text(v) loop
      if e.key <> all (c_parts) then raise exception '%', c_check using errcode = 'P0001'; end if;
      if nullif(e.value, '') is null then
        s.dpia := s.dpia - e.key;
      else
        begin v_day := e.value::date; exception when others then raise exception '%', c_check using errcode = 'P0001'; end;
        if v_day > private.org_today(p_org) or v_day < date '2018-05-25' then
          raise exception 'The date your DPIA was signed can''t be in the future.' using errcode = 'P0001';
        end if;
        if s.dpia -> e.key ->> 'on' is distinct from v_day::text then
          s.dpia := s.dpia || jsonb_build_object(e.key, jsonb_build_object('on', v_day, 'by', v_uid, 'recorded_at', now()));
        end if;
      end if;
    end loop;
  end if;
  if p_payload ? 'parts' then
    v := p_payload -> 'parts';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      if e.key <> all (c_parts) or jsonb_typeof(e.value) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
      s.parts_on := array_remove(s.parts_on, e.key);
      if e.value::boolean then s.parts_on := s.parts_on || e.key; end if;
    end loop;
  end if;
  foreach k in array s.parts_on loop
    if s.dpia -> k ->> 'on' is null then
      raise exception 'Record the date of your DPIA first. This part stays off without it.' using errcode = 'P0001';
    end if;
  end loop;

  if p_payload ? 'job_page' then
    v := p_payload -> 'job_page';
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'on') is distinct from 'boolean'
       or jsonb_typeof(coalesce(v -> 'text', '""')) <> 'string' or char_length(coalesce(v ->> 'text', '')) > 2000
       or jsonb_typeof(coalesce(v -> 'questions', '[]')) <> 'array' or jsonb_typeof(coalesce(v -> 'pictures', '[]')) <> 'array' then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(v -> 'questions', '[]')) > 5 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'questions', '[]')) q
         where jsonb_typeof(q) <> 'string' or char_length(btrim(q #>> '{}')) not between 3 and 200) then
      raise exception 'Up to 5 questions of your own, 3 to 200 characters each.' using errcode = 'P0001';
    end if;
    -- pictures: only files of this business with a made-up name; the store for them comes with the job page
    if jsonb_array_length(coalesce(v -> 'pictures', '[]')) > 6 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'pictures', '[]')) q
         where jsonb_typeof(q) <> 'string' or q #>> '{}' !~ ('^' || p_org || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')) then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if (v ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
      raise exception 'Switch on applicants first, with the date of your DPIA. The job page needs it.' using errcode = 'P0001';
    end if;
    s.job_page := jsonb_build_object('on', v -> 'on', 'text', btrim(coalesce(v ->> 'text', '')), 'pictures', coalesce(v -> 'pictures', '[]'),
      'questions', (select coalesce(jsonb_agg(btrim(q) order by i), '[]') from jsonb_array_elements_text(coalesce(v -> 'questions', '[]')) with ordinality x(q, i)));
  elsif (s.job_page ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
    s.job_page := s.job_page || '{"on": false}';
  end if;

  if p_payload ? 'key_figures' then
    v := p_payload -> 'key_figures';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    s.key_figures := '{}';
    for e in select * from jsonb_each(v) loop
      if jsonb_typeof(e.value) <> 'array' or exists (select 1 from jsonb_array_elements(e.value) f where f #>> '{}' <> all (c_figures))
         or not exists (select 1 from public.job_positions j where j.id = private.try_uuid(e.key) and j.organisation_id = p_org) then
        raise exception '%', c_check using errcode = 'P0001';
      end if;
      if jsonb_array_length(e.value) > 0 then
        s.key_figures := s.key_figures || jsonb_build_object(e.key, (select jsonb_agg(distinct f) from jsonb_array_elements(e.value) f));
      end if;
    end loop;
  end if;

  if p_payload ? 'help_lines' then
    v := p_payload -> 'help_lines';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 10 or exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'object') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if exists (select 1 from jsonb_array_elements(v) x
               where char_length(btrim(coalesce(x ->> 'name', ''))) not between 2 and 80
                  or coalesce(btrim(x ->> 'phone'), '') = '' and coalesce(btrim(x ->> 'web'), '') = ''
                  or coalesce(btrim(x ->> 'phone'), '') !~ '^[0-9+() ]{0,30}$'
                  or coalesce(btrim(x ->> 'web'), '') !~ '^(https://[^[:space:]<>"]+)?$'
                  or char_length(coalesce(x ->> 'web', '')) > 300) then
      raise exception 'Each help line needs a name, and a phone number or a web address that starts with https://' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('name', btrim(x ->> 'name'), 'phone', coalesce(btrim(x ->> 'phone'), ''), 'web', coalesce(btrim(x ->> 'web'), '')) order by i), '[]')
      into s.help_lines from jsonb_array_elements(v) with ordinality y(x, i);
  end if;

  if p_payload ? 'retention' then
    v := p_payload -> 'retention';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      select * into r from private.hr_retention_kinds x where x.kind = e.key;
      if not found or jsonb_typeof(e.value) <> 'number' or e.value #>> '{}' !~ '^[0-9]{1,3}$' then raise exception '%', c_check using errcode = 'P0001'; end if;
      n := (e.value #>> '{}')::integer;
      if n < r.min_months then
        raise exception '% can''t be kept for less than %.%', r.name, private.hr_months_words(r.min_months),
          case when r.law_line is null then '' else ' This follows ' || r.law_line || '.' end using errcode = 'P0001';
      elsif n > r.max_months then
        raise exception '% can''t be kept for longer than %.', r.name, private.hr_months_words(r.max_months) using errcode = 'P0001';
      end if;
      insert into private.hr_retention (organisation_id, kind, months) values (p_org, e.key, n)
      on conflict (organisation_id, kind) do update set months = excluded.months;
    end loop;
  end if;

  s.version := o.version + 1; s.updated_by := v_uid; s.updated_at := now();
  update private.hr_settings x set
    version = s.version, report_readers = s.report_readers, outside_name = s.outside_name, outside_phone = s.outside_phone,
    reports_without_name = s.reports_without_name, dpia = s.dpia, parts_on = s.parts_on, vacancy_approval = s.vacancy_approval,
    job_page = s.job_page, pay_second_person = s.pay_second_person, tips_by = s.tips_by, tips_way = s.tips_way,
    one_to_one_every_weeks = s.one_to_one_every_weeks, share_one_to_ones = s.share_one_to_ones, service_reminder = s.service_reminder, service_reminder_days = s.service_reminder_days,
    key_figures = s.key_figures, thanks_seen_by = s.thanks_seen_by, survey_min_answers = s.survey_min_answers,
    survey_written = s.survey_written, help_lines = s.help_lines, updated_by = s.updated_by, updated_at = s.updated_at
  where x.organisation_id = p_org;
  if o.vacancy_approval and not s.vacancy_approval then
    perform private.notify(p_org, x.u, 'hr.approval_off', 'An approval step was switched off', 'Open HR set-up to see it. If you did not expect this, ask who changed it.', '/staff/hr-setup')
    from private.members_with_permission(p_org, 'hr.approve') x(u);
  end if;
  -- which choices, never what they were set to
  perform private.hr_log(p_org, null, 'save_setup', jsonb_build_object('changed', (select jsonb_agg(x order by x) from jsonb_object_keys(p_payload) x)));
  return jsonb_build_object('version', s.version);
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_changes_open(p_org uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c private.hr_changes; v_loc uuid;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.cases') then
    raise exception 'You cannot start a plan.' using errcode = '42501';
  end if;
  c := private.hr_changes_fields(c, p_payload, '{kind,title,location_id}');
  if nullif(p_payload ->> 'location_id', '') is not null then
    select l.id into v_loc from public.locations l where l.id = private.try_uuid(p_payload ->> 'location_id') and l.organisation_id = p_org;
    if v_loc is null then raise exception 'Choose one of your own properties.' using errcode = 'P0001'; end if;
  end if;
  if (select auth.uid()) not in (select private.hr_case_able(p_org, v_loc)) then
    raise exception 'Choose one of your own properties.' using errcode = 'P0001';
  end if;
  insert into private.hr_changes (organisation_id, location_id, kind, title, opened_on)
  values (p_org, v_loc, c.kind, c.title, private.org_today(p_org)) returning * into c;
  insert into private.hr_changes_handlers (change_id, organisation_id, user_id, name, added_on)
  values (c.id, p_org, (select auth.uid()), private.hr_case_name((select auth.uid())), c.opened_on);
  insert into private.hr_changes_steps (change_id, organisation_id, position, key)
  select c.id, p_org, x.i, x.k
  from unnest(case when c.kind = 'redundancy' then '{reasons,solicitor,representatives,rps,meetings}'::text[] else '{reasons,solicitor,meetings}'::text[] end) with ordinality x(k, i);
  perform private.hr_changes_write_log(c, 'created');
  return c.id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.demo_hr(p_org uuid, p_login uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o constant uuid := p_org;
  a uuid; b uuid; v_hr uuid; v_hr2 uuid; m_hr uuid; m_hr2 uuid; m_login uuid;
  -- name -> membership, name -> user, position -> id
  mem jsonb; usr jsonb; pos jsonb;
  v_today constant date := private.org_today(p_org);
  m1 constant date := date_trunc('month', v_today)::date;
  m0 constant date := (m1 - interval '1 month')::date;
  v uuid; w uuid; j jsonb; r record; n int; v_pence bigint; v_split bigint[]; v_ver int; v_wage int; v_contract jsonb; ans jsonb; v_dep uuid;
  hr_claims text; login_claims text;
begin
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  select l.id into strict a from public.locations l where l.organisation_id = o and l.name = 'Oakmere House';
  select l.id into strict b from public.locations l where l.organisation_id = o and l.name = 'Oakmere Brasserie';
  insert into public.organisation_modules (organisation_id, module_key) values (o, 'hr_pay') on conflict do nothing;

  -- 1. Two people in HR. Like the rest of the team they have no password.
  for r in select * from (values ('hr1', 'Harriet Cole', 'HR Manager', date '2023-03-06'), ('hr2', 'Marcus Bell', 'HR Assistant', date '2024-09-02')) x(code, name, title, since) loop
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', r.code || '@team.oakmere-demo.test', now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('full_name', r.name), now(), now()) returning id into v;
    insert into public.profiles (id, full_name) values (v, r.name) on conflict (id) do update set full_name = excluded.full_name;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select o, v, q.id, r.since from public.roles q where q.organisation_id = o and q.key = 'hr_payroll' returning id into w;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, job_title, is_primary) values (o, w, a, r.title, true);
    if r.code = 'hr1' then v_hr := v; m_hr := w; else v_hr2 := v; m_hr2 := w; end if;
  end loop;
  hr_claims := json_build_object('sub', v_hr, 'role', 'authenticated', 'aal', 'aal2')::text;
  login_claims := json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text;
  select jsonb_object_agg(p.full_name, m.id), jsonb_object_agg(p.full_name, m.user_id) into mem, usr
  from public.memberships m join public.profiles p on p.id = m.user_id where m.organisation_id = o and m.deleted_at is null;
  select m.id into strict m_login from public.memberships m where m.organisation_id = o and m.user_id = p_login;
  select jsonb_object_agg(q.name, q.id) into pos from public.job_positions q where q.organisation_id = o and q.archived_at is null;

  -- 2. HR set-up
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_setup(o, (public.hr_setup(o) ->> 'version')::int, jsonb_build_object(
    'report_readers', jsonb_build_array(m_hr, m_hr2), 'outside_name', 'Example adviser (made up)', 'outside_phone', '01632 960145',
    'dpia', jsonb_build_object('cases', v_today - 60, 'accidents', v_today - 60, 'surveys', v_today - 60, 'applicants', v_today - 60),
    'parts', '{"cases": true, "accidents": true, "surveys": true, "applicants": true}'::jsonb,
    'tips_by', 'we', 'tips_way', 'hours', 'one_to_one_every_weeks', 6,
    'help_lines', '[{"name": "Example staff helpline (made up)", "phone": "01632 960177", "web": ""}]'::jsonb,
    'key_figures', jsonb_build_object(pos ->> 'Waitress', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb, pos ->> 'Waiter', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb)));
  perform public.hr_save_listening(o, '{"thanks": true, "activities": true, "well_being": true, "ask_hr": true}');
  perform public.hr_save_union_details(o, 0, 'Oakmere House Hotel & Brasserie (example)', '[]', '[]');

  -- 3. Letters: two to sign (one for the shared sign-in, so that a visitor sees how it looks), one signed
  v_contract := jsonb_build_object('title', 'Contract of employment (example)', 'employer', 'Oakmere House Hotel & Brasserie (example)', 'employer_address', '1 Example Lane, Oakmere',
    'items', jsonb_build_array(
      jsonb_build_object('key', 'job', 'label', 'Job', 'value', 'Operations Director'), jsonb_build_object('key', 'first_day', 'label', 'First day', 'value', to_char(v_today - 1460, 'DD/MM/YYYY')),
      jsonb_build_object('key', 'earlier_job', 'label', 'Earlier job that counts', 'value', 'None'), jsonb_build_object('key', 'pay', 'label', 'Pay', 'value', '£52,000 a year, paid each month'),
      jsonb_build_object('key', 'hours', 'label', 'Hours and days', 'value', '40 hours a week, five days out of seven'), jsonb_build_object('key', 'holiday', 'label', 'Holiday', 'value', '28 days a year, public holidays included'),
      jsonb_build_object('key', 'place', 'label', 'Place of work', 'value', 'Oakmere House and Oakmere Brasserie'), jsonb_build_object('key', 'length', 'label', 'How long the job lasts', 'value', 'Permanent'),
      jsonb_build_object('key', 'probation', 'label', 'Probation', 'value', 'None'), jsonb_build_object('key', 'benefits', 'label', 'Benefits', 'value', 'Meals on shift')),
    'sections', '[{"heading": "About this letter", "text": "This is an example letter in a made-up business. Signing it means nothing."}]'::jsonb);
  v := public.hr_save_letter(null, m_login, 'contract', v_contract, null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'Zara Robinson')::uuid, 'change', jsonb_build_object('title', 'Change to your hours', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', jsonb_build_array(jsonb_build_object('heading', 'What changes', 'text', 'From ' || to_char(m1 + interval '2 months', 'DD/MM/YYYY') || ' you work 35 hours a week instead of 40, as you asked. Everything else stays the same.'))), null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'George Lewis')::uuid, 'other', jsonb_build_object('title', 'Your new locker and uniform', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', '[{"heading": "", "text": "You have locker 14 and two sets of uniform. Please hand them back when you leave."}]'::jsonb), null);
  j := public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  perform public.hr_sign_letter(v, public.hr_my_letter(v) ->> 'fingerprint', 'George Lewis');

  -- 4. Goals, a talk, feedback and what somebody would like to be
  perform set_config('request.jwt.claims', login_claims, true);
  w := public.hr_add_goal(o, 'business', null, null, null, 'Guests rate us 4.6 or better', (v_today + interval '6 months')::date);
  perform public.hr_update_goal(w, 'on_the_way', null, null);
  perform public.hr_add_goal(o, 'person', m_login, null, null, 'Visit both properties every week', v_today + 90);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Hannah Nowak', 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select d.id into strict v_dep from public.departments d where d.organisation_id = o and d.location_id = a and d.name = 'Restaurant';
  perform public.hr_add_goal(o, 'team', null, a, v_dep, 'Offer dessert at every table', v_today + 60, w);
  v := public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Run a section on a Saturday', v_today + 45, w);
  perform public.hr_update_goal(v, 'on_the_way', null, 'Two good Fridays already.');
  perform public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Learn the new wine list', v_today + 30);
  w := public.hr_write_up((mem ->> 'Zara Robinson')::uuid, null, 'one_to_one', v_today - 20, 'We talked about running a section alone. Next step: one Friday with Ryan beside you.');
  perform public.hr_say_feedback((mem ->> 'Zara Robinson')::uuid, 'Table 12 asked for you by name. Well done.');
  perform public.hr_plan_meeting((mem ->> 'Zara Robinson')::uuid, 'one_to_one', (v_today + 8 + time '15:00') at time zone 'Europe/London');
  perform public.hr_add_step((mem ->> 'Zara Robinson')::uuid, 'Two shifts beside the Assistant Restaurant Manager', v_today + 40, null);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  perform public.hr_meeting_say(w, 'I would like to learn the wine list too.');
  perform public.hr_save_wish((mem ->> 'Zara Robinson')::uuid, (pos ->> 'Assistant Restaurant Manager')::uuid);

  -- 5. A career path, and who could take over
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.hr_save_position(o, (pos ->> 'Waitress')::uuid, '{}', array[(pos ->> 'Assistant Restaurant Manager')::uuid]);
  perform public.hr_save_position(o, (pos ->> 'Assistant Restaurant Manager')::uuid, '{}', array[(pos ->> 'Restaurant Manager')::uuid]);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_successor(o, null, (pos ->> 'Restaurant Manager')::uuid, a, (mem ->> 'Ryan Murphy')::uuid, 'Ready in about a year. Has covered two weeks already.');

  -- 6. Pay: rates, bands, payroll numbers and bonuses. Amounts sit above the adult minimum wage of the day.
  select x.adult_pence into strict v_wage from private.minimum_wage_on(null, false, null, v_today + 120) x;
  n := 0;
  for r in select m.id, s.job_title, s.employment_type, m.user_id from public.memberships m join public.staff_profiles s on s.membership_id = m.id
           where m.organisation_id = o and m.status in ('active', 'suspended') and m.deleted_at is null and m.id not in (m_hr, m_login) order by m.status = 'suspended', m.starts_on, m.id loop
    n := n + 1;
    perform public.hr_save_personal(r.id, jsonb_build_object('payroll_id', 'OAK' || lpad(n::text, 3, '0')), null);
    if r.job_title ~ '(Manager|Head Chef|Head Housekeeper)$' and r.job_title !~ '^Assistant' then perform public.pay_set_rate(r.id, 'salary', 3200000 + (n % 5) * 50000, m0, null);
    else perform public.pay_set_rate(r.id, 'hourly', v_wage + 15 + (n % 6) * 12 + case when r.job_title ~ '(Sous|Partie|Supervisor|Head|Assistant)' then 150 else 0 end, m0, null); end if;
  end loop;
  perform public.pay_save_band(o, (pos ->> x.name)::uuid, null, 'hourly', v_wage + x.lo, v_wage + x.hi, m0) from (values ('Room Attendant', 10, 90), ('Waiter', 10, 90), ('Waitress', 10, 90), ('Chef de Partie', 120, 260)) x(name, lo, hi);
  v := public.pay_ask((mem ->> 'Kieran Turner')::uuid, 'bonus', 15000, v_today, 'Covered two nights on reception at short notice');
  perform public.pay_ask((mem ->> 'Grace Thompson')::uuid, 'bonus', 20000, v_today, 'Trained two new chefs');
  perform public.pay_ask((mem ->> 'Adam Baker')::uuid, 'bonus', 25000, v_today, 'Ran the linen count for a month');
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.pay_decide(v, (select q.version from private.pay_requests q where q.id = v), 'approve', null);

  -- 7. Last month's tips of the Brasserie: the same total as its daily closes in Finance
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.pay_save_tip_policy(o, 'How we share tips (example)', null, v_today - 120, v_today - 100, 'Most people wanted the hours to decide. Kitchen and front of house share together.', v_today - 90, v_today + 900);
  select coalesce(nullif(sum(q.pence), 0), 328000) into v_pence from private.fin_day_other q where q.organisation_id = o and q.location_id = b and q.kind = 'tips' and q.day >= m0 and q.day < m1;
  v := public.pay_tips_start(o, b, m0, v_pence);
  select jsonb_agg(jsonb_build_object('membership_id', x.id, 'minutes', x.minutes, 'pence', 0) order by x.id), private.tip_split(v_pence, array_agg(x.minutes::bigint order by x.id)) into strict j, v_split
  from (select m.id, case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60 as minutes
        from public.memberships m join public.employee_assignments e on e.membership_id = m.id and e.location_id = b left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and m.status = 'active' and q.key <> 'general_manager' and m.id not in (select t.membership_id from private.tip_people(o, b, m0) t)) x;
  select jsonb_agg(x.e || jsonb_build_object('pence', v_split[x.i::int]) order by x.i) into strict j from jsonb_array_elements(j) with ordinality x(e, i);
  perform public.pay_tips_save(v, (select t.version from private.tip_periods t where t.id = v), jsonb_build_object('pence', v_pence::text, 'paid_how', 'payroll', 'reason', 'Example hours, typed in from the paper rota',
    'basis', (select private.tip_basis(t) from private.tip_periods t where t.id = v), 'shares', j), true);

  -- 8. Benefits
  for r in select * from (values ('pension', 'Workplace pension', 'Example Pensions (made up)', 'The pension provider and payroll decide who must join.', 'Everybody'),
      ('meals', 'Meals on shift', null, 'One hot meal on every shift of six hours or more.', 'Everybody'), ('discount', 'Half price at the Brasserie', null, 'For you and one guest, Monday to Thursday.', 'After three months')) x(kind, name, provider, about, who) loop
    v := public.hr_save_benefit(o, null, null, jsonb_build_object('kind', r.kind, 'name', r.name, 'provider', r.provider, 'about', r.about, 'who_for', r.who));
    for w in select q.id from public.memberships q where q.id in (m_login, (mem ->> 'Zara Robinson')::uuid, (mem ->> 'George Lewis')::uuid, (mem ->> 'Adam Baker')::uuid, (mem ->> 'Kieran Turner')::uuid) loop
      perform public.hr_set_benefit_member(v, w, jsonb_build_object('state', case when r.kind = 'discount' and w <> m_login then 'offered' else 'joined' end, 'on_date', v_today - 200));
    end loop;
  end loop;

  -- 9. Surveys: one that is finished, with 12 answers, and one that is open
  v := gen_random_uuid();
  perform public.hr_send_survey(o, jsonb_build_object('title', 'How is work going?', 'ends_on', v_today + 14, 'questions',
    '[{"text": "I know what is expected of me", "kind": "choice"}, {"text": "My rota comes early enough", "kind": "choice"}, {"text": "I can speak to my manager", "kind": "choice"}]'::jsonb), v);
  n := 0;
  for r in select m.user_id from private.hr_survey_people(o, null, null) p join public.memberships m on m.id = p.membership_id order by m.id limit 12 loop
    n := n + 1;
    ans := jsonb_build_array(3 + n % 2, 2 + n % 3, 4 - n % 2);
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated')::text, true);
    perform public.hr_survey_answer(v, ans);
  end loop;
  update private.hr_surveys s set sent_on = v_today - 44, ends_on = v_today - 30 where s.id = v;
  perform private.hr_survey_finish(v);
  delete from public.notifications q where q.organisation_id = o and q.kind = 'hr.survey';
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_send_survey(o, jsonb_build_object('title', 'Staff meals', 'location_id', a, 'ends_on', v_today + 14, 'questions',
    '[{"text": "I like the staff meals", "kind": "choice"}, {"text": "There is enough time to eat", "kind": "choice"}]'::jsonb), gen_random_uuid());

  -- 10. Thank-yous, activities and Ask HR
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Staff quiz night', 'on', v_today + 12, 'at', '20:00', 'place', 'Oakmere House bar', 'details', 'Teams of four. Friends welcome.', 'location_id', null), gen_random_uuid());
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Walk by the river', 'on', v_today + 25, 'at', '10:30', 'place', 'Meet at the staff door', 'details', 'About two hours, easy path.', 'location_id', null), gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ryan Murphy', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, (mem ->> 'Zara Robinson')::uuid, 'Thank you for staying late on Saturday.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Amelia Roberts', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, m_login, 'Thank you for your help with the Christmas menus.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  v := gen_random_uuid();
  perform public.hr_ask(o, 'How many days of holiday can I take over into next year?', v);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_question_say(v, 'It is in your contract, under Holiday. Shall we look at it together on Thursday?');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated')::text, true);
  perform public.hr_ask(o, 'Where do I send my new address?', gen_random_uuid());

  -- 11. An accident, and one case. The case is about somebody who is not on the team, and only the two people in HR can open it.
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ruby Bennett', 'role', 'authenticated')::text, true);
  v := public.hr_report_accident(o, jsonb_build_object('location_id', a, 'severity', 'medium', 'make_safe', 'The floor by the linen lift was wet. It is dry and a sign is up.'),
    jsonb_build_object('happened_on', v_today - 9, 'happened_at', '10:15', 'place', 'Second floor, by the linen lift', 'what_happened', 'Slipped on a wet floor (example).', 'at_work', true,
      'person', jsonb_build_object('user_id', usr ->> 'Adam Baker'), 'person_job', 'Room Attendant', 'injury', 'Bruised wrist', 'injury_kinds', '[]'::jsonb, 'to_hospital', false, 'first_aid', 'Cold pack'));
  perform set_config('request.jwt.claims', hr_claims, true);
  v := public.hr_case_open(o, jsonb_build_object('kind', 'grievance', 'location_id', a, 'about', '[{"name": "Jonah Pike"}]'::jsonb, 'raised_by', '{"name": "Mina Croft"}'::jsonb));
  perform public.hr_case_add_handler(v, v_hr2, 'helps');
  perform public.hr_case_add_note(v, 'Example case with made-up people. Mina says the late shifts were not shared fairly in the summer.');

  -- 12. Hiring: three vacancies (one waits for approval) and 14 applicants
  for r in select * from (values (1, 'Hannah Nowak', 'Waiter', 'Restaurant', 2, '30 hours a week', 'replaces', 'Look after a section, take orders and make guests feel at home.'),
      (2, 'Lewis Davies', 'Room Attendant', 'Housekeeping', 1, '24 hours a week', 'new', 'Clean and prepare bedrooms, and report what needs repair.'),
      (3, 'Jack Fraser', 'Chef de Partie', 'Kitchen', 1, '40 hours a week', 'new', 'Run the larder section.')) x(n, asks, job, dep, places, hours, why, about) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> r.asks, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_ask_vacancy(o, null, null, jsonb_build_object('position_id', pos ->> r.job, 'location_id', a, 'department_id', (select d.id from public.departments d where d.organisation_id = o and d.location_id = a and d.name = r.dep),
      'places', r.places, 'hours', r.hours, 'pay_from_pence', v_wage + 15, 'pay_to_pence', v_wage + 90, 'pay_per', 'hour', 'show_pay', true, 'about', r.about, 'why', r.why, 'note', 'Example vacancy', 'on_page', false,
      'score_questions', '["Has done similar work", "Works well with others"]'::jsonb));
    if r.n < 3 then
      perform set_config('request.jwt.claims', login_claims, true);
      perform public.hr_decide_vacancy(v, (select x.version from private.hr_vacancies x where x.id = v), true, null);
      update private.hr_vacancies x set opened_on = v_today - 24 where x.id = v;
      pos := pos || jsonb_build_object('vacancy ' || r.n, v);
    end if;
  end loop;
  for r in select x.*, row_number() over () as i from (values (1, 'Sam Ashby', 'job_board', 'interview'), (1, 'Nia Forrest', 'told_by_staff', 'offer'), (1, 'Luca Marsh', 'walked_in', 'shortlist'), (1, 'Tess Holloway', 'college', 'shortlist'),
      (1, 'Omar Quill', 'job_board', 'new'), (1, 'Ivy Penrose', 'job_board', 'new'), (1, 'Finn Barlow', 'agency', 'new'), (1, 'Rosa Linden', 'job_board', 'not_this_time'), (1, 'Kit Thornbury', 'other', 'withdrew'),
      (2, 'Maja Winslow', 'told_by_staff', 'interview'), (2, 'Theo Garrick', 'job_board', 'shortlist'), (2, 'Anya Beckett', 'job_board', 'new'), (2, 'Joel Farrow', 'walked_in', 'new'), (2, 'Edie Marlow', 'college', 'not_this_time')) x(vac, name, source, stage) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_add_applicant((pos ->> ('vacancy ' || r.vac))::uuid, jsonb_build_object('name', r.name, 'email', lower(replace(r.name, ' ', '.')) || '@applicant.example', 'phone', '01632 9602' || lpad(r.i::text, 2, '0'), 'source', r.source));
    if r.stage in ('interview', 'offer') then
      w := public.hr_save_interview(v, null, null, jsonb_build_object('on_date', v_today + case r.stage when 'offer' then -3 else 4 end, 'at_time', '14:30', 'place', 'Oakmere House, front desk',
        'people', jsonb_build_array(mem ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, mem ->> 'Amelia Roberts')));
    end if;
    if r.stage = 'offer' then
      perform public.hr_give_scores(w, '["Has done similar work", "Works well with others"]', '[{"score": 4}, {"score": 5}]', null);
      perform public.hr_make_offer(v, (select x.version from private.hr_applicants x where x.id = v), v_wage + 40, 'hour', v_today + 21);
    elsif r.stage not in ('new', 'interview') then
      perform public.hr_move_applicant(v, (select x.version from private.hr_applicants x where x.id = v), r.stage, case r.stage when 'not_this_time' then 'Can''t work at weekends' end);
    end if;
    update private.hr_applicants x set applied_on = v_today - (22 - r.i::int) where x.id = v;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$function$;

drop function public.hr_changes_on(uuid);
update private.hr_settings set parts_on = array_remove(parts_on, 'changes'), dpia = dpia - 'changes';
alter table private.hr_settings drop constraint hr_settings_parts_on_check,
  add constraint hr_settings_parts_on_check check (parts_on <@ '{cases,accidents,surveys,applicants}'::text[]);

-- 20270118030030_offer_above_pay (offers that wait go back to being ordinary offers)
CREATE OR REPLACE FUNCTION public.hr_make_offer(p_id uuid, p_seen integer, p_pay_pence integer, p_pay_per text, p_starts_on date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_today date := private.org_today(a.organisation_id);
begin
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if a.decided_on is not null then raise exception 'The decision is made already.' using errcode = 'P0001'; end if;
  if p_pay_pence is null or p_pay_pence not between 1 and 50000000 or p_pay_per is null or p_pay_per not in ('hour', 'year') then raise exception 'Give the pay that you offer.' using errcode = 'P0001'; end if;
  if p_starts_on is null or p_starts_on not between v_today and v_today + 366 then raise exception 'Choose a first day within a year.' using errcode = 'P0001'; end if;
  update private.hr_applicants set version = version + 1, stage = 'offer', moved_on = v_today, offer_on = coalesce(offer_on, v_today), offer_pay_pence = p_pay_pence, offer_pay_per = p_pay_per, offer_starts_on = p_starts_on
  where id = a.id returning * into a;
  perform private.hr_step(a, 'offer');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_hire_check(p_id uuid, p_seen integer, p_email text, p_again boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v private.hr_vacancies; v_email text := lower(btrim(coalesce(nullif(btrim(p_email), ''), a.email, ''))); v_role uuid;
begin
  select * into v from private.hr_vacancies where id = a.vacancy_id for update;
  if a.stage = 'hired' and (not p_again or a.joined_on is not null) then return jsonb_build_object('done', true); end if;
  if a.stage <> 'hired' then
    if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
    if a.stage <> 'offer' then raise exception 'Write the offer first.' using errcode = 'P0001'; end if;
    if v.state <> 'open' or private.hr_vacancy_hired(v.id) >= v.places then raise exception 'This vacancy has no place left.' using errcode = 'P0001'; end if;
  end if;
  if a.works_here is not null then return jsonb_build_object('inside', true); end if;
  if v_email = '' then raise exception 'Give the email address for the invitation.' using errcode = 'P0001'; end if;
  select i.role_id into v_role from public.invitations i where i.id = a.invitation_id;
  return jsonb_build_object('org', a.organisation_id, 'role_id', v_role, 'row', jsonb_build_object('email', v_email, 'location_id', v.location_id, 'department_id', v.department_id, 'job_position_id', v.position_id,
    'starts_on', a.offer_starts_on, 'full_name', a.name));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_hire_finish(p_id uuid, p_token_hash text, p_contract jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v private.hr_vacancies; v_inv public.invitations; v_today date := private.org_today(a.organisation_id); v_first boolean := a.stage <> 'hired'; v_words jsonb;
begin
  select * into v from private.hr_vacancies where id = a.vacancy_id for update;
  if a.stage not in ('offer', 'hired') or a.joined_on is not null or v_first and (v.state <> 'open' or private.hr_vacancy_hired(v.id) >= v.places) then raise exception 'This vacancy has no place left.' using errcode = 'P0001'; end if;
  if a.works_here is null then
    select * into v_inv from public.invitations i where i.token_hash = p_token_hash and i.organisation_id = a.organisation_id and i.invited_by = (select auth.uid())
      and i.accepted_at is null and i.revoked_at is null and i.location_id = v.location_id and i.job_position_id = v.position_id;
    if v_inv.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
    update public.invitations set revoked_at = now() where id = a.invitation_id and id <> v_inv.id and accepted_at is null and revoked_at is null;
    perform 1 from public.organisations where id = a.organisation_id for update;            -- two hires at once can't both take the last place
    if private.people_room(a.organisation_id) < 0 then raise exception 'Your plan has no room for another person. Nothing was made.' using errcode = 'P0001'; end if;
    select t.content into v_words from private.hr_letter_templates t where t.organisation_id = a.organisation_id and t.kind = 'contract' order by t.created_at desc, t.version desc limit 1;
    v_words := private.hr_fill_items(coalesce(v_words, private.hr_letter_clean(p_contract)), jsonb_strip_nulls(jsonb_build_object(
      'job', (select j.name from public.job_positions j where j.id = v.position_id), 'first_day', to_char(a.offer_starts_on, 'DD/MM/YYYY'), 'hours', nullif(v.hours, ''),
      'place', (select l.name from public.locations l where l.id = v.location_id),
      'pay', '£' || case when a.offer_pay_per = 'hour' then to_char(a.offer_pay_pence / 100.0, 'FM999,990.00') || ' an hour' else to_char(a.offer_pay_pence / 100.0, 'FM9,999,990.00') || ' a year' end)));
  end if;
  update private.hr_applicants set version = version + 1, stage = 'hired', moved_on = v_today, decided_on = coalesce(decided_on, v_today), reason = null, contract = v_words,
    invitation_id = v_inv.id, email = coalesce(lower(v_inv.email::text), email), joined_on = case when works_here is not null then v_today end where id = a.id returning * into a;
  if v_first then
    perform private.hr_step(a, 'hired');
    if private.hr_vacancy_hired(v.id) >= v.places then update private.hr_vacancies set version = version + 1, state = 'filled', ended_on = v_today where id = v.id; end if;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_take_back_offer(p_id uuid, p_seen integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id); v_hired boolean;
begin
  -- the invitation first, in the order in which accept_invitation takes them
  perform 1 from public.invitations i where i.id = a.invitation_id for update;
  a := private.hr_applicant_for(p_id, true);
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if a.stage not in ('offer', 'hired') then raise exception 'There is no offer to take back.' using errcode = 'P0001'; end if;
  if a.joined_on is not null then raise exception 'This person has joined already.' using errcode = 'P0001'; end if;
  v_hired := a.stage = 'hired';
  update public.invitations set revoked_at = now() where id = a.invitation_id and accepted_at is null and revoked_at is null;
  update private.hr_applicants set version = version + 1, decided_on = null, moved_on = private.org_today(organisation_id), contract = null, invitation_id = null,
    offer_on = null, offer_pay_pence = null, offer_pay_per = null, offer_starts_on = null,
    stage = case when exists (select 1 from private.hr_interviews i where i.applicant_id = a.id and not i.cancelled) then 'interview' else 'shortlist' end
  where id = a.id returning * into a;
  if v_hired then update private.hr_vacancies set version = version + 1, state = 'open', ended_on = null where id = a.vacancy_id and state = 'filled'; end if;
  perform private.hr_step(a, 'taken_back');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_move_applicant(p_id uuid, p_seen integer, p_stage text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_reason text := nullif(private.hr_plain(p_reason, true), '');
begin
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if p_stage is null or p_stage not in ('new', 'shortlist', 'interview', 'not_this_time', 'withdrew') then raise exception 'Write the offer first.' using errcode = 'P0001'; end if;
  if a.stage = 'hired' then raise exception 'Take the offer back first.' using errcode = 'P0001'; end if;
  if p_stage = a.stage then return; end if;
  if p_stage = 'not_this_time' and coalesce(char_length(v_reason), 0) not between 3 and 300 then raise exception 'Give a short reason (3 to 300 characters). Only the people who hire here see it.' using errcode = 'P0001'; end if;
  update private.hr_applicants set version = version + 1, stage = p_stage, moved_on = private.org_today(organisation_id), reason = case when p_stage = 'not_this_time' then v_reason end,
    decided_on = case when p_stage in ('not_this_time', 'withdrew') then private.org_today(organisation_id) end,
    offer_on = null, offer_pay_pence = null, offer_pay_per = null, offer_starts_on = null
  where id = a.id returning * into a;
  perform private.hr_step(a, 'moved');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_applicant(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id); v_hr boolean := private.hr_can(a.organisation_id, 'hr.view');
begin
  perform private.hr_log(a.organisation_id, null, 'open_applicant', jsonb_build_object('record_id', a.id));
  return (select jsonb_build_object('id', a.id, 'org', a.organisation_id, 'version', a.version, 'vacancy_id', v.id, 'job', j.name, 'location', l.name, 'department', d.name, 'name', a.name, 'email', a.email, 'phone', a.phone,
      'stage', a.stage, 'reason', a.reason, 'source', a.source, 'source_name', a.source_name, 'applied_on', a.applied_on, 'decided_on', a.decided_on, 'keep_until', private.hr_keep_until(a.id),
      'delete_on', private.hr_applicant_until(a), 'hold', (select h.reason from private.hr_holds h where h.organisation_id = a.organisation_id and h.kind = 'applicants' and h.record_id = a.id and h.released_at is null limit 1),
      'can_hr', v_hr, 'today', private.org_today(a.organisation_id), 'questions', to_jsonb(v.score_questions), 'pay_from_pence', v.pay_from_pence, 'pay_to_pence', v.pay_to_pence, 'pay_per', v.pay_per,
      'offer', case when a.offer_on is not null then jsonb_build_object('on', a.offer_on, 'pay_pence', a.offer_pay_pence, 'pay_per', a.offer_pay_per, 'starts_on', a.offer_starts_on) end,
      'joined_on', a.joined_on, 'works_here', (select jsonb_build_object('id', m.id, 'name', private.hr_case_name(m.user_id)) from public.memberships m where m.id = a.works_here),
      'maybe', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', private.hr_case_name(m.user_id))), '[]') from public.memberships m
                where m.organisation_id = a.organisation_id and m.deleted_at is null and m.id is distinct from a.works_here and private.hr_applicant_is(a, m.user_id)),
      'applications', (select jsonb_agg(jsonb_build_object('id', y.id, 'sent_at', y.sent_at, 'first', y.first, 'by_hand', y.by_hand, 'name', y.name, 'email', y.email, 'phone', y.phone, 'right_to_work', y.right_to_work,
          'start_on', y.start_on, 'answers', y.answers, 'withdrew_on', y.withdrew_on, 'file', y.file_stored) order by y.sent_at desc, y.id) from private.hr_applications y where y.applicant_id = a.id),
      'interviews', (select coalesce(jsonb_agg(private.hr_interview_json(i) order by i.on_date, i.at_time, i.id), '[]') from private.hr_interviews i where i.applicant_id = a.id),
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'stage', s.stage, 'body', s.body, 'by', case when s.by_id is not null then private.hr_case_name(s.by_id) end, 'at', s.at) order by s.id desc), '[]')
                from private.hr_applicant_steps s where s.applicant_id = a.id),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', y.membership_id, 'name', y.name) order by lower(y.name), y.membership_id), '[]') from private.hr_interviewers_for(a) y))
    from private.hr_vacancies v join public.job_positions j on j.id = v.position_id join public.locations l on l.id = v.location_id left join public.departments d on d.id = v.department_id where v.id = a.vacancy_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_applicants_board(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot see applicants.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true, 'today', private.org_today(p_org), 'months', private.hr_keep_months(p_org, 'applicants'), 'applicants', (
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'version', a.version, 'vacancy_id', a.vacancy_id, 'name', a.name, 'stage', a.stage, 'source', a.source, 'source_name', a.source_name,
        'applied_on', a.applied_on, 'offer_on', a.offer_on, 'starts_on', a.offer_starts_on, 'decided_on', a.decided_on, 'joined_on', a.joined_on, 'interview', private.hr_next_interview(a.id),
        'interviewers', case when a.stage = 'interview' then (select jsonb_agg(private.hr_case_name(m.user_id) order by lower(private.hr_case_name(m.user_id)))
          from private.hr_scores s join public.memberships m on m.id = s.membership_id
          where s.interview_id = (select i.id from private.hr_interviews i where i.applicant_id = a.id and not i.cancelled order by i.on_date desc, i.at_time desc limit 1)) end)
      order by a.applied_on, a.id), '[]')
    from (select v.id from private.hr_vacancies v where v.organisation_id = p_org and private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) and not private.hr_applied_myself(v.id)) w
    join private.hr_applicants a on a.vacancy_id = w.id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_vacancies_list(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid constant uuid := (select auth.uid());
begin
  if p_org is null or not private.hr_can_hire(p_org) then raise exception 'You cannot see vacancies.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true, 'approval', (private.hr_settings_of(p_org)).vacancy_approval, 'can_hire', private.hr_can(p_org, 'hr.hire'),
    'vacancies', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'job', j.name, 'position_id', v.position_id, 'location_id', v.location_id, 'location', l.name,
          'department_id', v.department_id, 'department', d.name, 'places', v.places, 'hired', private.hr_vacancy_hired(v.id), 'hours', v.hours, 'pay_from_pence', v.pay_from_pence,
          'pay_to_pence', v.pay_to_pence, 'pay_per', v.pay_per, 'show_pay', v.show_pay, 'about', v.about, 'why', v.why, 'replaces_id', v.replaces_id,
          'replaces', (select private.person_name(p.preferred_name, p.full_name) from public.memberships m join public.profiles p on p.id = m.user_id where m.id = v.replaces_id),
          'note', v.note, 'score_questions', to_jsonb(v.score_questions), 'on_page', v.on_page, 'state', v.state, 'opened_on', v.opened_on, 'ended_on', v.ended_on,
          'decided_by', case when v.decided_by is not null then private.hr_case_name(v.decided_by) end, 'decided_at', v.decided_at, 'decision_note', v.decision_note,
          'asked_by', (select string_agg(private.hr_case_name(a), ', ') from unnest(v.authors) a), 'mine', v_uid = any (v.authors),
          'can_edit', x.hires, 'can_decide', v.state = 'asked' and x.approves and v_uid <> all (v.authors), 'applied_myself', x.applied)
        order by array_position('{asked,sent_back,open,filled,closed}'::text[], v.state), lower(j.name), v.created_at, v.id), '[]')
      from private.hr_vacancies v
      cross join lateral (select private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) as hires,
                                 private.hr_place_ok(p_org, 'hr.approve', v.location_id, v.department_id) as approves, private.hr_applied_myself(v.id) as applied) x
      join public.job_positions j on j.id = v.position_id
      join public.locations l on l.id = v.location_id
      left join public.departments d on d.id = v.department_id
      where v.organisation_id = p_org and (x.hires or x.approves)),
    'jobs', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]') from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'locations', (
      select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'whole', private.hr_place_ok(p_org, 'hr.hire', l.id, null), 'departments', y.list) order by lower(l.name), l.id), '[]')
      from public.locations l
      cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by lower(d.name), d.id), '[]') as list from public.departments d
                          where d.location_id = l.id and d.archived_at is null and private.hr_place_ok(p_org, 'hr.hire', l.id, d.id)) y
      where l.organisation_id = p_org and l.archived_at is null and (y.list <> '[]' or private.hr_place_ok(p_org, 'hr.hire', l.id, null))));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_ask_vacancy(p_org uuid, p_id uuid, p_seen integer, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_check constant text := 'Please check the details and try again.';
  c_keys constant text[] := '{position_id,location_id,department_id,places,hours,pay_from_pence,pay_to_pence,pay_per,show_pay,about,why,replaces_id,note,score_questions,on_page}';
  v_uid constant uuid := (select auth.uid());
  o private.hr_vacancies; v private.hr_vacancies;
  v_approval boolean; v_again boolean; v_hired integer;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot ask for vacancies.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then raise exception 'Hiring isn''t set up yet.' using errcode = 'P0001'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 40000
     or exists (select 1 from jsonb_object_keys(p_payload) k where k <> all (c_keys)) then raise exception '%', c_check using errcode = 'P0001'; end if;
  if p_id is not null then
    o := private.hr_vacancy_for(p_id, 'hr.hire', true);
    if o.organisation_id <> p_org then raise exception 'Not found.' using errcode = 'P0002'; end if;
    if p_seen is distinct from o.version then raise exception 'Somebody else changed this vacancy in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  end if;
  v := o;
  begin
    v.position_id := (p_payload ->> 'position_id')::uuid; v.location_id := (p_payload ->> 'location_id')::uuid;
    v.department_id := nullif(p_payload ->> 'department_id', '')::uuid; v.places := (p_payload ->> 'places')::integer;
    v.pay_from_pence := (p_payload ->> 'pay_from_pence')::integer; v.pay_to_pence := (p_payload ->> 'pay_to_pence')::integer;
    v.show_pay := coalesce((p_payload ->> 'show_pay')::boolean, false); v.on_page := coalesce((p_payload ->> 'on_page')::boolean, false);
    v.replaces_id := nullif(p_payload ->> 'replaces_id', '')::uuid;
    v.score_questions := array(select btrim(x) from jsonb_array_elements_text(coalesce(p_payload -> 'score_questions', '[]')) with ordinality y(x, i) where btrim(x) <> '' order by i);
  exception when others then raise exception '%', c_check using errcode = 'P0001';
  end;
  v.pay_per := coalesce(p_payload ->> 'pay_per', 'hour'); v.why := p_payload ->> 'why';
  v.hours := btrim(coalesce(p_payload ->> 'hours', '')); v.about := btrim(replace(coalesce(p_payload ->> 'about', ''), E'\r', '')); v.note := btrim(coalesce(p_payload ->> 'note', ''));
  if v.why is distinct from 'replaces' then v.replaces_id := null; end if;

  if v.location_id is null or not exists (select 1 from public.locations l where l.id = v.location_id and l.organisation_id = p_org and l.archived_at is null)
     or v.department_id is not null and not exists (select 1 from public.departments d where d.id = v.department_id and d.organisation_id = p_org and d.location_id = v.location_id and d.archived_at is null)
     or not private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) then
    raise exception 'Choose a property and department that you run.' using errcode = 'P0001';
  end if;
  if v.position_id is null or v.position_id is distinct from o.position_id
     and not exists (select 1 from public.job_positions j where j.id = v.position_id and j.organisation_id = p_org and j.archived_at is null) then
    raise exception 'Choose the job.' using errcode = 'P0001'; end if;
  if v.places is null or v.places not between 1 and 50 then raise exception 'Give 1 to 50 places.' using errcode = 'P0001'; end if;
  if v.pay_per not in ('hour', 'year') or v.pay_from_pence not between 1 and 50000000 or v.pay_to_pence not between 1 and 50000000
     or v.pay_to_pence is not null and v.pay_from_pence is null or v.pay_to_pence < v.pay_from_pence then
    raise exception 'Check the pay: the second amount can''t be lower than the first.' using errcode = 'P0001'; end if;
  if v.why is null or v.why not in ('new', 'replaces') or char_length(v.hours) > 200 or char_length(v.about) > 4000 or char_length(v.note) > 500
     or v.replaces_id is not null and v.replaces_id is distinct from o.replaces_id
        and not exists (select 1 from public.memberships m where m.id = v.replaces_id and m.organisation_id = p_org and private.can_view_member(m.id, 'hr.hire')) then
    raise exception '%', c_check using errcode = 'P0001'; end if;
  if cardinality(v.score_questions) > 8 or exists (select 1 from unnest(v.score_questions) q where char_length(q) not between 3 and 200) then
    raise exception 'Up to 8 things to look for, 3 to 200 characters each.' using errcode = 'P0001'; end if;

  v_approval := (private.hr_settings_of(p_org)).vacancy_approval;
  if o.id is null then
    insert into private.hr_vacancies (organisation_id, position_id, location_id, department_id, places, hours, pay_from_pence, pay_to_pence, pay_per, show_pay, about, why,
      replaces_id, note, score_questions, on_page, state, authors, opened_on)
    values (p_org, v.position_id, v.location_id, v.department_id, v.places, v.hours, v.pay_from_pence, v.pay_to_pence, v.pay_per, v.show_pay, v.about, v.why,
      v.replaces_id, v.note, v.score_questions, v.on_page, case when v_approval then 'asked' else 'open' end, array[v_uid], case when v_approval then null else private.org_today(p_org) end)
    returning * into v;
  else
    v_hired := private.hr_vacancy_hired(o.id);
    if v.places < v_hired then raise exception 'People are hired for more places than that.' using errcode = 'P0001'; end if;
    v_again := o.state <> 'open' and not (o.state = 'filled' and v.places = o.places)
      or v.places > o.places or v.position_id <> o.position_id or v.location_id <> o.location_id or v.department_id is distinct from o.department_id
      or v.pay_per <> o.pay_per or coalesce(v.pay_to_pence, v.pay_from_pence, 0) > coalesce(o.pay_to_pence, o.pay_from_pence, 0)
      or v.pay_from_pence is null and o.pay_from_pence is not null;                     -- "no pay given" is not lower pay
    v.state := case when v_again and v_approval then 'asked' when v_hired >= v.places then 'filled' else 'open' end;
    update private.hr_vacancies x set version = o.version + 1, position_id = v.position_id, location_id = v.location_id, department_id = v.department_id, places = v.places, hours = v.hours,
      pay_from_pence = v.pay_from_pence, pay_to_pence = v.pay_to_pence, pay_per = v.pay_per, show_pay = v.show_pay, about = v.about, why = v.why, replaces_id = v.replaces_id, note = v.note,
      score_questions = v.score_questions, on_page = v.on_page, state = v.state,
      -- a new round of approval starts with whoever asks now; earlier authors of a request still waiting stay
      authors = case when v_again and o.state in ('asked', 'sent_back') then array(select distinct a from unnest(o.authors || v_uid) a) when v_again then array[v_uid] else o.authors end,
      decided_by = case when v.state = 'asked' then null else o.decided_by end, decided_at = case when v.state = 'asked' then null else o.decided_at end,
      decision_note = case when v.state = 'asked' then null else o.decision_note end,
      opened_on = case when v.state = 'open' then coalesce(o.opened_on, private.org_today(p_org)) else o.opened_on end,
      ended_on = case when v.state = 'filled' then coalesce(o.ended_on, private.org_today(p_org)) end
    where x.id = o.id returning * into v;
  end if;
  if v.state = 'asked' and (o.id is null or o.state <> 'asked') then perform private.hr_ask_approvers(v); end if;
  perform private.hr_log(p_org, null, 'save_vacancy', jsonb_build_object('record_id', v.id));
  return v.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.job_public_status(p_token text, p_do text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare y private.hr_applications; a private.hr_applicants; v_today date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select x.* into y from private.hr_applications x join public.organisations o on o.id = x.organisation_id and o.archived_at is null and o.suspended_at is null
  where x.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if y.id is null then return null; end if;
  select * into a from private.hr_applicants where id = y.applicant_id for update;
  if a.id is null then return null; end if;
  v_today := private.org_today(a.organisation_id);
  if p_do = 'withdraw' and (y.first and a.stage not in ('hired', 'not_this_time', 'withdrew') or not y.first and y.withdrew_on is null) then
    update private.hr_applications set withdrew_on = v_today where id = y.id returning * into y;
    -- only the first link speaks for the application; from a later one the manager sees a line and asks
    if y.first then
      update private.hr_applicants set version = version + 1, stage = 'withdrew', decided_on = v_today, moved_on = v_today where id = a.id returning * into a;
    end if;
  elsif p_do in ('keep', 'forget') then
    update private.hr_applications set keep_until = case when p_do = 'keep' then (v_today + interval '12 months')::date end where id = y.id returning * into y;
    if p_do = 'forget' and y.first then update private.hr_applications set keep_until = null where applicant_id = a.id and keep_until is not null; end if;
  end if;
  return (select jsonb_build_object('business', o.name, 'demo', o.is_demo, 'job', p.name, 'place', l.name, 'sent_on', (y.sent_at at time zone 'Europe/London')::date,
      'state', case when not y.first then case when y.withdrew_on is null then 'received' else 'withdrew' end when a.stage in ('new', 'shortlist') then case when y.withdrew_on is null then 'received' else 'withdrew' end else a.stage end,
      'interview', case when y.first and a.stage = 'interview' then private.hr_next_interview(a.id) end,
      'phone', j.phone, 'keep_until', y.keep_until, 'months', least(case when y.first then a.keep_months end, private.hr_keep_months(a.organisation_id, 'applicants')))
    from public.organisations o join private.hr_vacancies v on v.id = a.vacancy_id join public.job_positions p on p.id = v.position_id join public.locations l on l.id = v.location_id
    left join private.hr_job_pages j on j.organisation_id = o.id where o.id = a.organisation_id);
end;
$function$;

drop function public.hr_decide_offer(uuid, integer, boolean, text);
drop function private.hr_offer_people(private.hr_applicants, private.hr_vacancies);
drop function private.hr_offer_above(private.hr_vacancies, integer, text);
drop function private.hr_offer_approved(private.hr_vacancies);
drop function private.hr_week_hours(text);
update private.hr_applicant_steps set kind = 'offer', body = null where kind in ('offer_asked', 'offer_approved', 'offer_refused');
alter table private.hr_applicant_steps drop constraint hr_applicant_steps_kind_check;
alter table private.hr_applicant_steps add constraint hr_applicant_steps_kind_check
  check (kind in ('added', 'moved', 'note', 'interview', 'offer', 'hired', 'taken_back', 'joined'));
alter table private.hr_applicants drop constraint hr_applicants_offer_ok, drop column offer_state, drop column offer_by;

-- 20270118030020_salaries_in_file
CREATE OR REPLACE FUNCTION public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS TABLE(membership_id uuid, full_name text, payroll_id text, pay_type text, paid_minutes integer, unapproved_entries integer, rate_pence integer, gross_pence bigint, rota_minutes integer, contracted_hours numeric, leave_minutes integer, leave_pence bigint, training_minutes integer, training_pence bigint, holiday_basis text, rolled_up_pence bigint, sick_days integer, ssp_days integer, ssp_estimate_pence bigint, ssp_notes text[], salary_period_pence bigint, holiday_rate_pence integer, holiday_weeks integer, holiday_pence bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  perform private.hr_log(p_org, null, 'export_payroll',
    jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location));
  return query
  with entries as (
    select te.membership_id,
      (te.clock_in_at at time zone 'Europe/London')::date as work_date,
      te.status,
      coalesce(sh.is_training, false) as tr,
      -- Review C (I5): rolled-up holiday pay as it applied on the day worked.
      (private.rolled_up_on(p_org, (te.clock_in_at at time zone 'Europe/London')::date)
       and private.holiday_basis(te.membership_id, (te.clock_in_at at time zone 'Europe/London')::date) = 'irregular') as rolled,
      greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org
      and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  worked as (
    select e.membership_id,
      max(r.pay_type) as rtype,
      coalesce(sum(e.mins) filter (where e.status = 'approved'), 0)::int as mins,
      count(*) filter (where e.status <> 'approved')::int as unapproved,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and r.pay_type = 'hourly'), 0)::bigint as gross,
      coalesce(sum(e.mins) filter (where e.status = 'approved' and e.tr), 0)::int as tmins,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.tr and r.pay_type = 'hourly'), 0)::bigint as tpence,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.rolled and r.pay_type = 'hourly'), 0)::bigint as rgross
    from entries e
    left join lateral private.rate_on(e.membership_id, e.work_date) r on true
    group by e.membership_id
  ),
  rota as (
    select s.membership_id,
      sum(greatest(0, round(extract(epoch from (s.ends_at - s.starts_at)) / 60)::int - s.break_minutes))::int as mins
    from public.shifts s
    where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
      and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or s.location_id = p_location)
    group by s.membership_id
  ),
  lv as (
    select l.membership_id,
      sum(l.minutes)::int as mins,
      coalesce(sum(round(l.minutes * r.amount_pence * l.multiplier / 60.0))
        filter (where r.pay_type = 'hourly'), 0)::bigint as pence,
      max(r.pay_type) as rtype,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      -- Irregular-hours staff paid by the hour and not on rolled-up holiday pay that day: their
      -- paid leave is priced at the 52-week average (minutes × multiplier).
      coalesce(sum(l.minutes * l.multiplier) filter (where r.pay_type = 'hourly'
        and private.holiday_basis(l.membership_id, l.leave_date) = 'irregular'
        and not private.rolled_up_on(p_org, l.leave_date)), 0) as hmins
    from private.paid_leave_days(p_org, p_from, p_to) l
    left join lateral private.rate_on(l.membership_id, l.leave_date) r on true
    where p_location is null or private.pay_home(l.membership_id) = p_location
    group by l.membership_id
  ),
  sick as (
    select x.membership_id, x.sick_days, x.ssp_days, x.ssp_pence, x.notes
    from private.ssp_estimate(p_org, p_from, p_to) x
    where p_location is null or private.pay_home(x.membership_id) = p_location
  ),
  -- The 52-week rate only for the people with leave to price: the planner ran it for everybody.
  hol as materialized (
    select l.membership_id, h.rate_pence, h.weeks
    from lv l cross join lateral private.holiday_rate(l.membership_id, p_from) h
    where l.hmins > 0
  ),
  people as (
    select w.membership_id from worked w
    union select r.membership_id from rota r
    union select l.membership_id from lv l
    union select k.membership_id from sick k
  )
  select m.id,
    coalesce(p.full_name, '')::text,
    sp.payroll_id,
    coalesce(w.rtype, l.rtype, (select r.pay_type from private.rate_on(m.id, p_to) r)),
    coalesce(w.mins, 0),
    coalesce(w.unapproved, 0),
    coalesce(w.rate, l.rate),
    coalesce(w.gross, 0),
    coalesce(ro.mins, 0),
    rp.contracted_hours,
    coalesce(l.mins, 0),
    coalesce(l.pence, 0),
    coalesce(w.tmins, 0),
    coalesce(w.tpence, 0),
    private.holiday_basis(m.id, p_to),
    round(coalesce(w.rgross, 0) * 0.1207)::bigint,
    coalesce(k.sick_days, 0),
    coalesce(k.ssp_days, 0),
    k.ssp_pence,
    coalesce(k.notes, '{}'::text[]),
    coalesce((select round(r.amount_pence / case st.period when 'weekly' then 52.0 else 12.0 end)::bigint
              from private.rate_on(m.id, p_to) r where r.pay_type = 'salary' and (p_location is null or private.pay_home(m.id) = p_location)), 0),
    case when coalesce(l.hmins, 0) > 0 then round(hr.rate_pence)::int end,
    case when coalesce(l.hmins, 0) > 0 then hr.weeks end,
    case when coalesce(l.hmins, 0) > 0 and hr.rate_pence is not null
         then round(l.hmins * hr.rate_pence / 60.0)::bigint else 0 end
  from people x
  cross join (select coalesce((select s.holiday_pay_period from public.rota_settings s
                               where s.organisation_id = p_org), 'monthly') as period) st
  join public.memberships m on m.id = x.membership_id and m.organisation_id = p_org
  join public.profiles p on p.id = m.user_id
  left join worked w on w.membership_id = m.id
  left join rota ro on ro.membership_id = m.id
  left join lv l on l.membership_id = m.id
  left join sick k on k.membership_id = m.id
  left join public.rota_people rp on rp.membership_id = m.id
  left join private.staff_personal sp on sp.membership_id = m.id
  left join hol hr on hr.membership_id = m.id
  where m.id in (select private.rls_hr_people('pay.manage'))
  order by p.full_name;
end;
$function$;

CREATE OR REPLACE FUNCTION private.pay_file_notes(p_org uuid, p_from date, p_to date, p_location uuid)
 RETURNS TABLE(check_key text, membership_id uuid, day date, n integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with person as materialized (
    select m.id, private.pay_home(m.id) as home, (private.rate_on(m.id, p_from)).pay_type as before, (private.rate_on(m.id, p_to)).pay_type as after,
      -- a start date nobody entered is only the day the person was added to Taventra (as in private.fin_wage_parts_to)
      case when sp.start_date is not null or m.starts_on <> (m.joined_at at time zone 'Europe/London')::date then m.starts_on
           else least(m.starts_on, (select min(pr.effective_from) from private.pay_rates pr where pr.membership_id = m.id)) end as first_day,
      coalesce(m.ends_on, case when m.deleted_at is not null then (m.deleted_at at time zone 'Europe/London')::date
                               when m.status <> 'active' then (m.updated_at at time zone 'Europe/London')::date end) as last_day
    from public.memberships m left join public.staff_profiles sp on sp.membership_id = m.id where m.organisation_id = p_org
  ), here as materialized (
    select w.* from person w where w.first_day <= p_to and coalesce(w.last_day, p_to) >= p_from and (p_location is null or w.home = p_location)
  ), away as materialized (
    select l.membership_id as mid from private.paid_leave_days(p_org, p_from, p_to) l
    union
    select lr.membership_id from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    where lr.organisation_id = p_org and lr.status = 'approved' and lr.starts_on <= p_to and lr.ends_on >= p_from
  )
  select 'salary_missing', h.id, null::date, null::integer from here h
  where h.after = 'salary' and h.id not in (select a.mid from away a)
    and not exists (select 1 from public.time_entries te where te.membership_id = h.id and te.clock_out_at is not null and (p_location is null or te.location_id = p_location)
                    and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to)
    and not exists (select 1 from public.shifts s where s.membership_id = h.id and s.status = 'published' and (p_location is null or s.location_id = p_location)
                    and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to)
  union all
  select 'salary_part', x.id, min(x.day), null from (
    select h.id, h.first_day as day from here h where h.after = 'salary' and h.first_day > p_from
    union all
    select h.id, h.last_day from here h where h.after = 'salary' and h.last_day < p_to
    union all
    select h.id, pr.effective_from from here h join private.pay_rates pr on pr.membership_id = h.id and pr.effective_from > p_from and pr.effective_from <= p_to
    where h.after = 'salary' or h.before = 'salary' or pr.pay_type = 'salary'
    union all
    select h.id, greatest(lr.starts_on, p_from) from here h join public.leave_requests lr on lr.membership_id = h.id and lr.status = 'approved' and lr.start_time is null
      and lr.starts_on <= p_to and lr.ends_on >= p_from join public.leave_types lt on lt.id = lr.leave_type_id and lt.pay_type = 'unpaid'
    where h.after = 'salary') x group by x.id
  union all
  -- payroll_export() gives the salary of one month (28 to 31 days here) or one week, whatever the length of the period
  select 'salary_' || case z.weekly when true then 'week' else 'month' end, h.id, null, p_to - p_from + 1
  from here h cross join (select coalesce((select s.holiday_pay_period from public.rota_settings s where s.organisation_id = p_org) = 'weekly', false) as weekly) z
  where h.after = 'salary' and not case when z.weekly then p_to - p_from = 6 else p_to - p_from between 27 and 30 end
  union all
  select 'other_property', h.id, null, count(*)::integer from here h join public.time_entries te on te.membership_id = h.id
  where p_location is not null and te.location_id is distinct from p_location and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  group by h.id
  union all
  select 'no_property', p.id, null, null from person p
  where p_location is not null and p.home is null and p.first_day <= p_to and coalesce(p.last_day, p_to) >= p_from and (p.after = 'salary' or p.id in (select a.mid from away a));
$function$;

drop function private.pay_salaries(uuid, date, date, uuid);

-- 20270118030010_pay_second_off
CREATE OR REPLACE FUNCTION public.hr_setup(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s private.hr_settings;
  v_all boolean;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then
    raise exception 'You cannot see HR set-up.' using errcode = '42501';
  end if;
  s := private.hr_settings_of(p_org);
  v_all := private.has_permission(p_org, 'locations.access_all');
  return jsonb_build_object(
    'version', s.version,
    'can_edit', v_all,
    'can_switch_approvals', v_all and private.has_permission(p_org, 'hr.approve'),
    'updated_at', s.updated_at,
    'settings', jsonb_build_object(
      -- somebody limited to some properties sees the choices, not the names of people elsewhere
      'report_readers', case when v_all then to_jsonb(s.report_readers) else '[]'::jsonb end,
      'outside_name', s.outside_name, 'outside_phone', s.outside_phone,
      'reports_without_name', s.reports_without_name,
      'dpia', (select coalesce(jsonb_object_agg(e.key, jsonb_build_object('on', e.value -> 'on', 'recorded_at', e.value -> 'recorded_at',
                 'by_name', private.person_name(p.preferred_name, p.full_name))), '{}'::jsonb)
               from jsonb_each(s.dpia) e left join public.profiles p on p.id = (e.value ->> 'by')::uuid),
      'parts', (select jsonb_object_agg(x, x = any (s.parts_on)) from unnest('{cases,accidents,surveys,applicants}'::text[]) x),
      'vacancy_approval', s.vacancy_approval, 'job_page', s.job_page, 'pay_second_person', s.pay_second_person,
      'tips_by', s.tips_by, 'tips_way', s.tips_way, 'one_to_one_every_weeks', s.one_to_one_every_weeks,
      'share_one_to_ones', s.share_one_to_ones, 'service_reminder', s.service_reminder, 'service_reminder_days', s.service_reminder_days,
      'key_figures', s.key_figures, 'thanks_seen_by', s.thanks_seen_by,
      'survey_min_answers', s.survey_min_answers, 'survey_written', s.survey_written, 'help_lines', s.help_lines),
    'speak_up_on', private.hr_part_on(p_org, 'speak_up'),
    -- the chosen readers who still count
    'readers', case when v_all then (select coalesce(jsonb_agg(r), '[]'::jsonb) from private.hr_report_readers(p_org) r) else '[]'::jsonb end,
    -- who can be chosen: people who may handle cases
    'people', case when v_all then (
        select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name))
                                  order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]'::jsonb)
        from public.memberships m
        join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases'
        left join public.profiles p on p.id = m.user_id
        where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null) else '[]'::jsonb end,
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]'::jsonb)
                  from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'retention', (select jsonb_agg(jsonb_build_object('kind', k.kind, 'months', private.hr_keep_months(p_org, k.kind),
                    'starts_as', k.default_months, 'least', k.min_months, 'most', k.max_months, 'by_law', k.law_line is not null)
                    order by k.sort)
                  from private.hr_retention_kinds k));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_save_setup(p_org uuid, p_seen integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_allowed constant text[] := '{report_readers,outside_name,outside_phone,reports_without_name,dpia,parts,vacancy_approval,job_page,pay_second_person,tips_by,tips_way,one_to_one_every_weeks,share_one_to_ones,service_reminder,service_reminder_days,key_figures,thanks_seen_by,survey_min_answers,survey_written,help_lines,retention}';
  c_parts constant text[] := '{cases,accidents,surveys,applicants}';
  c_figures constant text[] := '{checks_on_time,procedures_read,certificates_in_date,issues_on_time,bookings_served,rooms_finished}';
  c_check constant text := 'Please check the details and try again.';
  v_uid constant uuid := (select auth.uid());
  s private.hr_settings;
  o private.hr_settings;
  k text; v jsonb; e record; r record; n integer; v_day date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change HR set-up.' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 60000 then raise exception '%', c_check using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k <> all (c_allowed) then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  insert into private.hr_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.hr_settings where organisation_id = p_org for update;
  if p_seen is distinct from s.version then
    raise exception 'Somebody else changed HR set-up in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  o := s;

  -- yes or no
  foreach k in array '{reports_without_name,vacancy_approval,pay_second_person,share_one_to_ones,service_reminder,survey_written}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;
  -- whole numbers
  foreach k in array '{one_to_one_every_weeks,service_reminder_days,survey_min_answers}'::text[] loop
    if p_payload ? k and not (jsonb_typeof(p_payload -> k) = 'number' and p_payload ->> k ~ '^[0-9]{1,3}$')
       and not (k = 'one_to_one_every_weeks' and jsonb_typeof(p_payload -> k) = 'null') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
  end loop;
  -- words
  foreach k in array '{outside_name,outside_phone,tips_by,tips_way,thanks_seen_by}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) not in ('string', 'null') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  if p_payload ? 'reports_without_name' then s.reports_without_name := (p_payload ->> 'reports_without_name')::boolean; end if;
  if p_payload ? 'vacancy_approval' then s.vacancy_approval := (p_payload ->> 'vacancy_approval')::boolean; end if;
  if p_payload ? 'pay_second_person' then s.pay_second_person := (p_payload ->> 'pay_second_person')::boolean; end if;
  if (o.vacancy_approval and not s.vacancy_approval or o.pay_second_person and not s.pay_second_person)
     and not private.has_permission(p_org, 'hr.approve') then
    raise exception 'Only somebody who may approve can switch an approval off.' using errcode = '42501';
  end if;
  if p_payload ? 'service_reminder' then s.service_reminder := (p_payload ->> 'service_reminder')::boolean; end if;
  if p_payload ? 'share_one_to_ones' then s.share_one_to_ones := (p_payload ->> 'share_one_to_ones')::boolean; end if;
  if p_payload ? 'survey_written' then s.survey_written := (p_payload ->> 'survey_written')::boolean; end if;
  if p_payload ? 'one_to_one_every_weeks' then
    s.one_to_one_every_weeks := (p_payload ->> 'one_to_one_every_weeks')::integer;
    if s.one_to_one_every_weeks not between 1 and 52 then raise exception 'Choose 1 to 52 weeks between one-to-ones.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'service_reminder_days' then
    s.service_reminder_days := (p_payload ->> 'service_reminder_days')::integer;
    if s.service_reminder_days not between 1 and 150 then raise exception 'Choose 1 to 150 days for the six-month reminder.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'survey_min_answers' then
    s.survey_min_answers := (p_payload ->> 'survey_min_answers')::integer;
    if s.survey_min_answers not between 5 and 50 then raise exception 'Survey results need at least 5 answers (50 at most).' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'thanks_seen_by' then
    s.thanks_seen_by := p_payload ->> 'thanks_seen_by';
    if s.thanks_seen_by is null or s.thanks_seen_by not in ('person', 'team') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end if;

  if p_payload ? 'tips_by' then s.tips_by := nullif(p_payload ->> 'tips_by', ''); end if;
  if p_payload ? 'tips_way' then s.tips_way := nullif(p_payload ->> 'tips_way', ''); end if;
  if s.tips_by not in ('we', 'tronc') or s.tips_way not in ('hours', 'equal', 'points') then raise exception '%', c_check using errcode = 'P0001'; end if;
  if s.tips_way is not null and s.tips_by is distinct from 'we' then
    if p_payload ->> 'tips_way' is not null then
      raise exception 'With an independent tronc operator, the operator decides how tips are shared.' using errcode = 'P0001';
    end if;
    s.tips_way := null;
  end if;

  if p_payload ? 'outside_name' then s.outside_name := nullif(btrim(p_payload ->> 'outside_name'), ''); end if;
  if p_payload ? 'outside_phone' then s.outside_phone := nullif(btrim(p_payload ->> 'outside_phone'), ''); end if;
  if num_nonnulls(s.outside_name, s.outside_phone) = 1 or char_length(s.outside_name) not between 2 and 80 or s.outside_phone !~ '^[0-9+() ]{3,30}$' then
    raise exception 'Give the name and the phone number of the person outside the business.' using errcode = 'P0001';
  end if;

  if p_payload ? 'report_readers' then
    v := p_payload -> 'report_readers';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then raise exception '%', c_check using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct m.id), '{}') into s.report_readers
    from jsonb_array_elements_text(v) x
    join public.memberships m on m.id = private.try_uuid(x) and m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases';
    if cardinality(s.report_readers) <> jsonb_array_length(v) then
      raise exception 'Choose people who are allowed to handle cases, each one once.' using errcode = 'P0001';
    end if;
    if cardinality(s.report_readers) = 1 then
      raise exception 'Choose at least two people to receive confidential reports.' using errcode = 'P0001';
    end if;
  end if;

  -- the dates first, then the switches, so both can come together
  if p_payload ? 'dpia' then
    v := p_payload -> 'dpia';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each_text(v) loop
      if e.key <> all (c_parts) then raise exception '%', c_check using errcode = 'P0001'; end if;
      if nullif(e.value, '') is null then
        s.dpia := s.dpia - e.key;
      else
        begin v_day := e.value::date; exception when others then raise exception '%', c_check using errcode = 'P0001'; end;
        if v_day > private.org_today(p_org) or v_day < date '2018-05-25' then
          raise exception 'The date your DPIA was signed can''t be in the future.' using errcode = 'P0001';
        end if;
        if s.dpia -> e.key ->> 'on' is distinct from v_day::text then
          s.dpia := s.dpia || jsonb_build_object(e.key, jsonb_build_object('on', v_day, 'by', v_uid, 'recorded_at', now()));
        end if;
      end if;
    end loop;
  end if;
  if p_payload ? 'parts' then
    v := p_payload -> 'parts';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      if e.key <> all (c_parts) or jsonb_typeof(e.value) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
      s.parts_on := array_remove(s.parts_on, e.key);
      if e.value::boolean then s.parts_on := s.parts_on || e.key; end if;
    end loop;
  end if;
  foreach k in array s.parts_on loop
    if s.dpia -> k ->> 'on' is null then
      raise exception 'Record the date of your DPIA first. This part stays off without it.' using errcode = 'P0001';
    end if;
  end loop;

  if p_payload ? 'job_page' then
    v := p_payload -> 'job_page';
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'on') is distinct from 'boolean'
       or jsonb_typeof(coalesce(v -> 'text', '""')) <> 'string' or char_length(coalesce(v ->> 'text', '')) > 2000
       or jsonb_typeof(coalesce(v -> 'questions', '[]')) <> 'array' or jsonb_typeof(coalesce(v -> 'pictures', '[]')) <> 'array' then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(v -> 'questions', '[]')) > 5 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'questions', '[]')) q
         where jsonb_typeof(q) <> 'string' or char_length(btrim(q #>> '{}')) not between 3 and 200) then
      raise exception 'Up to 5 questions of your own, 3 to 200 characters each.' using errcode = 'P0001';
    end if;
    -- pictures: only files of this business with a made-up name; the store for them comes with the job page
    if jsonb_array_length(coalesce(v -> 'pictures', '[]')) > 6 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'pictures', '[]')) q
         where jsonb_typeof(q) <> 'string' or q #>> '{}' !~ ('^' || p_org || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')) then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if (v ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
      raise exception 'Switch on applicants first, with the date of your DPIA. The job page needs it.' using errcode = 'P0001';
    end if;
    s.job_page := jsonb_build_object('on', v -> 'on', 'text', btrim(coalesce(v ->> 'text', '')), 'pictures', coalesce(v -> 'pictures', '[]'),
      'questions', (select coalesce(jsonb_agg(btrim(q) order by i), '[]') from jsonb_array_elements_text(coalesce(v -> 'questions', '[]')) with ordinality x(q, i)));
  elsif (s.job_page ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
    s.job_page := s.job_page || '{"on": false}';
  end if;

  if p_payload ? 'key_figures' then
    v := p_payload -> 'key_figures';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    s.key_figures := '{}';
    for e in select * from jsonb_each(v) loop
      if jsonb_typeof(e.value) <> 'array' or exists (select 1 from jsonb_array_elements(e.value) f where f #>> '{}' <> all (c_figures))
         or not exists (select 1 from public.job_positions j where j.id = private.try_uuid(e.key) and j.organisation_id = p_org) then
        raise exception '%', c_check using errcode = 'P0001';
      end if;
      if jsonb_array_length(e.value) > 0 then
        s.key_figures := s.key_figures || jsonb_build_object(e.key, (select jsonb_agg(distinct f) from jsonb_array_elements(e.value) f));
      end if;
    end loop;
  end if;

  if p_payload ? 'help_lines' then
    v := p_payload -> 'help_lines';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 10 or exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'object') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if exists (select 1 from jsonb_array_elements(v) x
               where char_length(btrim(coalesce(x ->> 'name', ''))) not between 2 and 80
                  or coalesce(btrim(x ->> 'phone'), '') = '' and coalesce(btrim(x ->> 'web'), '') = ''
                  or coalesce(btrim(x ->> 'phone'), '') !~ '^[0-9+() ]{0,30}$'
                  or coalesce(btrim(x ->> 'web'), '') !~ '^(https://[^[:space:]<>"]+)?$'
                  or char_length(coalesce(x ->> 'web', '')) > 300) then
      raise exception 'Each help line needs a name, and a phone number or a web address that starts with https://' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('name', btrim(x ->> 'name'), 'phone', coalesce(btrim(x ->> 'phone'), ''), 'web', coalesce(btrim(x ->> 'web'), '')) order by i), '[]')
      into s.help_lines from jsonb_array_elements(v) with ordinality y(x, i);
  end if;

  if p_payload ? 'retention' then
    v := p_payload -> 'retention';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      select * into r from private.hr_retention_kinds x where x.kind = e.key;
      if not found or jsonb_typeof(e.value) <> 'number' or e.value #>> '{}' !~ '^[0-9]{1,3}$' then raise exception '%', c_check using errcode = 'P0001'; end if;
      n := (e.value #>> '{}')::integer;
      if n < r.min_months then
        raise exception '% can''t be kept for less than %.%', r.name, private.hr_months_words(r.min_months),
          case when r.law_line is null then '' else ' This follows ' || r.law_line || '.' end using errcode = 'P0001';
      elsif n > r.max_months then
        raise exception '% can''t be kept for longer than %.', r.name, private.hr_months_words(r.max_months) using errcode = 'P0001';
      end if;
      insert into private.hr_retention (organisation_id, kind, months) values (p_org, e.key, n)
      on conflict (organisation_id, kind) do update set months = excluded.months;
    end loop;
  end if;

  s.version := o.version + 1; s.updated_by := v_uid; s.updated_at := now();
  update private.hr_settings x set
    version = s.version, report_readers = s.report_readers, outside_name = s.outside_name, outside_phone = s.outside_phone,
    reports_without_name = s.reports_without_name, dpia = s.dpia, parts_on = s.parts_on, vacancy_approval = s.vacancy_approval,
    job_page = s.job_page, pay_second_person = s.pay_second_person, tips_by = s.tips_by, tips_way = s.tips_way,
    one_to_one_every_weeks = s.one_to_one_every_weeks, share_one_to_ones = s.share_one_to_ones, service_reminder = s.service_reminder, service_reminder_days = s.service_reminder_days,
    key_figures = s.key_figures, thanks_seen_by = s.thanks_seen_by, survey_min_answers = s.survey_min_answers,
    survey_written = s.survey_written, help_lines = s.help_lines, updated_by = s.updated_by, updated_at = s.updated_at
  where x.organisation_id = p_org;
  if o.pay_second_person and not s.pay_second_person or o.vacancy_approval and not s.vacancy_approval then
    perform private.notify(p_org, x.u, 'hr.approval_off', 'An approval step was switched off', 'Open HR set-up to see it. If you did not expect this, ask who changed it.', '/staff/hr-setup')
    from private.members_with_permission(p_org, 'hr.approve') x(u);
  end if;
  -- which choices, never what they were set to
  perform private.hr_log(p_org, null, 'save_setup', jsonb_build_object('changed', (select jsonb_agg(x order by x) from jsonb_object_keys(p_payload) x)));
  return jsonb_build_object('version', s.version);
end;
$function$;

drop function public.hr_answer_second_off(uuid, text);
drop function public.hr_ask_second_off(uuid, boolean);
drop function private.hr_second_off_do(private.hr_second_off, boolean);
drop function private.hr_second_off_people(uuid);
drop table private.hr_second_off;
delete from private.hr_access_log where action = 'ask_second_off';
delete from private.hr_log_actions where action = 'ask_second_off';

