-- Taventra Hub · Department home, task 1 (2/3): apply private.rls_spa_locations() to every spa policy and access check.
-- Every existing condition stays; the new one is added with AND, so nobody gains access.
--
-- Policies (previous definitions): 20261216100100 (settings, rooms, treatments, form versions), 20261216100300
-- (appointments), 20261222100000 (opening hours, closures, equipment), 20261222100300 (bookings, packages),
-- 20261222100500 (vouchers), 20261222100600 (waitlist). Appointment history, consents, package items, therapist and
-- equipment links and voucher redemptions read through their parent's policy, so they follow.
-- Functions (previous definitions): private.spa_can 20261216100200, private.spa_can_at 20261216100400,
-- private.spa_voucher_can 20261222100500, private.spa_attention 20261216100800, public.spa_consult_log 20261216100500.
-- All other spa_* functions ask one of these. The nightly retention job asks none, so it still runs with nobody signed in.
-- Reverse: docs/rollback/2026-12-22-department-home-spa.sql. Tests: supabase/tests/spa_department_access_test.sql.

do $p$
declare
  t text;
  p record;
  n integer;
begin
  foreach t in array array['spa_settings', 'spa_rooms', 'spa_treatments', 'spa_opening_hours', 'spa_closures',
                           'spa_equipment', 'spa_packages', 'spa_consent_form_versions', 'spa_consult_form_versions',
                           'spa_appointments', 'spa_bookings', 'spa_waitlist', 'spa_vouchers'] loop
    select count(*) into n from pg_catalog.pg_policies x where x.schemaname = 'public' and x.tablename = t;
    if n <> 1 then
      raise exception 'Expected one policy on %, found %', t, n;
    end if;
    select x.policyname, x.qual into p from pg_catalog.pg_policies x where x.schemaname = 'public' and x.tablename = t;
    execute format('alter policy %I on public.%I using ((%s) and (%s))', p.policyname, t, p.qual,
      'coalesce((organisation_id, location_id) in (select s.organisation_id, s.location_id from private.rls_spa_locations() s), false)'
      -- a voucher for all properties: anyone who can open at least one of the business's spas
      || case when t = 'spa_vouchers' then
           ' or (location_id is null and coalesce(organisation_id in (select s.organisation_id from private.rls_spa_locations() s), false))'
         else '' end);
  end loop;
end
$p$;

create or replace function private.spa_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_org is not null and p_location is not null
    and private.module_member(p_org, 'spa')
    and private.has_permission(p_org, p_perm)
    and private.can_access_location(p_org, p_location)
    and private.can_access_department(p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org))
    and exists (select 1 from private.rls_spa_locations() x where x.organisation_id = p_org and x.location_id = p_location);
$$;

create or replace function private.spa_can_at(p_org uuid, p_location uuid, p_department uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_org is not null and p_location is not null
    and private.module_member(p_org, 'spa')
    and private.has_permission(p_org, p_perm)
    and private.can_access_location(p_org, p_location)
    and private.can_access_department(p_org, p_location, p_department)
    and exists (select 1 from private.rls_spa_locations() x where x.organisation_id = p_org and x.location_id = p_location);
$$;

-- a voucher for all properties (no location) needs at least one spa the person may open
create or replace function private.spa_voucher_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case when p_location is null
              then p_org is not null and private.module_member(p_org, 'spa') and private.has_permission(p_org, p_perm)
                   and exists (select 1 from private.rls_spa_locations() x where x.organisation_id = p_org)
              else coalesce(private.spa_can(p_org, p_location, p_perm), false) end;
$$;

create or replace function private.spa_attention(p_org uuid, p_now timestamptz)
returns table (kind text, appointment_id uuid, location_id uuid, department_id uuid)
language sql stable security definer set search_path = ''
as $$
  with appts as (
    select a.id, a.organisation_id, a.location_id, a.department_id, a.treatment_id, a.starts_at,
           a.clash, a.unmapped_code
    from public.spa_appointments a
    where a.organisation_id = p_org
      and p_org in (select private.rls_module_orgs('spa'))
      and (p_org in (select private.rls_permission_orgs('spa.view'))
           or p_org in (select private.rls_permission_orgs('spa.book'))
           or p_org in (select private.rls_permission_orgs('spa.manage'))
           or p_org in (select private.rls_permission_orgs('spa.consult')))
      and (a.organisation_id, a.location_id) in (select x.organisation_id, x.location_id from private.rls_spa_locations() x)
      and a.status in ('booked', 'checked_in')
      and a.ends_at > p_now
  )
  select 'spa_consent_missing'::text, a.id, a.location_id, a.department_id
  from appts a
  where a.starts_at <= p_now + interval '15 minutes'
    and exists (select 1 from public.spa_consent_form_versions f
                where f.location_id = a.location_id and f.organisation_id = a.organisation_id)
    and not coalesce((select c.given from public.spa_consents c
                      where c.appointment_id = a.id
                      order by c.recorded_at desc, c.id desc limit 1), false)
  union all
  select 'spa_consult_undecided', a.id, a.location_id, a.department_id
  from appts a
  join public.spa_treatments t on t.id = a.treatment_id and t.needs_consultation
  join public.spa_settings s on s.location_id = a.location_id and s.consult_enabled
  where a.starts_at <= p_now + interval '15 minutes'
    and not exists (select 1 from private.spa_consultations c
                    where c.appointment_id = a.id and c.decision is not null)
  union all
  select 'spa_clash', a.id, a.location_id, a.department_id
  from appts a
  where a.clash
  union all
  select 'spa_unmapped_code', a.id, a.location_id, a.department_id
  from appts a
  where a.unmapped_code is not null;
$$;

-- The log is for people who may read the audit log. It holds no answers, but it names who opened whose consultation, so
-- a role limited to some departments sees only the entries of spas it may open; an entry whose booking has gone is left
-- to people with every property or department.
create or replace function public.spa_consult_log(p_org uuid, p_from date, p_to date)
returns table (at timestamptz, action text, appointment_id uuid, actor_name text)
language plpgsql stable security definer set search_path = ''
as $$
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
$$;
