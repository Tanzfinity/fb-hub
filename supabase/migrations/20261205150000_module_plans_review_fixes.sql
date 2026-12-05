-- Taventra Hub · Module plans: fixes from the whole-branch review (05/12/2026).
--   1. A plan change with a later start date keeps the current plan until that date.
--   2. A plan change cannot leave a granted module without the module it depends on.
--   3. A module counts as granted only while what it depends on is granted too, so a
--      dependency's grant lapsing never leaves its dependant reachable on its own.
--   4. A business can switch a module off when its only dependants are no longer granted.
--   5. Extending a demo extends its trial grants.
--   6. A new visitor demo starts with its business type's recommended modules again.
-- Tests: supabase/tests/module_plans_fixes_test.sql.

-- Raw grants (every module and plan grant running now), used where a broken dependency
-- must be detected.
create or replace function private.org_granted_modules_raw(org uuid)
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

revoke all on function private.org_granted_modules_raw(uuid) from public, anon, authenticated;

-- Granted modules: the raw set without any module whose dependency is not in it.
create or replace function private.org_granted_modules(org uuid)
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text[];
  v_size int;
begin
  select coalesce(array_agg(distinct g), '{}') into v from private.org_granted_modules_raw(org) g;
  loop
    v_size := cardinality(v);
    select coalesce(array_agg(m.key), '{}') into v
    from public.modules m where m.key = any (v) and m.depends_on <@ v;
    exit when cardinality(v) = v_size;
  end loop;
  return query select unnest(v);
end;
$$;
revoke all on function private.org_granted_modules(uuid) from public, anon, authenticated;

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

  -- What the business will have once the new plan starts: its module grants still running
  -- then, plus the new plan. Every module in it must keep what it depends on.
  with after_change as (
    select se.module_key as key from public.subscription_entitlements se
    where se.organisation_id = p_org and se.kind = 'module'
      and (se.valid_to is null or se.valid_to > v_from)
    union
    select unnest(v_modules)
  )
  select string_agg(distinct dep.name, ', ') into v_missing
  from public.modules self cross join lateral unnest(self.depends_on) as d(key)
  join public.modules dep on dep.key = d.key
  where self.key = any (v_modules) and d.key not in (select key from after_change);
  if v_missing is not null then
    raise exception 'Grant % first.', v_missing using errcode = 'P0001';
  end if;
  with after_change as (
    select se.module_key as key from public.subscription_entitlements se
    where se.organisation_id = p_org and se.kind = 'module'
      and (se.valid_to is null or se.valid_to > v_from)
    union
    select unnest(v_modules)
  )
  select string_agg(distinct self.name, ', ') into v_missing
  from public.modules self cross join lateral unnest(self.depends_on) as d(key)
  where self.key in (select key from after_change) and self.key <> all (v_modules)
    and d.key not in (select key from after_change);
  if v_missing is not null then
    raise exception 'End the % grant first, because the new plan does not include the module it needs.', v_missing
      using errcode = 'P0001';
  end if;

  -- The current plan (and any plan scheduled after it) ends when the new plan starts.
  update public.subscription_entitlements
  set valid_to = greatest(v_from, valid_from)
  where organisation_id = p_org and kind = 'package' and (valid_to is null or valid_to > v_from);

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
    where m.key in (select private.org_granted_modules_raw(v_org))
      and exists (select 1 from unnest(m.depends_on) d(key)
                  where d.key not in (select private.org_granted_modules_raw(v_org)));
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
      and new.module_key = any (m.depends_on)
      -- a dependant whose grant has ended no longer holds this module on
      and om.module_key in (select private.org_granted_modules(new.organisation_id));
    if v_dependants is not null then
      raise exception 'Switch off % first, because it depends on this module.', v_dependants
        using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;


-- Extending (or shortening) a demo moves its trial grants with it.
create or replace function private.demo_grants_follow_expiry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.subscription_entitlements
  set valid_to = new.demo_expires_at
  where organisation_id = new.id and source = 'trial'
    and valid_to is not distinct from old.demo_expires_at
    and (new.demo_expires_at is null or new.demo_expires_at >= valid_from);
  return new;
end;
$$;
revoke all on function private.demo_grants_follow_expiry() from public, anon, authenticated;
create trigger organisations_demo_grants_follow_expiry
  after update of demo_expires_at on public.organisations
  for each row when (new.is_demo and old.demo_expires_at is distinct from new.demo_expires_at)
  execute function private.demo_grants_follow_expiry();

-- Visitor demos (only): switch on the business type's recommended modules when the demo's
-- owner joins, as every workspace did before plans. check_module_rules gives each one a
-- trial grant ending with the demo.
create or replace function private.enable_demo_modules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  if not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo)
     or (select count(*) from public.memberships where organisation_id = new.organisation_id) <> 1 then
    return new;
  end if;
  -- dependencies first (modules with none sort before those that need one)
  for v_key in
    select m.key from public.modules m
    where m.status = 'available'
      and m.key in (
        select unnest(bt.recommended_modules) from public.business_templates bt
        join public.organisations o on o.id = new.organisation_id
        where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
    order by cardinality(m.depends_on), m.sort_order
  loop
    insert into public.organisation_modules (organisation_id, module_key)
    values (new.organisation_id, v_key) on conflict do nothing;
  end loop;
  return new;
end;
$$;
revoke all on function private.enable_demo_modules() from public, anon, authenticated;
create trigger memberships_enable_demo_modules
  after insert on public.memberships
  for each row execute function private.enable_demo_modules();
