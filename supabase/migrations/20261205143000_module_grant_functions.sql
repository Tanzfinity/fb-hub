-- Taventra Hub · Module plans (4/4): grant functions for the platform admin, department
-- allocation for the business, and the admin business view.
--
-- Contract dates are UK days: a start date counts from 00:00 that day and an end date
-- includes the whole day (valid_to = 00:00 Europe/London on the next day). Ending a grant
-- sets valid_to and never deletes it; a grant that has not started yet is cancelled
-- (valid_to = valid_from), so the end may now equal the start.
alter table public.subscription_entitlements drop constraint subscription_entitlements_check1;
alter table public.subscription_entitlements
  add constraint subscription_entitlements_dates_check check (valid_to is null or valid_to >= valid_from);

-- Switch a granted module on for a business that has never had it (keeps the business's own
-- "off"), and only when the modules it depends on are on (the business can switch it on later).
create or replace function private.grant_switch_on(p_org uuid, p_module text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.organisation_modules where organisation_id = p_org and module_key = p_module) then
    return;
  end if;
  if exists (
    select 1 from public.modules self cross join lateral unnest(self.depends_on) as d(key)
    where self.key = p_module
      and not exists (select 1 from public.organisation_modules om
                      where om.organisation_id = p_org and om.module_key = d.key and om.disabled_at is null)
  ) then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key) values (p_org, p_module);
end;
$$;
revoke all on function private.grant_switch_on(uuid, text) from public, anon, authenticated;

-- UK contract day → timestamptz. p_next_day: the start of the following day (end dates).
create or replace function private.uk_day_start(p_day date, p_next_day boolean)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select ((p_day + case when p_next_day then 1 else 0 end)::timestamp at time zone 'Europe/London');
$$;
revoke all on function private.uk_day_start(date, boolean) from public, anon, authenticated;

