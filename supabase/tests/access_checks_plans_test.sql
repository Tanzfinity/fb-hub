-- Taventra Hub · the access checks that keep their plans (31/12/2026, 20270124010000).
-- Ten checks became PL/pgSQL and the module check looks up one module. They must answer exactly as
-- their earlier definitions (recreated below as temporary copies, word for word).
--   P1 all thirteen are PL/pgSQL, SECURITY DEFINER, STABLE, with an empty search_path.
--   P2 signed-in people can run the twelve the access rules use, anonymous visitors none, and nobody
--      can ask org_module_granted directly.
--   P3 the same answers for eight people (an owner, a department manager, a supervisor, a team
--      member, a manager at a second property, a former member, another business's owner, someone
--      with no business), for every permission, property, department, person, SOP and module.
--   P4 the fixtures give both a yes and a no for every check.
--   P5 modules: by itself, in a package, over, not started, switched off, needing one that is not
--      granted, needing one that is, a limit naming a package, a department limited to some, unknown.
--   P6 a suspended business: the same answers; its modules, permissions and membership are closed.
--   P7 an archived business: the same.
-- Self-rolling-back. success → "ACCESS CHECKS PLANS TESTS PASSED (7/7)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); usup uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; d_kitchen uuid; d_bar uuid; doc uuid; r_team uuid;
  users uuid[]; u uuid; n int; diffs text; stage_now text; passed int := 0; lone text; ok boolean;
  checks text[] := array['has_permission', 'is_org_member', 'my_membership', 'my_permission_keys',
    'shares_organisation_with', 'can_access_location', 'can_manage_department', 'org_today',
    'sop_ack_required', 'briefing_audience', 'module_enabled', 'rls_module_orgs'];
