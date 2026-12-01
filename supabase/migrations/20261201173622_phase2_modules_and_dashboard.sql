-- F&B Hub · Phase 2 · Module rules, dashboard widgets, business-type validation

-- Module dependencies and availability are enforced in the database ----------
alter table public.organisation_modules alter column enabled_by set default auth.uid();

create or replace function private.check_module_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing text;
  v_dependants text;
begin
  if new.disabled_at is null and (tg_op = 'INSERT' or old.disabled_at is not null) then
    if not exists (select 1 from public.modules where key = new.module_key and status = 'available') then
      raise exception 'This module is not available yet.' using errcode = 'P0001';
    end if;

    select string_agg(dep.name, ', ' order by dep.sort_order) into v_missing
    from public.modules self
    cross join lateral unnest(self.depends_on) as d(key)
    join public.modules dep on dep.key = d.key
    where self.key = new.module_key
      and not exists (
        select 1 from public.organisation_modules om
        where om.organisation_id = new.organisation_id
          and om.module_key = d.key
          and om.disabled_at is null
      );
    if v_missing is not null then
      raise exception 'Switch on % first.', v_missing using errcode = 'P0001';
    end if;
    new.enabled_at := now();
    new.enabled_by := (select auth.uid());
  end if;

  if tg_op = 'UPDATE' and new.disabled_at is not null and old.disabled_at is null then
    select string_agg(m.name, ', ' order by m.sort_order) into v_dependants
    from public.organisation_modules om
    join public.modules m on m.key = om.module_key
    where om.organisation_id = new.organisation_id
      and om.disabled_at is null
      and new.module_key = any (m.depends_on);
    if v_dependants is not null then
      raise exception 'Switch off % first, because it depends on this module.', v_dependants
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.check_module_rules() from public;

create trigger organisation_modules_rules
  before insert or update of disabled_at on public.organisation_modules
  for each row execute function private.check_module_rules();

-- Business types and dashboard widgets are validated against fixed catalogues --
alter table public.organisations
  add constraint organisations_business_types_valid check (
    business_types <@ array['restaurant', 'coffee_shop', 'cafe', 'pub', 'bar', 'hotel', 'bnb',
                            'catering', 'group', 'other']::text[]
  );

alter table public.organisations
  add column dashboard_widgets text[] not null default array['action_centre', 'getting_started']::text[],
  add constraint organisations_dashboard_widgets_valid check (
    cardinality(dashboard_widgets) <= 20
    and dashboard_widgets <@ array['action_centre', 'getting_started', 'todays_checks', 'cleaning',
      'handovers', 'allergen_changes', 'training_due', 'maintenance', 'departments', 'events',
      'audits', 'location_comparison']::text[]
  );

comment on column public.organisations.dashboard_widgets is 'Ordered dashboard widget keys. Seeded from business templates, editable by org.manage.';

grant update (dashboard_widgets) on public.organisations to authenticated;

-- Recommended widgets for a set of business types (ordered, de-duplicated).
create or replace function private.recommended_widgets(p_types text[])
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array['action_centre', 'getting_started']::text[] || coalesce(array_agg(w order by first_seen), '{}')
  from (
    select x.w, min(bt.sort_order * 100 + x.ord) as first_seen
    from public.business_templates bt
    cross join lateral jsonb_array_elements_text(bt.dashboard_widgets) with ordinality as x(w, ord)
    where bt.business_type = any (case when cardinality(p_types) = 0 then array['other'] else p_types end)
      and x.w not in ('action_centre', 'getting_started')
    group by x.w
  ) s;
$$;

revoke all on function private.recommended_widgets(text[]) from public;

-- create_organisation now seeds dashboard widgets from the business types.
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
  v_types text[];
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
                         'about', 'contact', 'legal', 'privacy', 'terms', 'new', 'account', 'static',
                         'invite']) then
    raise exception 'That web address is reserved. Please choose another.' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct t), '{}') into v_types from unnest(coalesce(p_business_types, '{}')) t;

  if exists (select 1 from unnest(v_types) t where t not in (select business_type from public.business_templates)) then
    raise exception 'Unknown business type.' using errcode = '22023';
  end if;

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

  insert into public.profiles (id) values (v_user) on conflict (id) do nothing;

  insert into public.organisations (name, slug, business_types, dashboard_widgets, created_by)
  values (btrim(p_name), v_slug, v_types, private.recommended_widgets(v_types), v_user)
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
