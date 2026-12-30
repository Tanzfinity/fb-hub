-- Taventra Hub · The example business that visitors share is read-only for staff records, pay and finance (owner decision of 30/12/2026).
-- These parts now open there without two-step sign-in, for strangers who all use one sign-in: what one writes, the next one reads.
-- So nothing can be written: no real person's details, no words for the next visitor, no closed month or changed pay in the example.
-- Reading works, other demos can be written in, and Taventra's own jobs and the builder (no signed-in person) still write.
-- Not covered on purpose: Taventra's own lists, the logs that reading writes, and the month that is worked out from the records.
-- Roll back: docs/rollback/2027-01-18-owner-decisions.sql

create function private.shared_demo() returns uuid
language sql stable security definer set search_path = ''
as $function$
  select d.organisation_id from private.showcase_demo d;
$function$;
revoke all on function private.shared_demo() from public, anon;
grant execute on function private.shared_demo() to authenticated;

-- Arguments for a table without organisation_id: the table it belongs to, and its own column that points there.
create function private.shared_demo_read_only() returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare v_demo uuid; v_org uuid;
begin
  -- a job, the builder, or a change that follows from another one (a person who is deleted takes their records along)
  if (select auth.uid()) is null or pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  v_demo := private.shared_demo();
  if v_demo is null then return coalesce(new, old); end if;
  if tg_nargs = 0 then
    v_org := coalesce(new.organisation_id, old.organisation_id);
  else
    execute format('select p.organisation_id from private.%I p where p.id = $1', tg_argv[0]) into v_org using (to_jsonb(coalesce(new, old)) ->> tg_argv[1])::uuid;
  end if;
  if v_org is distinct from v_demo then return coalesce(new, old); end if;
  -- "opened" and "downloaded" are marks of reading
  if tg_op = 'UPDATE' and to_jsonb(new) - '{opened_at,downloaded_at}'::text[] = to_jsonb(old) - '{opened_at,downloaded_at}'::text[] then return new; end if;
  raise exception 'This example business is shared by many visitors, so this can''t be changed here. Start your own demo to try it.' using errcode = 'P0001', hint = 'shared_demo';
end;
$function$;
revoke all on function private.shared_demo_read_only() from public, anon;

do $$
declare t record; v_args text;
begin
  for t in
    select c.oid, c.relname, exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organisation_id' and not a.attisdropped) as own
    from pg_class c where c.relnamespace = 'private'::regnamespace and c.relkind = 'r' and c.relname ~ '^(hr_|pay_|fin_|tip_|staff_|spa_consult)'
      and c.relname not in ('fin_lines', 'fin_employer_rates', 'hr_changes_rules', 'hr_log_actions', 'hr_partner_shape', 'hr_retention_kinds', 'hr_statements',
        'hr_access_log', 'hr_case_log', 'hr_changes_log', 'hr_case_tries', 'fin_month_rows', 'fin_month_runs', 'fin_month_changes')
  loop
    v_args := '';
    if not t.own then
      -- the record it belongs to: its key to a private table that has an organisation
      select format('%L, %L', p.relname, a.attname) into strict v_args
      from pg_constraint k join pg_class p on p.oid = k.confrelid and p.relnamespace = 'private'::regnamespace join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
      where k.conrelid = t.oid and k.contype = 'f' and exists (select 1 from pg_attribute q where q.attrelid = p.oid and q.attname = 'organisation_id' and not q.attisdropped);
    end if;
    -- the name puts it before the other triggers, so that visitors read this sentence
    execute format('create trigger aa_shared_demo before insert or update or delete on private.%I for each row execute function private.shared_demo_read_only(%s)', t.relname, v_args);
  end loop;
end $$;

-- The files of those records
create policy "Nothing is uploaded to the shared demo's staff records" on storage.objects as restrictive for insert to authenticated
with check (bucket_id not in ('staff-docs', 'hr-case-files', 'applicant-files') or split_part(name, '/', 1) is distinct from (select private.shared_demo())::text);

-- The app says so on the pages: it is told which business is the shared one.
CREATE OR REPLACE FUNCTION public.workspace_context(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
  ),
  perms as (
    select array_agg(rp.permission_key) as keys
    from public.role_permissions rp join membership on rp.role_id = membership.role_id
  ),
  assignments as (
    select ea.location_id, ea.department_id, ea.job_position_id
    from public.employee_assignments ea join membership on ea.membership_id = membership.id
  ),
  -- Departments this person can see (departments RLS), not archived.
  visible_departments as (
    select d.id, d.location_id from public.departments d join org on d.organisation_id = org.id
    where d.archived_at is null
  ),
  -- 20261210600200: the departments the person runs, by the single level rule (empty below
  -- department level; private.workspace_managed_departments, under the caller's RLS).
  managed as (
    select x.id from org, private.workspace_managed_departments(org.id) as x(id)
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((select to_jsonb(keys) from perms where keys is not null), '[]'::jsonb),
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
      select jsonb_agg(distinct a.location_id) from assignments a), '[]'::jsonb),
    'department_ids', coalesce((
      select jsonb_agg(distinct a.department_id) from assignments a
      join visible_departments vd on vd.id = a.department_id), '[]'::jsonb),
    'department_kinds', coalesce((
      select jsonb_agg(distinct d.kind) from assignments a
      join public.departments d on d.id = a.department_id
      join visible_departments vd on vd.id = d.id), '[]'::jsonb),
    'whole_property_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a where a.department_id is null), '[]'::jsonb),
    'managed_department_ids', coalesce((select jsonb_agg(id order by id) from managed), '[]'::jsonb),
    'job_positions', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id)
      from public.job_positions p
      where p.id in (select a.job_position_id from assignments a)), '[]'::jsonb),
    -- 20261210600200: the single level rule (private.workspace_level).
    'workspace_level', (select private.workspace_level(org.id) from org),
    -- 20261217090000: properties and policy acceptances for the shell.
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'created_at', l.created_at)
                       order by l.name, l.id)
      from public.locations l join org on l.organisation_id = org.id
      where l.archived_at is null), '[]'::jsonb),
    'aup_versions', coalesce((
      select jsonb_agg(distinct la.version)
      from public.legal_acceptances la join me on la.user_id = me.uid
      where la.document = 'acceptable-use-policy'), '[]'::jsonb),
    -- 20270105100000: this session still has to pass two-step sign-in. Never in a demo (20270118030050).
    'two_step_pending', (select not org.is_demo and private.two_step_pending() from org),
    'shared_demo', (select org.is_demo and org.id is not distinct from private.shared_demo() from org)
  ) end;
$function$;
