-- Oakmere showcase demo: the Owner role holds every permission (owner request 06/12/2026).
-- Owner decision: the allergen manage/approve permissions on an Owner role are for the demo
-- only. This touches the Owner role of the showcase demo business alone (looked up by the id
-- the builder has just created, and only while it is a demo business); it never changes the
-- Owner role template or any other business's roles. It runs inside the builder, so every
-- rebuild keeps it, and permissions added later are picked up at the next rebuild.

create or replace function private.demo_owner_all_permissions(p_org uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role uuid;
  v_n integer;
begin
  select r.id into v_role
  from public.roles r
  join public.organisations o on o.id = r.organisation_id
  where r.organisation_id = p_org and r.key = 'owner' and r.is_system and o.is_demo and o.slug = 'oakmere-demo';
  if v_role is null then
    raise exception 'demo builder: the showcase demo Owner role was not found';
  end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select p_org, v_role, p.key from public.permissions p
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function private.demo_owner_all_permissions(uuid) from public, anon, authenticated;

-- Run it as soon as the builder has created the roles, so every later step acts with the
-- full Owner permission set.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  select jsonb_object_agg(key, id) into v_role from public.roles where organisation_id = v_org;\n';
  v_new text := E'  -- The demo Owner holds every permission (demo only, owner request 06/12/2026).\n'
    || E'  perform private.demo_owner_all_permissions(v_org);\n'
    || E'  select jsonb_object_agg(key, id) into v_role from public.roles where organisation_id = v_org;\n';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: role lookup not found';
  end if;
  if position('demo_owner_all_permissions' in v_def) = 0 then
    execute replace(v_def, v_old, v_new);
  end if;
end;
$$;
