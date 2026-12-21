-- Taventra Hub · Accepting an invitation keeps someone's home and main department (review fix, 21/12/2026)
--
-- accept_invitation (20261222130000) always inserted the invited property's row with
-- is_primary = true. For someone re-invited (a second property, or the same one with another
-- department) that gave them a second home row, which can move sickness cost, performance summary
-- and new-starter figures to another property, and with 20261222140200 it must also not create a
-- second main department at a property. Now: is_primary only when the person has no home row
-- anywhere; is_main_department only when that property has no main department for them yet.
-- Body as in 20261222130000 otherwise.
create or replace function public.accept_invitation(p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_inv public.invitations;
  v_existing public.memberships;
  v_membership uuid;
  v_slug text;
begin
  if v_user is null then
    raise exception 'You must be signed in to accept an invitation.' using errcode = '28000';
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'This invitation link is invalid.' using errcode = '22023';
  end if;

  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;

  if not found or v_inv.revoked_at is not null then
    raise exception 'This invitation link is invalid or has been withdrawn.' using errcode = '22023';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used.' using errcode = '22023';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'This invitation has expired. Ask your manager for a new link.' using errcode = '22023';
  end if;

  select u.email into v_email from auth.users u
  where u.id = v_user and u.email_confirmed_at is not null;
  if v_email is null or lower(v_email) <> lower(v_inv.email::text) then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;

  select slug into v_slug from public.organisations
  where id = v_inv.organisation_id and archived_at is null;
  if v_slug is null then
    raise exception 'This organisation is no longer available.' using errcode = '22023';
  end if;

  select * into v_existing from public.memberships
  where organisation_id = v_inv.organisation_id and user_id = v_user
  for update;

  if found then
    if v_existing.deleted_at is not null then
      -- Re-joining after being deleted: same membership (records stay linked), new role.
      -- Dates are left as they are (a manager changes them with set_member_dates).
      update public.memberships
      set status = 'active', deleted_at = null, role_id = v_inv.role_id, joined_at = now()
      where id = v_existing.id;
      update public.deleted_members set restored_at = now()
      where membership_id = v_existing.id and restored_at is null;
    elsif v_existing.status <> 'active' then
      raise exception 'Your access to this organisation is suspended.' using errcode = '42501';
    end if;
    v_membership := v_existing.id;
  else
    insert into public.profiles (id) values (v_user) on conflict (id) do nothing;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on)
    values (v_inv.organisation_id, v_user, v_inv.role_id,
            coalesce(v_inv.starts_on, (now() at time zone 'Europe/London')::date))
    returning id into v_membership;
  end if;

  if v_inv.full_name is not null then
    update public.profiles set full_name = v_inv.full_name
    where id = v_user and (full_name is null or btrim(full_name) = '');
  end if;

  if v_inv.location_id is not null then
    -- Home row only when they have none anywhere; main department only when the property has
    -- none for them yet (someone re-invited keeps their home and main department).
    insert into public.employee_assignments
      (organisation_id, membership_id, location_id, department_id, job_position_id, is_primary, is_main_department)
    values (v_inv.organisation_id, v_membership, v_inv.location_id, v_inv.department_id, v_inv.job_position_id,
            not exists (select 1 from public.employee_assignments ea
                        where ea.membership_id = v_membership and ea.is_primary),
            v_inv.department_id is not null and not exists (
              select 1 from public.employee_assignments ea
              where ea.membership_id = v_membership and ea.location_id = v_inv.location_id
                and ea.is_main_department))
    on conflict do nothing;
    -- additional: the other departments (still current and at that property).
    if v_inv.department_id is not null then
      insert into public.employee_assignments
        (organisation_id, membership_id, location_id, department_id, job_position_id, is_primary)
      select v_inv.organisation_id, v_membership, v_inv.location_id, d.id, v_inv.job_position_id, false
      from public.departments d
      where d.id = any (v_inv.additional_department_ids)
        and d.organisation_id = v_inv.organisation_id and d.location_id = v_inv.location_id
        and d.archived_at is null
      on conflict do nothing;
    end if;
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;

  return v_slug;
end;
$$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;
