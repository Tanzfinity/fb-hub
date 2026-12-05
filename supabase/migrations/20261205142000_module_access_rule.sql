-- Taventra Hub · Module plans (3/4): the access rule.
--
-- A module is available to a business when it is granted now (a module grant, or a plan
-- grant whose plan lists it) AND switched on. A department-scoped module is available to a
-- person when it is available to the business AND the person's departments allow it.
-- Everything that already calls module_enabled / module_member / rls_module_orgs (about 155
-- policies and 60 functions) follows the new rule without edits.

-- Modules granted to a business now. Plans keep granting while archived (archiving only
-- stops a plan being offered for new grants).
create or replace function private.org_granted_modules(org uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select se.module_key
  from public.subscription_entitlements se
  where se.organisation_id = org and se.kind = 'module'
    and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
  union
  select unnest(p.module_keys)
  from public.subscription_entitlements se
  join public.plans p on p.key = se.package_key
  where se.organisation_id = org and se.kind = 'package'
    and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now());
$$;

-- The person rule (spec §7.2). True when the module is not department-scoped, or the person:
--   - has a role with departments.access_all or locations.access_all (as department scoping);
--   - has no current placement (no assignment, or only assignments in archived departments);
--   - has a placement with no department (whole property);
--   - has a department with no department_modules rows (not restricted);
--   - has a department that lists the module.
create or replace function private.person_module_ok(org uuid, person uuid, module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce((select md.department_scoped from public.modules md where md.key = module), true)
    or exists (
      select 1
      from public.memberships m
      where m.organisation_id = org and m.user_id = person and m.status = 'active'
        and (
          exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                  and rp.permission_key in ('locations.access_all', 'departments.access_all'))
          or not exists (
            select 1 from public.employee_assignments ea
            left join public.departments d on d.id = ea.department_id
            where ea.membership_id = m.id and (ea.department_id is null or d.archived_at is null))
          or exists (
            select 1 from public.employee_assignments ea
            left join public.departments d on d.id = ea.department_id
            where ea.membership_id = m.id
              and (ea.department_id is null
                   or (d.archived_at is null
                       and (not exists (select 1 from public.department_modules dm
                                        where dm.department_id = ea.department_id)
                            or exists (select 1 from public.department_modules dm
                                       where dm.department_id = ea.department_id
                                         and dm.module_key = module)))))
        )
    );
$$;

revoke all on function private.org_granted_modules(uuid) from public, anon, authenticated;
revoke all on function private.person_module_ok(uuid, uuid, text) from public, anon, authenticated;

-- Business level: granted now and switched on.
create or replace function private.module_enabled(org uuid, module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organisation_modules om
    where om.organisation_id = org
      and om.module_key = module
      and om.disabled_at is null
  ) and module in (select private.org_granted_modules(org));
$$;

