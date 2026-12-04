-- Delete a person from a business, keep a record for 10 years (owner decision,
-- 04/12/2026: "allow to delete but create a page for deleted users and keep
-- them for 10 years").
--
-- Deleting a person:
--   * marks the membership deleted (status 'suspended' + deleted_at), so they
--     lose all access but their time, pay, leave and food-safety records stay
--     linked for the employer's own record-keeping;
--   * writes a snapshot to public.deleted_members (name, email, role,
--     properties, who deleted them, why, and the date it is kept until);
--   * removes their notifications in that business.
-- After 10 years a daily job deletes the membership (and with it the person's
-- records in that business), the archive row and, when they belong to no other
-- business, their sign-in account.
--
-- Also fixes the bug scan finding "deleting a user fails": five NOT NULL
-- columns had ON DELETE SET NULL, so removing an account raised 23502. And an
-- account removed directly (e.g. in the Supabase dashboard) silently deleted
-- every membership and, by cascade, the person's time and pay records. The
-- membership link is now ON DELETE RESTRICT: delete the person in Taventra.

-- 1. Columns that must allow NULL once an account is gone ----------------------
alter table public.briefings alter column published_by drop not null;
alter table public.checklist_responses alter column responded_by drop not null;
alter table public.handovers alter column author_id drop not null;
alter table public.incident_reports alter column reported_by drop not null;
alter table public.rota_overrides alter column overridden_by drop not null;

-- 2. Memberships survive an account deletion attempt ---------------------------
alter table public.memberships drop constraint memberships_user_id_fkey;
alter table public.memberships
  add constraint memberships_user_id_fkey foreign key (user_id)
  references public.profiles (id) on delete restrict;

alter table public.memberships add column deleted_at timestamptz;
comment on column public.memberships.deleted_at is
  'Set when the person was deleted from the business (status is then suspended). See public.deleted_members.';

-- 3. Archive -------------------------------------------------------------------
create table public.deleted_members (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  user_id uuid not null,
  full_name text not null,
  email text,
  role_name text,
  properties text[] not null default '{}',
  joined_at timestamptz,
  deleted_at timestamptz not null default now(),
  deleted_by uuid,
  deleted_by_name text,
  reason text check (reason is null or char_length(reason) <= 500),
  retain_until date not null,
  restored_at timestamptz,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on table public.deleted_members is
  'People deleted from a business. Kept for 10 years (retain_until), then removed by private.purge_deleted_members(). Written only by SECURITY DEFINER functions.';
create index deleted_members_org_idx on public.deleted_members (organisation_id, deleted_at desc);
create index deleted_members_membership_idx on public.deleted_members (membership_id);

alter table public.deleted_members enable row level security;
revoke all on public.deleted_members from anon, authenticated;
grant select on public.deleted_members to authenticated;
create policy "People managers can view deleted people"
  on public.deleted_members for select to authenticated
  using (organisation_id in (select private.rls_permission_orgs('people.manage')));

-- 4. A deleted membership cannot be switched back on through the API -----------
create or replace function private.membership_deleted_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new; -- our own SECURITY DEFINER functions (delete, restore on re-invite)
  end if;
  if old.deleted_at is not null then
    raise exception 'This person was deleted. Invite them again to give them access.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.membership_deleted_guard() from public;
create trigger memberships_deleted_guard before update on public.memberships
  for each row execute function private.membership_deleted_guard();

-- 5. Delete a person -------------------------------------------------------------
create or replace function public.delete_member(p_membership uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  m public.memberships;
  v_name text;
  v_email text;
  v_role text;
  v_props text[];
  v_by text;
begin
  if v_user is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  select * into m from public.memberships where id = p_membership for update;
  if not found or m.deleted_at is not null then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  if m.user_id = v_user then
    raise exception 'You cannot delete yourself.' using errcode = '42501';
  end if;
  if not private.has_permission(m.organisation_id, 'people.manage')
     or not private.holds_all_role_permissions(m.role_id)
     or not private.can_manage_member(m.id, 'people.manage') then
    raise exception 'You do not have permission to delete this person.' using errcode = '42501';
  end if;
  if p_reason is not null and char_length(p_reason) > 500 then
    raise exception 'Reason is too long.' using errcode = '22023';
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.preferred_name), ''), p.email::text, '—'),
         p.email::text
    into v_name, v_email
  from public.profiles p where p.id = m.user_id;
  select r.name into v_role from public.roles r where r.id = m.role_id;
  select coalesce(array_agg(distinct l.name order by l.name), '{}') into v_props
  from public.employee_assignments a join public.locations l on l.id = a.location_id
  where a.membership_id = m.id;
  select coalesce(nullif(btrim(p.full_name), ''), p.email::text) into v_by
  from public.profiles p where p.id = v_user;

  -- protect_last_owner (status change) still applies: the last owner cannot be deleted.
  update public.memberships set status = 'suspended', deleted_at = now() where id = m.id;

  insert into public.deleted_members
    (organisation_id, membership_id, user_id, full_name, email, role_name, properties,
     joined_at, deleted_by, deleted_by_name, reason, retain_until)
  values
    (m.organisation_id, m.id, m.user_id, coalesce(v_name, '—'), v_email, v_role, v_props,
     m.joined_at, v_user, v_by, nullif(btrim(p_reason), ''),
     ((now() at time zone 'Europe/London')::date + interval '10 years')::date);

  delete from public.notifications where organisation_id = m.organisation_id and recipient_id = m.user_id;
  -- Open invitations for the same email would let them straight back in.
  update public.invitations set revoked_at = now()
  where organisation_id = m.organisation_id and accepted_at is null and revoked_at is null
    and lower(email::text) = lower(coalesce(v_email, ''));
end;
$$;
revoke all on function public.delete_member(uuid, text) from public, anon;
grant execute on function public.delete_member(uuid, text) to authenticated;

-- 6. Re-inviting a deleted person restores their membership ---------------------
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
    insert into public.memberships (organisation_id, user_id, role_id)
    values (v_inv.organisation_id, v_user, v_inv.role_id)
    returning id into v_membership;
  end if;

  if v_inv.location_id is not null then
    insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
    values (v_inv.organisation_id, v_membership, v_inv.location_id, true)
    on conflict do nothing;
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;

  return v_slug;
end;
$$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;

-- 7. Remove records older than 10 years ------------------------------------------
create or replace function private.purge_deleted_members()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select d.id, d.membership_id, d.user_id
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
  loop
    delete from public.memberships where id = r.membership_id; -- cascades to the archive row
    n := n + 1;
    if not exists (select 1 from public.memberships where user_id = r.user_id)
       and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
      delete from auth.users where id = r.user_id;
    end if;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$$;
revoke all on function private.purge_deleted_members() from public, anon, authenticated;

select cron.schedule('purge-deleted-people', '17 3 * * *', 'select private.purge_deleted_members()');
