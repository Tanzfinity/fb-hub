-- Taventra Hub · Demos open without two-step sign-in; real businesses ask as before (owner decision of 30/12/2026).
-- One rule decides, private.two_step_ok(organisation): this session passed the code, or the organisation is a demo. It reads
-- organisations.is_demo each time, so a demo that becomes a real business asks from that moment. Permission, module, property and
-- department are checked as before. The Taventra Console is not a demo and keeps asking the session itself.
-- Roll back: docs/rollback/2027-01-18-owner-decisions.sql

create function private.two_step_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $function$
  select private.session_is_aal2() or exists (select 1 from public.organisations o where o.id = p_org and o.is_demo);
$function$;
revoke all on function private.two_step_ok(uuid) from public, anon;

-- The code is owed by somebody who has an authenticator app, but not by somebody who only uses demos: whoever adds an app to a demo
-- sign-in must not lock the others out. Any membership of a real business, also an ended one, and the Console make it owed.
create function private.two_step_owed() returns boolean
language sql stable security definer set search_path = ''
as $function$
  select private.two_step_pending() and (
    exists (select 1 from private.platform_admins a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.memberships m join public.organisations o on o.id = m.organisation_id where m.user_id = (select auth.uid()) and not o.is_demo)
    or not (exists (select 1 from public.memberships m where m.user_id = (select auth.uid()))
            or exists (select 1 from private.showcase_demo d where d.login_user_id = (select auth.uid()))));
$function$;
revoke all on function private.two_step_owed() from public, anon;
grant execute on function private.two_step_owed() to authenticated;

-- The sign-in that visitors of the example business share: the account page doesn't offer an authenticator app there.
create function public.my_sign_in_is_shared() returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (select 1 from private.showcase_demo d where d.login_user_id = (select auth.uid()));
$function$;
revoke all on function public.my_sign_in_is_shared() from public, anon;
grant execute on function public.my_sign_in_is_shared() to authenticated;

CREATE OR REPLACE FUNCTION private.fin_can(p_org uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(p_org, 'finance')
    and private.has_permission(p_org, p_perm)
    and private.two_step_ok(p_org);
$function$;

CREATE OR REPLACE FUNCTION private.fin_sees_pay(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when private.module_enabled(p_org, 'hr_pay') then private.hr_can(p_org, 'pay.manage')
              else private.is_org_member(p_org) and private.has_permission(p_org, 'pay.manage') and private.two_step_ok(p_org) end;
$function$;

CREATE OR REPLACE FUNCTION private.hr_can(org uuid, perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(org, 'hr_pay')
    and private.has_permission(org, perm)
    and private.two_step_ok(org);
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
  where x.id = p_id and not x.cancelled and private.hr_part_on(x.organisation_id, 'applicants') and private.module_member(x.organisation_id, 'hr_pay') and private.two_step_ok(x.organisation_id)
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
  if a.id is null or not private.two_step_ok(p_org)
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
        'name', case when private.two_step_ok(p_org) then a.name end, 'given', s.given_at is not null) order by i.on_date, i.at_time, i.id), '[]')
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
  if not private.two_step_ok(v.organisation_id) then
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
  if not private.two_step_ok(v.organisation_id) then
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
  if not private.two_step_ok(v.organisation_id) then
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
  if p_password is not null and not private.two_step_ok(v_org) then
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
          and private.two_step_ok(p_org)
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
  if not private.two_step_ok(p_org) then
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
  select private.two_step_owed();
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
    -- 20270105100000: this session still has to pass two-step sign-in. Never in a demo (20270118030050).
    'two_step_pending', (select not org.is_demo and private.two_step_pending() from org)
  ) end;
$function$;
