-- Taventra Hub · Staff email addresses, release 1 of 2: the ways the app may read them (24/12/2026).
-- Every signed-in person can read public.profiles.email of every colleague today. These functions
-- replace those reads; release 2 then takes the column's SELECT grant away (see
-- docs/superpowers/plans/2026-12-22-staff-emails-privacy.md). The grant is left alone here, so the
-- app already in use and open tabs keep working.
--
-- The rule (owner, 23/12/2026), within one business: your own address always; every colleague's for
-- anyone with more access than ordinary staff (supervisors, head chefs, managers, HR, the owner and
-- custom roles like them); ordinary staff nobody else's; never another business's.

-- "More access than ordinary staff" is a management- or supervisor-grade key, the same two lists the
-- workspace level uses. Not workspace_level() itself: that calls HR, and a manager with no department
-- yet, "staff". Permissions only, never role names.
create or replace function private.can_see_staff_emails(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    join public.role_permissions rp on rp.role_id = m.role_id
    where m.organisation_id = p_org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.deleted_at is null
      and o.archived_at is null
      and o.suspended_at is null
      and rp.permission_key = any (private.workspace_management_permissions()
                                   || private.workspace_supervisor_permissions())
  );
$$;
comment on function private.can_see_staff_emails(uuid) is
  'Whether the caller has more access than ordinary staff in this business, so may see colleagues'' email addresses.';
revoke all on function private.can_see_staff_emails(uuid) from public, anon;
grant execute on function private.can_see_staff_emails(uuid) to authenticated;

create or replace function public.staff_emails(p_org uuid, p_memberships uuid[])
returns table (membership_id uuid, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_all boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  if cardinality(p_memberships) > 500 then
    raise exception 'Ask for up to 500 people at a time.' using errcode = '22023';
  end if;
  v_all := private.can_see_staff_emails(p_org);
  return query
  select m.id, p.email::text
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  where m.organisation_id = p_org
    and m.id = any (p_memberships)
    and m.deleted_at is null
    and p.email is not null
    and (v_all or m.user_id = (select auth.uid()));
end;
$$;
comment on function public.staff_emails(uuid, uuid[]) is
  'Email addresses in one business: the caller''s own, and everyone''s for people with more access than ordinary staff. Others are left out, not refused.';

create or replace function public.my_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.email::text from public.profiles p where p.id = (select auth.uid());
$$;
comment on function public.my_email() is 'The caller''s own email address.';

-- Which of these addresses already belong to somebody in this business (invitations and the staff
-- list import). It confirms an address, so it needs the permission to invite. As before, it answers
-- for the whole business: a person can only be a member once.
create or replace function public.staff_email_taken(p_org uuid, p_emails text[])
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.has_permission(p_org, 'people.manage') then
    raise exception 'You don''t have permission to invite people.' using errcode = '42501';
  end if;
  if cardinality(p_emails) > 500 then
    raise exception 'Check up to 500 addresses at a time.' using errcode = '22023';
  end if;
  return coalesce((
    select array_agg(distinct lower(p.email::text))
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where m.organisation_id = p_org
      and m.deleted_at is null  -- someone deleted can be invited back
      and lower(p.email::text) in (select lower(btrim(x)) from unnest(p_emails) x)), '{}');
end;
$$;
comment on function public.staff_email_taken(uuid, text[]) is
  'Of the given addresses, those already used by a member of this business. Needs people.manage.';

revoke all on function public.staff_emails(uuid, uuid[]) from public, anon;
revoke all on function public.my_email() from public, anon;
revoke all on function public.staff_email_taken(uuid, text[]) from public, anon;
grant execute on function public.staff_emails(uuid, uuid[]) to authenticated;
grant execute on function public.my_email() to authenticated;
grant execute on function public.staff_email_taken(uuid, text[]) to authenticated;
