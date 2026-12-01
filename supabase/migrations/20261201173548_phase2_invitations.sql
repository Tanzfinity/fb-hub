-- F&B Hub · Phase 2 · Invitations and role-assignment guards
--
-- Invitations are single-use links bound to an email address. Only the SHA-256
-- hash of the token is stored; the raw token is shown once to the inviter.
-- Acceptance happens through public.accept_invitation(), which checks the
-- signed-in user's confirmed email matches the invitation.

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  email extensions.citext not null
    check (char_length(email::text) between 3 and 254 and email::text ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role_id uuid not null,
  location_id uuid,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  foreign key (role_id, organisation_id) references public.roles (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id)
    on delete set null (location_id),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);

comment on table public.invitations is 'Single-use, email-bound invitation links. token_hash is never readable by clients.';

-- At most one open invitation per email per organisation.
create unique index invitations_one_open_per_email
  on public.invitations (organisation_id, email)
  where accepted_at is null and revoked_at is null;
create index invitations_role_id_idx on public.invitations (role_id);
create index invitations_location_id_idx on public.invitations (location_id);

alter table public.invitations enable row level security;
revoke all on public.invitations from anon, authenticated;

-- token_hash is deliberately excluded from SELECT.
grant select (id, organisation_id, email, role_id, location_id, invited_by, created_at,
  expires_at, accepted_at, accepted_by, revoked_at) on public.invitations to authenticated;
grant insert (organisation_id, email, role_id, location_id, token_hash, expires_at)
  on public.invitations to authenticated;
grant update (revoked_at) on public.invitations to authenticated;

create policy "People managers can view invitations"
  on public.invitations for select to authenticated
  using ((select private.has_permission(organisation_id, 'people.manage')));

-- You can only invite into roles you fully hold, and only to locations you can access.
create policy "People managers can invite into roles they fully hold"
  on public.invitations for insert to authenticated
  with check (
    (select private.has_permission(organisation_id, 'people.manage'))
    and (select private.holds_all_role_permissions(role_id))
    and (location_id is null or (select private.can_access_location(organisation_id, location_id)))
  );

create policy "People managers can withdraw open invitations"
  on public.invitations for update to authenticated
  using (accepted_at is null and (select private.has_permission(organisation_id, 'people.manage')))
  with check ((select private.has_permission(organisation_id, 'people.manage')));

create trigger invitations_audit after insert or update or delete on public.invitations
  for each row execute function private.audit_row_change('organisation_id');

-- Archived roles cannot be assigned, and roles still in use cannot be archived.
create or replace function private.ensure_role_assignable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.roles where id = new.role_id and archived_at is not null) then
    raise exception 'This role has been archived and cannot be assigned.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function private.protect_role_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null and old.archived_at is null then
    if exists (select 1 from public.memberships where role_id = old.id and status = 'active') then
      raise exception 'Move everyone off this role before archiving it.' using errcode = 'P0001';
    end if;
    update public.invitations set revoked_at = now()
      where role_id = old.id and accepted_at is null and revoked_at is null;
  end if;
  return new;
end;
$$;

revoke all on function private.ensure_role_assignable() from public;
revoke all on function private.protect_role_in_use() from public;

create trigger memberships_role_assignable before insert or update of role_id on public.memberships
  for each row execute function private.ensure_role_assignable();
create trigger invitations_role_assignable before insert or update of role_id on public.invitations
  for each row execute function private.ensure_role_assignable();
create trigger roles_protect_in_use before update of archived_at on public.roles
  for each row execute function private.protect_role_in_use();

-- Public preview of an invitation for the landing page (token holders only).
create or replace function public.get_invitation(p_token text)
returns table (organisation_name text, role_name text, email text, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, r.name, i.email::text,
    case
      when i.revoked_at is not null or o.archived_at is not null then 'withdrawn'
      when i.accepted_at is not null then 'used'
      when i.expires_at < now() then 'expired'
      else 'valid'
    end
  from public.invitations i
  join public.organisations o on o.id = i.organisation_id
  join public.roles r on r.id = i.role_id
  where p_token ~ '^[A-Za-z0-9_-]{32,128}$'
    and i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

revoke all on function public.get_invitation(text) from public;
grant execute on function public.get_invitation(text) to anon, authenticated;

-- Accept an invitation as the signed-in user. Returns the organisation slug.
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
  where organisation_id = v_inv.organisation_id and user_id = v_user;

  if found then
    if v_existing.status <> 'active' then
      raise exception 'Your access to this organisation is suspended.' using errcode = '42501';
    end if;
    v_membership := v_existing.id; -- already a member: keep their current role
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