-- Person level, for the signed-in user.
create or replace function private.module_member(org uuid, module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_org_member(org)
    and private.module_enabled(org, module)
    and private.person_module_ok(org, (select auth.uid()), module);
$$;

-- Set-based form used by RLS policies: evaluated once per statement, per membership row.
create or replace function private.rls_module_orgs(p_module text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
    and exists (select 1 from public.organisation_modules om
                where om.organisation_id = m.organisation_id and om.module_key = p_module
                  and om.disabled_at is null)
    and p_module in (select private.org_granted_modules(m.organisation_id))
    and private.person_module_ok(m.organisation_id, m.user_id, p_module);
$$;

-- Switching on needs a grant. Demos (platform-made sandboxes) get a trial grant ending with
-- the demo, so the demo seeders keep working unchanged.
create or replace function private.check_module_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing text;
  v_dependants text;
  v_demo_expires timestamptz;
  v_is_demo boolean;
begin
  if new.disabled_at is null and (tg_op = 'INSERT' or old.disabled_at is not null) then
    if not exists (select 1 from public.modules where key = new.module_key and status = 'available') then
      raise exception 'This module is not available yet.' using errcode = 'P0001';
    end if;

    if new.module_key not in (select private.org_granted_modules(new.organisation_id)) then
      select o.is_demo, o.demo_expires_at into v_is_demo, v_demo_expires
      from public.organisations o where o.id = new.organisation_id;
      if coalesce(v_is_demo, false) and (v_demo_expires is null or v_demo_expires > now()) then
        insert into public.subscription_entitlements (organisation_id, kind, module_key, source, valid_to, note)
        values (new.organisation_id, 'module', new.module_key, 'trial', v_demo_expires, 'Demo');
      else
        raise exception 'This module is not in your plan.' using errcode = 'P0001';
      end if;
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

-- New businesses no longer get modules free: the platform admin grants their plan.
drop trigger if exists memberships_enable_recommended_modules on public.memberships;
drop function if exists private.enable_recommended_modules();

-- Notifications only reach people who can open the module they are about.
create table private.notification_kind_modules (
  kind_prefix text primary key,
  module_key text not null references public.modules (key)
);
create index notification_kind_modules_module_key_idx on private.notification_kind_modules (module_key);
alter table private.notification_kind_modules enable row level security;
revoke all on private.notification_kind_modules from public, anon, authenticated;
insert into private.notification_kind_modules (kind_prefix, module_key) values
  ('shift', 'rota'), ('leave', 'rota'), ('rota', 'rota'), ('availability', 'rota'),
  ('time', 'time_attendance'),
  ('training', 'staff'),
  ('task', 'tasks'),
  ('corrective_action', 'daily_operations'),
  ('sop', 'sop_library'),
  ('handover', 'handovers'),
  ('incident', 'incidents'),
  ('briefing', 'briefings'),
  ('allergen', 'allergens'),
  ('audit', 'audits'),
  ('stock', 'stock'),
  ('maintenance', 'maintenance'),
  ('events', 'events');

create or replace function private.notify(p_org uuid, p_recipient uuid, p_kind text, p_title text, p_body text, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text;
  v_module text;
begin
  if p_recipient is null or p_recipient = (select auth.uid()) then
    return;
  end if;
  select k.module_key into v_module
  from private.notification_kind_modules k where k.kind_prefix = split_part(p_kind, '.', 1);
  if v_module is not null
     and not (private.module_enabled(p_org, v_module) and private.person_module_ok(p_org, p_recipient, v_module)) then
    return;
  end if;
  select slug into v_slug from public.organisations where id = p_org;
  insert into public.notifications (organisation_id, recipient_id, kind, title, body, link)
  values (p_org, p_recipient, p_kind, left(p_title, 200), left(p_body, 2000),
          case when p_path is null then null else '/app/' || v_slug || p_path end);
end;
$$;

-- The signed-in member's module sets for one business (definer: grants are not readable by
-- every member). Null for anyone who is not a member.
create or replace function private.workspace_modules(org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with granted as (select g as key from private.org_granted_modules(org) g),
  org_on as (
    select om.module_key as key from public.organisation_modules om
    where om.organisation_id = org and om.disabled_at is null
      and om.module_key in (select key from granted)
  )
  select case when not private.is_org_member(org) then null else jsonb_build_object(
    'modules', coalesce((select jsonb_agg(key order by key) from org_on
                         where private.person_module_ok(org, (select auth.uid()), key)), '[]'::jsonb),
    'org_modules', coalesce((select jsonb_agg(key order by key) from org_on), '[]'::jsonb),
    'granted_modules', coalesce((select jsonb_agg(key order by key) from granted), '[]'::jsonb),
    'plan', (select jsonb_build_object('name', p.name, 'valid_to', se.valid_to)
             from public.subscription_entitlements se join public.plans p on p.key = se.package_key
             where se.organisation_id = org and se.kind = 'package'
               and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
             order by se.valid_from desc limit 1)
  ) end;
$$;
revoke all on function private.workspace_modules(uuid) from public, anon;
grant execute on function private.workspace_modules(uuid) to authenticated;

create or replace function public.workspace_context(p_slug text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as uid
  ),
  org as (
    select o.* from public.organisations o
    where o.slug = lower(p_slug) and o.archived_at is null
  ),
  membership as (
    select m.id, m.role_id, r.key as role_key, r.name as role_name
    from public.memberships m
    join org on org.id = m.organisation_id
    join me on m.user_id = me.uid
    join public.roles r on r.id = m.role_id and r.organisation_id = m.organisation_id
    where m.status = 'active'
  ),
  mods as (
    select private.workspace_modules(org.id) as j from org
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((
      select jsonb_agg(rp.permission_key)
      from public.role_permissions rp join membership on rp.role_id = membership.role_id), '[]'::jsonb),
    'modules', coalesce((select j -> 'modules' from mods), '[]'::jsonb),
    'org_modules', coalesce((select j -> 'org_modules' from mods), '[]'::jsonb),
    'granted_modules', coalesce((select j -> 'granted_modules' from mods), '[]'::jsonb),
    'plan', (select j -> 'plan' from mods),
    'profile', (
      select jsonb_build_object('full_name', p.full_name, 'preferred_name', p.preferred_name)
      from public.profiles p join me on p.id = me.uid),
    'organisations', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug) order by o.name)
      from public.organisations o where o.archived_at is null), '[]'::jsonb),
    'unread', (
      select count(*) from public.notifications n join org on org.id = n.organisation_id
      join me on n.recipient_id = me.uid where n.read_at is null),
    'assigned_location_ids', coalesce((
      select jsonb_agg(distinct ea.location_id)
      from public.employee_assignments ea join membership on ea.membership_id = membership.id), '[]'::jsonb)
  ) end;
$$;
