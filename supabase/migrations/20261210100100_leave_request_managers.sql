-- Holiday and unavailability requests v2 (stream L), 2/6: who hears about a request.
-- private.leave_request_managers(org, membership): the active rota.manage holders who can
-- manage the requester, by the same rule as private.can_manage_member (all locations, or a
-- shared location where the manager's assignment has no department, the same department, or
-- the manager has departments.access_all). Replaces the location-only targeting, so a kitchen
-- manager is no longer told about restaurant staff. Never the requester.
-- private.leave_request_log(...): appends one history event.
-- private.leave_request_tell_managers(...): one notification per manager.

create or replace function private.leave_request_managers(p_org uuid, p_membership uuid)
returns table (membership_id uuid, user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.user_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = p_org
    and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
    and m.id <> p_membership
    and exists (select 1 from public.role_permissions rp
                where rp.role_id = m.role_id and rp.permission_key = 'rota.manage')
    and (
      exists (select 1 from public.role_permissions rp
              where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
      or exists (
        select 1
        from public.employee_assignments mine
        join public.employee_assignments theirs on theirs.location_id = mine.location_id
        where mine.membership_id = m.id
          and theirs.membership_id = p_membership
          and (mine.department_id is null
               or theirs.department_id = mine.department_id
               or exists (select 1 from public.role_permissions rp
                          where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all'))
      )
    );
$$;
revoke all on function private.leave_request_managers(uuid, uuid) from public, anon, authenticated;

create or replace function private.leave_request_log(
  p_org uuid, p_membership uuid, p_kind text, p_request uuid, p_event text,
  p_actor uuid, p_note text default null, p_internal boolean default false)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.leave_request_events
    (organisation_id, membership_id, request_kind, request_id, event, actor_membership_id, note, internal)
  values (p_org, p_membership, p_kind, p_request, p_event, p_actor,
          left(nullif(btrim(coalesce(p_note, '')), ''), 500), coalesce(p_internal, false));
$$;
revoke all on function private.leave_request_log(uuid, uuid, text, uuid, text, uuid, text, boolean)
  from public, anon, authenticated;

create or replace function private.leave_request_tell_managers(
  p_org uuid, p_membership uuid, p_kind text, p_title text, p_body text, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  for v_user in select distinct x.user_id from private.leave_request_managers(p_org, p_membership) x loop
    perform private.notify(p_org, v_user, p_kind, p_title, coalesce(p_body, ''), p_path);
  end loop;
end;
$$;
revoke all on function private.leave_request_tell_managers(uuid, uuid, text, text, text, text)
  from public, anon, authenticated;