create or replace function public.admin_grant_module(
  p_org uuid, p_module text, p_valid_from_date date, p_valid_to_date date, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := coalesce(private.uk_day_start(p_valid_from_date, false), now());
  v_to timestamptz := private.uk_day_start(p_valid_to_date, true);
  v_missing text;
  v_id uuid;
begin
  perform private.require_platform_admin();
  if not exists (select 1 from public.organisations where id = p_org) then
    raise exception 'Business not found.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.modules where key = p_module and status = 'available') then
    raise exception 'This module is not available yet.' using errcode = 'P0001';
  end if;
  if v_to is not null and v_to <= v_from then
    raise exception 'The end date must be on or after the start date.' using errcode = 'P0001';
  end if;
  select string_agg(dep.name, ', ' order by dep.sort_order) into v_missing
  from public.modules self cross join lateral unnest(self.depends_on) as d(key)
  join public.modules dep on dep.key = d.key
  where self.key = p_module and d.key not in (select private.org_granted_modules(p_org));
  if v_missing is not null then
    raise exception 'Grant % first.', v_missing using errcode = 'P0001';
  end if;

  insert into public.subscription_entitlements
    (organisation_id, kind, module_key, source, valid_from, valid_to, note, created_by)
  values (p_org, 'module', p_module, 'manual', v_from, v_to, nullif(btrim(p_note), ''), (select auth.uid()))
  returning id into v_id;
  if v_from <= now() then
    perform private.grant_switch_on(p_org, p_module);
  end if;
  perform private.platform_log('grant.add', p_org, jsonb_build_object(
    'module', p_module, 'valid_from', v_from, 'valid_to', v_to, 'note', nullif(btrim(p_note), '')));
  return v_id;
end;
$$;

-- One plan per business: granting a plan ends the business's current plan grant.
create or replace function public.admin_grant_plan(
  p_org uuid, p_plan text, p_valid_from_date date, p_valid_to_date date, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := coalesce(private.uk_day_start(p_valid_from_date, false), now());
  v_to timestamptz := private.uk_day_start(p_valid_to_date, true);
  v_modules text[];
  v_missing text;
  v_key text;
  v_id uuid;
begin
  perform private.require_platform_admin();
  if not exists (select 1 from public.organisations where id = p_org) then
    raise exception 'Business not found.' using errcode = 'P0001';
  end if;
  select module_keys into v_modules from public.plans where key = p_plan and archived_at is null;
  if not found then
    raise exception 'Unknown plan.' using errcode = 'P0001';
  end if;
  if v_to is not null and v_to <= v_from then
    raise exception 'The end date must be on or after the start date.' using errcode = 'P0001';
  end if;

  update public.subscription_entitlements
  set valid_to = greatest(now(), valid_from)
  where organisation_id = p_org and kind = 'package' and (valid_to is null or valid_to > now());

  select string_agg(distinct dep.name, ', ') into v_missing
  from public.modules self cross join lateral unnest(self.depends_on) as d(key)
  join public.modules dep on dep.key = d.key
  where self.key = any (v_modules) and d.key <> all (v_modules)
    and d.key not in (select private.org_granted_modules(p_org));
  if v_missing is not null then
    raise exception 'Grant % first.', v_missing using errcode = 'P0001';
  end if;

  insert into public.subscription_entitlements
    (organisation_id, kind, package_key, source, valid_from, valid_to, note, created_by)
  values (p_org, 'package', p_plan, 'manual', v_from, v_to, nullif(btrim(p_note), ''), (select auth.uid()))
  returning id into v_id;
  if v_from <= now() then
    for v_key in select m.key from public.modules m where m.key = any (v_modules) and m.status = 'available'
                 order by m.sort_order loop
      perform private.grant_switch_on(p_org, v_key);
    end loop;
  end if;
  perform private.platform_log('grant.add', p_org, jsonb_build_object(
    'plan', p_plan, 'valid_from', v_from, 'valid_to', v_to, 'note', nullif(btrim(p_note), '')));
  return v_id;
end;
$$;

-- Ends a grant now (or cancels one that has not started). Refused while another granted
-- module still depends on a module only this grant gives.
create or replace function public.admin_end_grant(p_grant uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.subscription_entitlements;
  v_gives text[];
  v_dependants text;
begin
  perform private.require_platform_admin();
  select * into g from public.subscription_entitlements where id = p_grant;
  if not found then
    raise exception 'Grant not found.' using errcode = 'P0001';
  end if;
  if g.valid_to is not null and g.valid_to <= now() then
    return;
  end if;

  v_gives := case when g.kind = 'module' then array[g.module_key]
                  when g.kind = 'package' then coalesce((select module_keys from public.plans where key = g.package_key), '{}')
                  else '{}' end;
  with remaining as (
    select se.module_key as key from public.subscription_entitlements se
    where se.organisation_id = g.organisation_id and se.kind = 'module' and se.id <> g.id
      and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
    union
    select unnest(p.module_keys) from public.subscription_entitlements se
    join public.plans p on p.key = se.package_key
    where se.organisation_id = g.organisation_id and se.kind = 'package' and se.id <> g.id
      and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
  )
  select string_agg(distinct m.name, ', ') into v_dependants
  from public.modules m
  where m.key in (select key from remaining)
    and exists (select 1 from unnest(m.depends_on) d(key)
                where d.key = any (v_gives) and d.key not in (select key from remaining));
  if v_dependants is not null then
    raise exception 'End the % grant first, because it depends on this module.', v_dependants
      using errcode = 'P0001';
  end if;

  update public.subscription_entitlements set valid_to = greatest(now(), valid_from) where id = g.id;
  perform private.platform_log('grant.end', g.organisation_id, jsonb_build_object(
    'grant', g.id, 'module', g.module_key, 'plan', g.package_key));
end;
$$;

-- Creates or edits a plan. Every business on the plan gains or loses its modules at once.
-- Returns how many businesses are on the plan now.
create or replace function public.admin_save_plan(p_plan text, p_name text, p_modules text[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_modules text[] := coalesce((select array_agg(distinct x) from unnest(p_modules) x), '{}');
  v_bad text;
  v_org uuid;
  v_key text;
  v_count int := 0;
begin
  perform private.require_platform_admin();
  if p_plan is null or p_plan !~ '^[a-z][a-z0-9_]{1,40}$' then
    raise exception 'Unknown plan.' using errcode = 'P0001';
  end if;
  if coalesce(length(btrim(p_name)), 0) not between 1 and 80 then
    raise exception 'Give the plan a name of up to 80 characters.' using errcode = 'P0001';
  end if;
  select string_agg(x, ', ') into v_bad from unnest(v_modules) x
  where not exists (select 1 from public.modules m where m.key = x and m.status = 'available');
  if v_bad is not null then
    raise exception 'This module is not available yet.' using errcode = 'P0001';
  end if;
  select string_agg(distinct dep.name, ', ') into v_bad
  from public.modules self cross join lateral unnest(self.depends_on) as d(key)
  join public.modules dep on dep.key = d.key
  where self.key = any (v_modules) and d.key <> all (v_modules);
  if v_bad is not null then
    raise exception 'Add % to the plan first.', v_bad using errcode = 'P0001';
  end if;

  insert into public.plans (key, name, module_keys) values (p_plan, btrim(p_name), v_modules)
  on conflict (key) do update set name = excluded.name, module_keys = excluded.module_keys;

  -- A business on the plan must not be left with a module whose dependency it loses.
  for v_org in
    select distinct se.organisation_id from public.subscription_entitlements se
    where se.kind = 'package' and se.package_key = p_plan
      and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
  loop
    select string_agg(distinct m.name, ', ') into v_bad
    from public.modules m
    where m.key in (select private.org_granted_modules(v_org))
      and exists (select 1 from unnest(m.depends_on) d(key)
                  where d.key not in (select private.org_granted_modules(v_org)));
    if v_bad is not null then
      raise exception 'A business on this plan still has % granted, which needs a module you removed.', v_bad
        using errcode = 'P0001';
    end if;
    for v_key in select m.key from public.modules m where m.key = any (v_modules) order by m.sort_order loop
      perform private.grant_switch_on(v_org, v_key);
    end loop;
    v_count := v_count + 1;
  end loop;

  perform private.platform_log('plan.save', null, jsonb_build_object(
    'plan', p_plan, 'name', btrim(p_name), 'modules', to_jsonb(v_modules)));
  return v_count;
end;
$$;

-- Business: which department-scoped modules a department uses. An empty list removes the
-- restriction (the department uses every switched-on module).
create or replace function public.set_department_modules(p_org uuid, p_department uuid, p_modules text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_modules text[] := coalesce((select array_agg(distinct x order by x) from unnest(p_modules) x), '{}');
  v_before text[];
begin
  if not private.has_permission(p_org, 'modules.manage') then
    raise exception 'You do not have permission to change modules.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.departments where id = p_department and organisation_id = p_org) then
    raise exception 'You do not have permission to change modules.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_modules) x
             where not exists (select 1 from public.modules m
                               where m.key = x and m.status = 'available' and m.department_scoped)) then
    raise exception 'Only department modules can be allocated to departments.' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(module_key order by module_key), '{}') into v_before
  from public.department_modules where department_id = p_department;
  if v_before = v_modules then
    return;
  end if;
  delete from public.department_modules where department_id = p_department;
  insert into public.department_modules (organisation_id, department_id, module_key)
  select p_org, p_department, x from unnest(v_modules) x;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'update', 'department_modules', p_department,
          jsonb_build_object('modules', jsonb_build_object('from', to_jsonb(v_before), 'to', to_jsonb(v_modules))));
end;
$$;

revoke all on function public.admin_grant_module(uuid, text, date, date, text) from public, anon;
revoke all on function public.admin_grant_plan(uuid, text, date, date, text) from public, anon;
revoke all on function public.admin_end_grant(uuid) from public, anon;
revoke all on function public.admin_save_plan(text, text, text[]) from public, anon;
revoke all on function public.set_department_modules(uuid, uuid, text[]) from public, anon;
grant execute on function public.admin_grant_module(uuid, text, date, date, text) to authenticated;
grant execute on function public.admin_grant_plan(uuid, text, date, date, text) to authenticated;
grant execute on function public.admin_end_grant(uuid) to authenticated;
grant execute on function public.admin_save_plan(text, text, text[]) to authenticated;
grant execute on function public.set_department_modules(uuid, uuid, text[]) to authenticated;

-- The admin UI moves to grants.
drop function public.admin_set_module(uuid, text, boolean);

create or replace function public.admin_business(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return (
    select jsonb_build_object(
      'id', o.id, 'name', o.name, 'slug', o.slug, 'created_at', o.created_at,
      'business_types', o.business_types, 'is_demo', o.is_demo, 'demo_expires_at', o.demo_expires_at,
      'suspended_at', o.suspended_at, 'suspended_reason', o.suspended_reason, 'archived_at', o.archived_at,
      'properties', coalesce((select jsonb_agg(jsonb_build_object('name', l.name,
                     'departments', (select count(*) from public.departments d where d.location_id = l.id and d.archived_at is null))
                     order by l.name)
                   from public.locations l where l.organisation_id = o.id and l.archived_at is null), '[]'::jsonb),
      'roles', coalesce((select jsonb_agg(jsonb_build_object('role', r.name, 'people', x.n) order by x.n desc)
                from (select m.role_id, count(*) as n from public.memberships m
                      where m.organisation_id = o.id and m.status = 'active' group by m.role_id) x
                join public.roles r on r.id = x.role_id), '[]'::jsonb),
      'owners', coalesce((select jsonb_agg(u.email order by m.created_at)
                 from public.memberships m join public.roles r on r.id = m.role_id and r.key = 'owner'
                 join auth.users u on u.id = m.user_id
                 where m.organisation_id = o.id and m.status = 'active'), '[]'::jsonb),
      'modules', coalesce((select jsonb_agg(jsonb_build_object('key', md.key, 'name', md.name,
                    'on', exists (select 1 from public.organisation_modules om where om.organisation_id = o.id
                                  and om.module_key = md.key and om.disabled_at is null),
                    'granted', md.key in (select private.org_granted_modules(o.id)),
                    'depends_on', md.depends_on) order by md.sort_order)
                  from public.modules md where md.status = 'available'), '[]'::jsonb),
      'grants', coalesce((select jsonb_agg(jsonb_build_object('id', se.id, 'kind', se.kind,
                    'module_key', se.module_key, 'package_key', se.package_key, 'source', se.source,
                    'valid_from', se.valid_from, 'valid_to', se.valid_to, 'note', se.note,
                    'active', se.valid_from <= now() and (se.valid_to is null or se.valid_to > now()))
                    order by se.valid_from desc, se.created_at desc)
                  from public.subscription_entitlements se
                  where se.organisation_id = o.id and se.kind in ('module', 'package')), '[]'::jsonb),
      'plan', (select jsonb_build_object('grant_id', se.id, 'key', p.key, 'name', p.name,
                    'valid_from', se.valid_from, 'valid_to', se.valid_to)
               from public.subscription_entitlements se join public.plans p on p.key = se.package_key
               where se.organisation_id = o.id and se.kind = 'package'
                 and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
               order by se.valid_from desc limit 1),
      'last_activity', greatest(
        (select max(a.occurred_at) from public.audit_logs a where a.organisation_id = o.id),
        (select max(u.last_sign_in_at) from public.memberships m join auth.users u on u.id = m.user_id
          where m.organisation_id = o.id and m.status = 'active')),
      'history', coalesce((select jsonb_agg(jsonb_build_object('action', p.action, 'detail', p.detail,
                     'at', p.occurred_at, 'by', u.email) order by p.occurred_at desc)
                   from (select * from private.platform_audit_log where organisation_id = o.id
                         order by occurred_at desc limit 50) p
                   left join auth.users u on u.id = p.admin_user_id), '[]'::jsonb))
    from public.organisations o where o.id = p_org);
end;
$$;
