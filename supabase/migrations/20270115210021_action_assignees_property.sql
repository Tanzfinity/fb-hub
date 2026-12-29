-- Taventra Hub · Who an action can be given to: only asked about a property the person works at (code audit M3, same gap).
-- action_assignees gave a manager of one property the names of the action managers at another. Without a property it
-- answers as before: an action may belong to the whole business.
create or replace function public.action_assignees(p_org uuid, p_location uuid default null)
returns table (user_id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.u, private.person_name(p.preferred_name, p.full_name)
  from private.members_with_permission(p_org, 'actions.manage', p_location) u(u)
  left join public.profiles p on p.id = u.u
  where private.has_permission(p_org, 'actions.manage')
    and (p_location is null or private.can_access_location(p_org, p_location))
  order by 2, 1;
$$;