begin
  users := array[ua, um, usup, us, u2, uf, ub, ux];

  -- P1
  select count(*) into n from pg_proc p join pg_language l on l.oid = p.prolang
  where p.pronamespace = 'private'::regnamespace and p.proname = any (checks || 'org_module_granted'::text)
    and l.lanname = 'plpgsql' and p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""'];
  if n <> 13 then raise exception 'ACCESS CHECKS PLANS TEST FAILED: P1 % of 13', n; end if;
  passed := passed + 1;

  -- P2
  select count(*) into n from pg_proc p
  where p.pronamespace = 'private'::regnamespace and p.proname = any (checks)
    and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute');
  if n <> 12 then raise exception 'ACCESS CHECKS PLANS TEST FAILED: P2 % of 12 have the right grants', n; end if;
  if has_function_privilege('authenticated', 'private.org_module_granted(uuid,text)', 'execute')
     or has_function_privilege('anon', 'private.org_module_granted(uuid,text)', 'execute') then
    raise exception 'ACCESS CHECKS PLANS TEST FAILED: P2 org_module_granted can be asked directly';
  end if;
  passed := passed + 1;

  -- The earlier definitions, word for word, as temporary copies calling each other.
  create function pg_temp.o_has_permission(org uuid, perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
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
$f$;
  create function pg_temp.o_is_org_member(org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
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
$f$;
  create function pg_temp.o_my_membership(org uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select m.id from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
$f$;
  create function pg_temp.o_my_permission_keys(org uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select coalesce(array_agg(distinct rp.permission_key), '{}')
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.organisation_id = org
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and o.archived_at is null
    and o.suspended_at is null;
$f$;
  create function pg_temp.o_shares_organisation_with(other_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.organisation_id = mine.organisation_id
    join public.organisations o on o.id = mine.organisation_id and o.suspended_at is null
    where mine.user_id = (select auth.uid())
      and mine.status = 'active'
      and theirs.user_id = other_user
  );
$f$;
  create function pg_temp.o_can_access_location(org uuid, loc uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select pg_temp.o_is_org_member(org)
    and (
      pg_temp.o_has_permission(org, 'locations.access_all')
      or exists (
        select 1
        from public.employee_assignments ea
        join public.memberships m on m.id = ea.membership_id
        where ea.organisation_id = org
          and ea.location_id = loc
          and m.user_id = (select auth.uid())
          and m.status = 'active'
      )
    );
$f$;
  create function pg_temp.o_can_manage_department(org uuid, loc uuid, dept uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select exists (
    select 1
    from public.memberships m
    where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
      and (
        exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                and rp.permission_key in ('locations.access_all', 'departments.access_all'))
        or exists (select 1 from public.employee_assignments ea
                   where ea.membership_id = m.id and ea.location_id = loc
                     and (ea.department_id is null or ea.department_id = dept))
      )
  );
$f$;
  create function pg_temp.o_org_today(org uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select (now() at time zone coalesce((select timezone from public.organisations where id = org), 'Europe/London'))::date;
$f$;
  create function pg_temp.o_sop_ack_required(p_version uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select exists (
    select 1
    from public.sop_versions v
    join public.sop_documents d on d.id = v.document_id and d.current_version_id = v.id and d.archived_at is null
    join public.memberships m on m.organisation_id = v.organisation_id and m.user_id = p_user and m.status = 'active'
    where v.id = p_version
      and v.status = 'published'
      and v.requires_acknowledgement
      and (cardinality(v.target_role_ids) = 0 or m.role_id = any (v.target_role_ids))
      and (
        cardinality(v.target_location_ids) = 0
        or exists (select 1 from public.role_permissions rp
                   where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
        or exists (select 1 from public.employee_assignments ea
                   where ea.membership_id = m.id and ea.location_id = any (v.target_location_ids))
      )
  );
$f$;
  create function pg_temp.o_briefing_audience(org uuid, loc uuid, dept uuid, person uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = person and m.status = 'active'
      and (
        -- Whole-organisation briefing with no department: everyone.
        (loc is null and dept is null)
        -- Otherwise: people assigned there, plus anyone who can see every property
        -- (they need to know what their teams were told).
        or exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
        or exists (
          select 1 from public.employee_assignments ea
          where ea.membership_id = m.id
            and (loc is null or ea.location_id = loc)
            and (dept is null or ea.department_id = dept)
        )
      )
  );
$f$;
  create function pg_temp.o_module_enabled(org uuid, module text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
begin
  return exists (
    select 1
    from public.organisation_modules om
    where om.organisation_id = org
      and om.module_key = module
      and om.disabled_at is null
  ) and module in (select private.org_granted_modules(org));
end;
$f$;
  create function pg_temp.o_rls_module_orgs(p_module text)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $f$
begin
  return query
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
end;
$f$;

  -- Fixture: business A with two properties and two departments; business B.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'acp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(users) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('ACP Org A', 'acp-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('ACP Org B', 'acp-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- 26 hours apart, so today is a different date in each at any time of day.
  update public.organisations set timezone = case when id = org_b then 'Pacific/Kiritimati' else 'Etc/GMT+12' end
  where id in (org_a, org_b);
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into d_kitchen;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into d_bar;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, v.u, r.id
  from (values (um, 'department_manager'), (usup, 'supervisor'), (us, 'team_member'), (u2, 'manager'), (uf, 'manager')) v(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = v.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, case when m.user_id = u2 then loc2 else loc end,
         case when m.user_id = usup then d_bar when m.user_id in (um, us) then d_kitchen end
  from public.memberships m where m.organisation_id = org_a and m.user_id in (um, usup, us, u2, uf);
  -- The supervisor also works at the whole of the second property.
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc2 from public.memberships m where m.organisation_id = org_a and m.user_id = usup;
  update public.memberships set status = 'suspended' where organisation_id = org_a and user_id = uf;
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  -- SOPs: for everyone, for the team member's role, for the second property, one not published, one
  -- nobody needs to confirm, one archived and one no longer the current version.
  for n in 1..7 loop
    insert into public.sop_documents (organisation_id, title) values (org_a, 'ACP ' || n) returning id into doc;
    insert into public.sop_versions (organisation_id, document_id, version_no, status, requires_acknowledgement, target_role_ids, target_location_ids)
    values (org_a, doc, 1, case when n = 4 then 'draft' else 'published' end, n <> 5,
            case when n = 2 then array[r_team] else '{}' end, case when n = 3 then array[loc2] else '{}' end);
    update public.sop_documents set current_version_id = (select v.id from public.sop_versions v where v.document_id = doc and n <> 7),
                                    archived_at = case when n = 6 then now() end where id = doc;
  end loop;
  -- Grants of business A: Stock by itself; Food Safety, an unknown name and Time and Attendance in a
  -- package, without Rota that it needs; Events over; Spa not started; Audits granted, switched off.
  delete from public.subscription_entitlements where organisation_id = org_a;
  insert into public.plans (key, name, module_keys) values ('acp_' || sfx, 'ACP plan', '{food_safety,time_attendance,acp_unknown}');
  insert into public.subscription_entitlements (organisation_id, kind, package_key, source) values (org_a, 'package', 'acp_' || sfx, 'manual');
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', k, 'manual' from unnest(array['stock', 'events', 'spa', 'audits', 'rota', 'maintenance']) k;
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, k from unnest(array['rota', 'stock', 'events', 'spa', 'audits', 'food_safety', 'time_attendance', 'maintenance']) k on conflict do nothing;
  update public.subscription_entitlements set valid_from = now() - interval '2 days', valid_to = now() - interval '1 day'
  where organisation_id = org_a and module_key in ('events', 'rota');
  update public.subscription_entitlements set valid_from = now() + interval '1 day' where organisation_id = org_a and module_key = 'spa';
  delete from public.subscription_entitlements where organisation_id = org_a and module_key = 'maintenance';
  update public.organisation_modules set disabled_at = null where organisation_id = org_a;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'audits';

  -- A limit that names a package is not a grant of it.
  insert into public.plans (key, name, module_keys) values ('acpl_' || sfx, 'ACP limit', '{maintenance}');
  insert into public.subscription_entitlements (organisation_id, kind, limit_key, limit_value, package_key, source)
  values (org_a, 'limit', 'acp', 1, 'acpl_' || sfx, 'manual');
  -- The Kitchen works with Food Safety only.
  insert into public.department_modules (organisation_id, department_id, module_key) values (org_a, d_kitchen, 'food_safety');
  -- Business B: Time and Attendance with the Rota it needs, in one package.
  delete from public.subscription_entitlements where organisation_id = org_b;
  insert into public.plans (key, name, module_keys) values ('acpb_' || sfx, 'ACP plan B', '{rota,time_attendance}');
  insert into public.subscription_entitlements (organisation_id, kind, package_key, source) values (org_b, 'package', 'acpb_' || sfx, 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'rota') on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'time_attendance') on conflict do nothing;

  create temp table acp (stage text, who uuid, fn text, args text, was text, is_now text) on commit drop;
  foreach stage_now in array array['working', 'suspended', 'archived'] loop
    update public.organisations set suspended_at = case when stage_now = 'suspended' then now() end,
                                    archived_at = case when stage_now = 'archived' then now() end where id = org_a;
    foreach u in array users loop
      perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
      insert into acp
      with o as (select id from public.organisations where id in (org_a, org_b) union all select null),
           l as (select id from public.locations where organisation_id in (org_a, org_b) union all select null),
           d as (select id from public.departments where organisation_id = org_a union all select null),
           p as (select unnest(users || null::uuid) as id),
           v as (select id from public.sop_versions where organisation_id = org_a),
           k as (select key from public.modules union all values ('acp_unknown'), (null))
      select stage_now, u, 'has_permission', o.id || ' ' || q.key, pg_temp.o_has_permission(o.id, q.key)::text, private.has_permission(o.id, q.key)::text from o, public.permissions q
      union all select stage_now, u, 'is_org_member', o.id::text, pg_temp.o_is_org_member(o.id)::text, private.is_org_member(o.id)::text from o
      union all select stage_now, u, 'my_membership', o.id::text, pg_temp.o_my_membership(o.id)::text, private.my_membership(o.id)::text from o
      union all select stage_now, u, 'my_permission_keys', o.id::text, pg_temp.o_my_permission_keys(o.id)::text, private.my_permission_keys(o.id)::text from o
      union all select stage_now, u, 'org_today', o.id::text, pg_temp.o_org_today(o.id)::text, private.org_today(o.id)::text from o
      union all select stage_now, u, 'shares_organisation_with', p.id::text, pg_temp.o_shares_organisation_with(p.id)::text, private.shares_organisation_with(p.id)::text from p
      union all select stage_now, u, 'can_access_location', o.id || ' ' || l.id, pg_temp.o_can_access_location(o.id, l.id)::text, private.can_access_location(o.id, l.id)::text from o, l
      union all select stage_now, u, 'can_manage_department', o.id || ' ' || l.id || ' ' || d.id, pg_temp.o_can_manage_department(o.id, l.id, d.id)::text, private.can_manage_department(o.id, l.id, d.id)::text from o, l, d
      union all select stage_now, u, 'briefing_audience', o.id || ' ' || l.id || ' ' || d.id || ' ' || p.id, pg_temp.o_briefing_audience(o.id, l.id, d.id, p.id)::text, private.briefing_audience(o.id, l.id, d.id, p.id)::text from o, l, d, p
      union all select stage_now, u, 'sop_ack_required', v.id || ' ' || p.id, pg_temp.o_sop_ack_required(v.id, p.id)::text, private.sop_ack_required(v.id, p.id)::text from v, p
      union all select stage_now, u, 'module_enabled', o.id || ' ' || k.key, pg_temp.o_module_enabled(o.id, k.key)::text, private.module_enabled(o.id, k.key)::text from o, k
      union all select stage_now, u, 'rls_module_orgs', k.key,
        (select coalesce(string_agg(x::text, ' ' order by x), 'none') from pg_temp.o_rls_module_orgs(k.key) x),
        (select coalesce(string_agg(x::text, ' ' order by x), 'none') from private.rls_module_orgs(k.key) x) from k;
    end loop;
  end loop;

  -- P3, P6 and P7: no difference in any of the three
  foreach stage_now in array array['working', 'suspended', 'archived'] loop
    select string_agg(distinct a.fn, ', ') into diffs from acp a where a.stage = stage_now and a.was is distinct from a.is_now;
    if diffs is not null then raise exception 'ACCESS CHECKS PLANS TEST FAILED: % business, different answers: %', stage_now, diffs; end if;
  end loop;
  passed := passed + 1;

  -- P4 every check gave at least two different answers, so the comparison means something
  select string_agg(c, ', ') into lone from unnest(checks) c
  where (select count(distinct coalesce(a.is_now, 'null')) from acp a where a.fn = c) < 2;
  if lone is not null then raise exception 'ACCESS CHECKS PLANS TEST FAILED: P4 only one answer from %', lone; end if;
  passed := passed + 1;

  -- P5 the owner of business A, while it was working
  select array_agg(args order by args) = array['food_safety', 'stock'] into ok from acp a
  where a.stage = 'working' and a.who = ua and a.fn = 'rls_module_orgs' and a.is_now <> 'none';
  if ok is distinct from true then raise exception 'ACCESS CHECKS PLANS TEST FAILED: P5 the wrong modules are open'; end if;

  select array_agg(args order by args) = array['rota', 'time_attendance'] into ok from acp a
  where a.stage = 'working' and a.who = ub and a.fn = 'rls_module_orgs' and a.is_now <> 'none';
  if ok is distinct from true then raise exception 'ACCESS CHECKS PLANS TEST FAILED: P5 the wrong modules are open in business B'; end if;
  select array_agg(args order by args) = array['food_safety'] into ok from acp a
  where a.stage = 'working' and a.who = us and a.fn = 'rls_module_orgs' and a.is_now <> 'none';
  if ok is distinct from true then raise exception 'ACCESS CHECKS PLANS TEST FAILED: P5 the Kitchen sees the wrong modules'; end if;
  passed := passed + 1;

  -- P6, P7 nothing of a closed business is open to its owner
  foreach stage_now in array array['suspended', 'archived'] loop
    if exists (select 1 from acp a where a.stage = stage_now and a.who = ua
               and (a.fn = 'rls_module_orgs' and a.is_now <> 'none' or a.fn in ('has_permission', 'is_org_member') and a.is_now = 'true'
                    or a.fn = 'my_membership' and a.is_now is not null)) then
      raise exception 'ACCESS CHECKS PLANS TEST FAILED: a business that is % still opens', stage_now;
    end if;
    passed := passed + 1;
  end loop;

  raise exception 'ACCESS CHECKS PLANS TESTS PASSED (%/7)', passed;
end
$t$;
