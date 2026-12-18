-- Taventra Hub · Staff import from a spreadsheet (owner approved 18/12/2026).
-- Invitations can carry a name, department, job position and start date, which are applied
-- when the person accepts. invite_import() creates many invitations in one all-or-nothing
-- call, as the caller, so the invitation policies (people.manage, roles you fully hold,
-- properties you can reach) and triggers apply to every row.
-- Tests: supabase/tests/staff_import_test.sql.

-- 1. Details carried by an invitation -------------------------------------------------
alter table public.invitations
  add column full_name text check (full_name is null or (char_length(full_name) between 1 and 120 and full_name = btrim(full_name))),
  add column department_id uuid,
  add column job_position_id uuid,
  add column starts_on date check (starts_on is null or starts_on between date '2000-01-01' and date '2100-12-31'),
  add constraint invitations_department_fk foreign key (department_id, organisation_id)
    references public.departments (id, organisation_id) on delete set null (department_id),
  add constraint invitations_job_position_fk foreign key (job_position_id, organisation_id)
    references public.job_positions (id, organisation_id) on delete set null (job_position_id);
create index invitations_department_idx on public.invitations (department_id, organisation_id);
create index invitations_job_position_idx on public.invitations (job_position_id, organisation_id);

comment on column public.invitations.full_name is 'Suggested name from a staff import; applied on acceptance only if the person has no name yet.';
comment on column public.invitations.department_id is 'Department at location_id, applied to the assignment on acceptance.';
comment on column public.invitations.job_position_id is 'Job position, applied to the assignment on acceptance.';
comment on column public.invitations.starts_on is 'First day with the business, applied to a new membership on acceptance.';

grant select (full_name, department_id, job_position_id, starts_on) on public.invitations to authenticated;
grant insert (full_name, department_id, job_position_id, starts_on) on public.invitations to authenticated;

-- 2. The details must fit: a live department at the invitation's property that the inviter
--    can reach, and a live job position.
create function private.invitation_details_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.department_id is not null then
    if new.location_id is null or not exists (
      select 1 from public.departments d
      where d.id = new.department_id and d.organisation_id = new.organisation_id
        and d.location_id = new.location_id and d.archived_at is null) then
      raise exception 'Choose a current department at the chosen property.' using errcode = 'P0001';
    end if;
    if not private.can_access_department(new.organisation_id, new.location_id, new.department_id) then
      raise exception 'You can''t invite people into that department.' using errcode = '42501';
    end if;
  end if;
  if new.job_position_id is not null and new.location_id is null then
    raise exception 'Choose a property for the job position.' using errcode = 'P0001';
  end if;
  if new.job_position_id is not null and not exists (
    select 1 from public.job_positions p
    where p.id = new.job_position_id and p.organisation_id = new.organisation_id and p.archived_at is null) then
    raise exception 'Choose a current job position.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.invitation_details_check() from public, anon, authenticated;

create trigger invitations_details_check before insert on public.invitations
  for each row execute function private.invitation_details_check();

-- 3. Many invitations at once ----------------------------------------------------------
-- p_rows: [{email, role_id, location_id?, department_id?, job_position_id?, starts_on?,
-- full_name?, token_hash}]. Open invitations for the same emails are withdrawn first.
-- Returns the number of invitations created. Runs as the caller (policies apply).
create function public.invite_import(p_org uuid, p_rows jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.uid()) is null or not private.has_permission(p_org, 'people.manage') then
    raise exception 'You don''t have permission to invite people.' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Nothing to import.' using errcode = 'P0001';
  end if;
  v_count := jsonb_array_length(p_rows);
  if v_count = 0 then
    raise exception 'Nothing to import.' using errcode = 'P0001';
  end if;
  if v_count > 500 then
    raise exception 'Import up to 500 people at a time.' using errcode = 'P0001';
  end if;
  if (select count(distinct lower(btrim(r ->> 'email'))) from jsonb_array_elements(p_rows) r) <> v_count then
    raise exception 'Each email can appear only once in an import.' using errcode = 'P0001';
  end if;

  update public.invitations i set revoked_at = now()
  where i.organisation_id = p_org and i.accepted_at is null and i.revoked_at is null
    and i.email in (select btrim(r ->> 'email')::extensions.citext from jsonb_array_elements(p_rows) r);

  insert into public.invitations
    (organisation_id, email, role_id, location_id, department_id, job_position_id, starts_on, full_name, token_hash)
  select p_org, btrim(x.email), x.role_id, x.location_id, x.department_id, x.job_position_id, x.starts_on,
         nullif(btrim(x.full_name), ''), x.token_hash
  from jsonb_to_recordset(p_rows) as x(email text, role_id uuid, location_id uuid, department_id uuid,
    job_position_id uuid, starts_on date, full_name text, token_hash text);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.invite_import(uuid, jsonb) from public, anon;
grant execute on function public.invite_import(uuid, jsonb) to authenticated;

-- 4. Accepting applies the details (body from 20261204135541, plus the details) ---------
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
    insert into public.employee_assignments
      (organisation_id, membership_id, location_id, department_id, job_position_id, is_primary)
    values (v_inv.organisation_id, v_membership, v_inv.location_id, v_inv.department_id, v_inv.job_position_id, true)
    on conflict do nothing;
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;

  return v_slug;
end;
$$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;
