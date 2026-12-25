-- A business keeps an owner, also when two owners act on each other at the same moment (security check
-- 25/12/2026, F4). Each change counted the other owners before the other one was saved. Changes that
-- take an owner away now wait for one another on the organisation's row; the count is read after the
-- wait. delete_member and every other change of role or status pass through protect_last_owner;
-- set_member_dates counts for itself and takes the same lock.
-- Order of locks everywhere: the membership, then the organisation. FOR NO KEY UPDATE does not hold up
-- people adding records. Only owners are concerned: other people's changes take no extra lock.
-- Two-session check: scripts/db-local/races.sh, R3 to R5.
-- Previous versions: 20261201164905_core_security_functions, 20261204144349_people_employment_dates.
create or replace function private.protect_last_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner_role uuid;
begin
  select id into owner_role
  from public.roles
  where organisation_id = old.organisation_id and key = 'owner' and is_system;

  if old.role_id = owner_role and old.status = 'active'
     and (tg_op = 'DELETE' or new.role_id <> owner_role or new.status <> 'active') then
    perform 1 from public.organisations o where o.id = old.organisation_id for no key update;
  end if;

  if old.role_id = owner_role and old.status = 'active'
     and (tg_op = 'DELETE' or new.role_id <> owner_role or new.status <> 'active')
     and not exists (
       select 1 from public.memberships
       where organisation_id = old.organisation_id
         and role_id = owner_role
         and status = 'active'
         and id <> old.id
     )
     -- allow cascades when the whole organisation is being deleted
     and exists (select 1 from public.organisations where id = old.organisation_id)
  then
    raise exception 'An organisation must keep at least one active owner.'
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$function$;

create or replace function public.set_member_dates(p_membership uuid, p_starts_on date, p_ends_on date, p_end_now boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.memberships;
  v_today date;
  v_end date := p_ends_on;
begin
  select * into m from public.memberships where id = p_membership for update;
  perform private.check_member_manageable(m, 'change the dates of');
  v_today := private.org_today(m.organisation_id);
  if p_end_now then
    v_end := least(coalesce(v_end, v_today), v_today);
  end if;
  if p_starts_on is not null and v_end is not null and v_end < p_starts_on then
    raise exception 'The end date must be on or after the start date.' using errcode = '22023';
  end if;
  if v_end is not null and exists (
       select 1 from public.roles r where r.id = m.role_id and r.key = 'owner') then
    perform 1 from public.organisations o where o.id = m.organisation_id for no key update;
  end if;
  if v_end is not null and exists (
       select 1 from public.roles r where r.id = m.role_id and r.key = 'owner')
     and not exists (
       select 1 from public.memberships o join public.roles r on r.id = o.role_id
       where o.organisation_id = m.organisation_id and o.id <> m.id and r.key = 'owner'
         and o.status = 'active' and o.deleted_at is null and o.ends_on is null) then
    raise exception 'An organisation must keep at least one active owner.' using errcode = 'P0001';
  end if;

  update public.memberships
  set starts_on = p_starts_on,
      ends_on = v_end,
      status = case when v_end is not null and (p_end_now or v_end < v_today) then 'suspended' else status end
  where id = m.id;
  update public.staff_profiles set start_date = p_starts_on
  where membership_id = m.id and start_date is distinct from p_starts_on;

  return case
    when v_end is not null and (p_end_now or v_end < v_today) then 'ended'
    when v_end is not null then 'leaving'
    else 'saved' end;
end;
$function$;
