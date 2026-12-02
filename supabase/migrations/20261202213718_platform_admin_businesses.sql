-- F&B Hub · Platform admin: manage the businesses using F&B Hub
--
-- Platform admins (F&B Hub's own team) see each business's metadata and counts
-- only — never its operational data (checklists, rota, timesheets, staff
-- records). They can suspend or reactivate a business, switch its modules and
-- extend or end a demo. Every action is recorded in a platform audit log.
-- A suspended business's members lose access at the database level.

alter table public.organisations
  add column suspended_at timestamptz,
  add column suspended_reason text check (suspended_reason is null or char_length(suspended_reason) <= 300);

-- Membership helpers now also require the business not to be suspended.
create or replace function private.is_org_member(org uuid)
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
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.archived_at is null
      and o.suspended_at is null
  );
$$;

create or replace function private.has_permission(org uuid, perm text)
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
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.archived_at is null
      and o.suspended_at is null
      and rp.permission_key = perm
  );
$$;

create or replace function private.my_membership(org uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
$$;

-- The property tablet stops working for a suspended business.
create or replace function private.kiosk_settings(p_token text)
returns public.clock_settings
language sql
stable
security definer
set search_path = ''
as $$
  select c.* from public.clock_settings c
  join public.organisations o on o.id = c.organisation_id
  where c.kiosk_token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and c.method = 'kiosk' and private.module_enabled(c.organisation_id, 'time_attendance')
    and o.suspended_at is null and o.archived_at is null;
$$;

-- What a member of a suspended business sees instead of their workspace.
create or replace function public.my_suspended_workspace(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', o.name, 'reason', o.suspended_reason, 'since', o.suspended_at)
  from public.organisations o
  join public.memberships m on m.organisation_id = o.id
  where o.slug = lower(p_slug) and o.suspended_at is not null and o.archived_at is null
    and m.user_id = (select auth.uid()) and m.status = 'active';
$$;
revoke all on function public.my_suspended_workspace(text) from public, anon;
grant execute on function public.my_suspended_workspace(text) to authenticated;

-- Platform audit log ----------------------------------------------------------------
create table private.platform_audit_log (
  id bigint generated always as identity primary key,
  admin_user_id uuid references auth.users (id) on delete set null,
  action text not null,
  organisation_id uuid,
  detail jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create index platform_audit_log_org_idx on private.platform_audit_log (organisation_id, occurred_at desc);
revoke all on private.platform_audit_log from public, anon, authenticated;

create or replace function private.require_platform_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    raise exception 'Only F&B Hub platform admins can do this.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.require_platform_admin() from public;

create or replace function private.platform_log(p_action text, p_org uuid, p_detail jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.platform_audit_log (admin_user_id, action, organisation_id, detail)
  values ((select auth.uid()), p_action, p_org, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function private.platform_log(text, uuid, jsonb) from public;

-- One row per business: metadata and counts only.
create or replace function public.admin_businesses()
returns table (
  id uuid, name text, slug text, created_at timestamptz, owner_email text, is_demo boolean,
  demo_expires_at timestamptz, suspended_at timestamptz, suspended_reason text, archived_at timestamptz,
  properties int, members int, modules text[], last_activity timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return query
  select o.id, o.name, o.slug::text, o.created_at,
    (select u.email::text from public.memberships m
       join public.roles r on r.id = m.role_id and r.key = 'owner'
       join auth.users u on u.id = m.user_id
     where m.organisation_id = o.id and m.status = 'active' order by m.created_at limit 1),
    o.is_demo, o.demo_expires_at, o.suspended_at, o.suspended_reason, o.archived_at,
    (select count(*)::int from public.locations l where l.organisation_id = o.id and l.archived_at is null),
    (select count(*)::int from public.memberships m where m.organisation_id = o.id and m.status = 'active'),
    coalesce((select array_agg(om.module_key order by om.module_key) from public.organisation_modules om
              where om.organisation_id = o.id and om.disabled_at is null), '{}'),
    greatest(
      (select max(a.occurred_at) from public.audit_logs a where a.organisation_id = o.id),
      (select max(u.last_sign_in_at) from public.memberships m join auth.users u on u.id = m.user_id
        where m.organisation_id = o.id and m.status = 'active'))
  from public.organisations o
  order by o.created_at desc;
end;
$$;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return jsonb_build_object(
    'businesses', (select count(*) from public.organisations where archived_at is null and not is_demo),
    'demos', (select count(*) from public.organisations where archived_at is null and is_demo),
    'suspended', (select count(*) from public.organisations where suspended_at is not null and archived_at is null),
    'new_this_month', (select count(*) from public.organisations
                       where not is_demo and created_at >= date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London'),
    'active_this_week', (select count(distinct a.organisation_id) from public.audit_logs a
                         join public.organisations o on o.id = a.organisation_id and not o.is_demo
                         where a.occurred_at > now() - interval '7 days'),
    'people', (select count(*) from public.memberships m join public.organisations o on o.id = m.organisation_id
               where m.status = 'active' and not o.is_demo and o.archived_at is null),
    'requests_waiting', (select count(*) from public.access_requests where status = 'new'));
end;
$$;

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
                    'depends_on', md.depends_on) order by md.sort_order)
                  from public.modules md where md.status = 'available'), '[]'::jsonb),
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

create or replace function public.admin_set_suspension(p_org uuid, p_suspend boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  if p_suspend and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give a reason for suspending this business.' using errcode = 'P0001';
  end if;
  update public.organisations
    set suspended_at = case when p_suspend then coalesce(suspended_at, now()) end,
        suspended_reason = case when p_suspend then left(trim(p_reason), 300) end
    where id = p_org;
  if not found then
    raise exception 'Business not found.' using errcode = 'P0001';
  end if;
  perform private.platform_log(case when p_suspend then 'business.suspended' else 'business.reactivated' end,
                               p_org, jsonb_build_object('reason', nullif(trim(coalesce(p_reason, '')), '')));
end;
$$;

create or replace function public.admin_set_module(p_org uuid, p_module text, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  if p_on then
    update public.organisation_modules set disabled_at = null
      where organisation_id = p_org and module_key = p_module and disabled_at is not null;
    if not found and not exists (select 1 from public.organisation_modules
                                 where organisation_id = p_org and module_key = p_module) then
      insert into public.organisation_modules (organisation_id, module_key) values (p_org, p_module);
    end if;
  else
    update public.organisation_modules set disabled_at = now()
      where organisation_id = p_org and module_key = p_module and disabled_at is null;
  end if;
  perform private.platform_log(case when p_on then 'module.on' else 'module.off' end, p_org,
                               jsonb_build_object('module', p_module));
end;
$$;

create or replace function public.admin_set_demo(p_org uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  if p_action not in ('extend', 'end') then
    raise exception 'Unknown demo action.' using errcode = 'P0001';
  end if;
  update public.organisations
    set demo_expires_at = case when p_action = 'extend' then greatest(coalesce(demo_expires_at, now()), now()) + interval '7 days'
                               else now() end
    where id = p_org and is_demo;
  if not found then
    raise exception 'This is not a demo workspace.' using errcode = 'P0001';
  end if;
  perform private.platform_log('demo.' || p_action, p_org, '{}'::jsonb);
end;
$$;

-- Recent platform admin actions across all businesses (including access decisions).
create or replace function public.admin_activity(p_limit int)
returns table (action text, organisation_name text, detail jsonb, admin_email text, occurred_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  return query
  select p.action, o.name, p.detail, u.email::text, p.occurred_at
  from private.platform_audit_log p
  left join public.organisations o on o.id = p.organisation_id
  left join auth.users u on u.id = p.admin_user_id
  order by p.occurred_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- Access decisions made on the existing admin page are logged too.
create or replace function public.admin_log_access(p_action text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_admin();
  if p_action not in ('access.granted', 'access.declined', 'access.revoked') then
    raise exception 'Unknown action.' using errcode = 'P0001';
  end if;
  perform private.platform_log(p_action, null, jsonb_build_object('email', left(p_email, 254)));
end;
$$;

revoke all on function public.admin_businesses() from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_business(uuid) from public, anon;
revoke all on function public.admin_set_suspension(uuid, boolean, text) from public, anon;
revoke all on function public.admin_set_module(uuid, text, boolean) from public, anon;
revoke all on function public.admin_set_demo(uuid, text) from public, anon;
revoke all on function public.admin_activity(int) from public, anon;
revoke all on function public.admin_log_access(text, text) from public, anon;
grant execute on function public.admin_businesses() to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_business(uuid) to authenticated;
grant execute on function public.admin_set_suspension(uuid, boolean, text) to authenticated;
grant execute on function public.admin_set_module(uuid, text, boolean) to authenticated;
grant execute on function public.admin_set_demo(uuid, text) to authenticated;
grant execute on function public.admin_activity(int) to authenticated;
grant execute on function public.admin_log_access(text, text) to authenticated;
