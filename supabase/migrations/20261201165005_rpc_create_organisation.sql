-- F&B Hub · Phase 1 · create_organisation()
--
-- Creates an organisation atomically: the organisation, its system roles (from
-- role templates), the caller's Owner membership and an optional first
-- location. Exposed as an RPC because a brand-new organisation has no member
-- yet, so ordinary RLS-checked inserts cannot bootstrap it.

create or replace function public.create_organisation(
  p_name text,
  p_slug text,
  p_business_types text[] default '{}',
  p_first_location_name text default null
)
returns public.organisations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_org public.organisations;
  v_owner_role uuid;
  v_slug text := lower(btrim(p_slug));
  v_types text[] := coalesce(p_business_types, '{}');
  v_owned int;
begin
  if v_user is null then
    raise exception 'You must be signed in to create an organisation.' using errcode = '28000';
  end if;

  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'Organisation name must be between 2 and 120 characters.' using errcode = '22023';
  end if;

  if v_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$' then
    raise exception 'Web address must be 3–48 characters: lowercase letters, numbers and hyphens.' using errcode = '22023';
  end if;

  if v_slug = any (array['admin', 'api', 'app', 'auth', 'dashboard', 'help', 'login', 'logout',
                         'onboarding', 'pricing', 'settings', 'signin', 'signup', 'support', 'www',
                         'about', 'contact', 'legal', 'privacy', 'terms', 'new', 'account', 'static']) then
    raise exception 'That web address is reserved. Please choose another.' using errcode = '22023';
  end if;

  if exists (select 1 from unnest(v_types) t where t not in (select business_type from public.business_templates)) then
    raise exception 'Unknown business type.' using errcode = '22023';
  end if;

  -- Abuse guard: limit organisations owned per user.
  select count(*) into v_owned
  from public.memberships m
  join public.roles r on r.id = m.role_id
  where m.user_id = v_user and r.key = 'owner' and r.is_system;
  if v_owned >= 5 then
    raise exception 'You already own the maximum number of organisations.' using errcode = '54000';
  end if;

  if exists (select 1 from public.organisations where slug = v_slug) then
    raise exception 'That web address is already taken.' using errcode = '23505';
  end if;

  -- Ensure the profile exists (it normally does via the auth trigger).
  insert into public.profiles (id) values (v_user) on conflict (id) do nothing;

  insert into public.organisations (name, slug, business_types, created_by)
  values (btrim(p_name), v_slug, (select coalesce(array_agg(distinct t), '{}') from unnest(v_types) t), v_user)
  returning * into v_org;

  insert into public.roles (organisation_id, key, name, description, is_system)
  select v_org.id, rt.key, rt.name, rt.description, true
  from public.role_templates rt;

  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select v_org.id, r.id, rtp.permission_key
  from public.role_template_permissions rtp
  join public.roles r on r.organisation_id = v_org.id and r.key = rtp.role_key;

  select id into v_owner_role from public.roles where organisation_id = v_org.id and key = 'owner';

  insert into public.memberships (organisation_id, user_id, role_id)
  values (v_org.id, v_user, v_owner_role);

  if char_length(btrim(coalesce(p_first_location_name, ''))) > 0 then
    insert into public.locations (organisation_id, name, created_by)
    values (v_org.id, left(btrim(p_first_location_name), 120), v_user);
  end if;

  return v_org;
end;
$$;

revoke all on function public.create_organisation(text, text, text[], text) from public, anon;
grant execute on function public.create_organisation(text, text, text[], text) to authenticated;
