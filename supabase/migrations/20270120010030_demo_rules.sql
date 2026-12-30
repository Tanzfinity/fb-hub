-- Taventra Hub · Nobody starts a demo but the owner of Taventra Hub; what a demo may do; its end (owner decision of 30/12/2026).
-- 1. The public start is gone from the database, not only from the page. Demos that visitors started before run out as they did.
-- 2. A business's own workspace is a normal one (it invites its staff), with only the modules chosen for it. At the end it is paused:
--    the suspension that every access rule already knows, set by a job and by the first page opened after the end. Nothing is deleted.
-- 3. A copy of the example business is closed at the end in the same way and then deleted with its made-up people.
-- Roll back: docs/rollback/2027-01-20-console-demos.sql

-- 1. No public start ----------------------------------------------------------------------------------------------------
drop function public.start_demo();
drop function private.seed_demo(uuid, uuid);

-- The demo waiting for this person to set it up: given by the owner, opened with the link, not set up yet.
create function private.demo_to_set_up() returns uuid
language sql stable security definer set search_path = ''
as $function$
  select d.id from private.demos d
  where d.kind = 'own' and d.login_user_id = (select auth.uid()) and d.organisation_id is null and d.opened_at is not null
    and d.bought_at is null and d.delete_asked_at is null and d.ends_at > now()
  order by d.created_at limit 1;
$function$;
revoke all on function private.demo_to_set_up() from public, anon, authenticated;

create or replace function public.can_create_organisation() returns boolean
language sql stable security definer set search_path = ''
as $function$
  select not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
    and (
      private.is_platform_admin()
      or private.demo_to_set_up() is not null
      or exists (
        select 1 from public.access_grants g
        join auth.users u on u.email::extensions.citext = g.email
        where u.id = (select auth.uid())
      )
    );
$function$;

create or replace function private.organisation_access_gate() returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_ends timestamptz;
begin
  new.is_demo := false;
  new.demo_expires_at := null;
  if v_user is null then
    return new; -- maintenance by the platform (migrations, SQL console)
  end if;
  -- One demo makes one workspace: a second request waits here and then finds nothing to set up.
  select d.ends_at into v_ends from private.demos d where d.id = private.demo_to_set_up() and d.organisation_id is null for update;
  if found then
    new.is_demo := true;
    new.demo_expires_at := v_ends;
    return new;
  end if;
  if public.can_create_organisation() then
    return new;
  end if;
  raise exception 'New workspaces are set up by invitation. Request access and we will be in touch.'
    using errcode = 'P0001';
end;
$function$;
drop table private.demo_sessions;

create function private.demo_set_up() returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if new.is_demo and (select auth.uid()) is not null then
    update private.demos d set organisation_id = new.id where d.id = private.demo_to_set_up();
  end if;
  return new;
end;
$function$;
revoke all on function private.demo_set_up() from public, anon, authenticated;
-- before every other step that looks at the new business (they run in the order of their names)
create trigger a_demo_set_up after insert on public.organisations for each row execute function private.demo_set_up();

-- A business that has been bought is never a demo again, whoever asks.
create function private.bought_is_for_good() returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if exists (select 1 from private.demos d where d.organisation_id = new.id and d.bought_at is not null) then
    raise exception 'This business has bought Taventra Hub, so it cannot become a demo again.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function private.bought_is_for_good() from public, anon, authenticated;
create trigger bought_is_for_good before update of is_demo on public.organisations for each row when (new.is_demo and not old.is_demo) execute function private.bought_is_for_good();

-- 2. Modules -------------------------------------------------------------------------------------------------------------
-- The modules asked for, with what they need, in the order in which they can be switched on.
create function private.demo_modules_with_needs(p_modules text[]) returns text[]
language sql stable security definer set search_path = ''
as $function$
  with recursive w(key, depth) as (
    select m.key, 0 from public.modules m where m.key = any (p_modules) and m.status = 'available'
    union
    select d.key, w.depth + 1 from w join public.modules m on m.key = w.key cross join lateral unnest(m.depends_on) d(key) where w.depth < 10
  )
  select coalesce(array_agg(x.key order by x.depth desc, x.sort_order), '{}')
  from (select w.key, max(w.depth) as depth, m.sort_order from w join public.modules m on m.key = w.key and m.status = 'available' group by w.key, m.sort_order) x;
$function$;
revoke all on function private.demo_modules_with_needs(text[]) from public, anon, authenticated;

-- Gives a demo's business exactly the modules written down for it. A module taken away is hidden; its records stay.
create function private.demo_apply_modules(p_demo uuid) returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  d private.demos;
  v_key text;
begin
  select * into d from private.demos where id = p_demo;
  if d.organisation_id is null or d.bought_at is not null or d.ends_at <= now() then return; end if;
  -- what the demo itself gave; a plan or a module that the Console granted besides is left alone
  update public.subscription_entitlements e set valid_to = greatest(e.valid_from, now())
  where e.organisation_id = d.organisation_id and e.kind = 'module' and e.source = 'trial' and e.module_key <> all (d.modules) and (e.valid_to is null or e.valid_to > now());
  update public.organisation_modules om set disabled_at = now()
  where om.organisation_id = d.organisation_id and om.disabled_at is null and om.module_key not in (select private.org_granted_modules(d.organisation_id));
  foreach v_key in array private.demo_modules_with_needs(d.modules) loop
    continue when exists (select 1 from public.subscription_entitlements e where e.organisation_id = d.organisation_id and e.kind = 'module' and e.module_key = v_key
                            and e.valid_from <= now() and (e.valid_to is null or e.valid_to > now()));
    insert into public.subscription_entitlements (organisation_id, kind, module_key, source, valid_to, note)
    values (d.organisation_id, 'module', v_key, 'trial', d.ends_at, 'Demo');
    insert into public.organisation_modules (organisation_id, module_key) values (d.organisation_id, v_key)
    on conflict (organisation_id, module_key) do update set disabled_at = null;
  end loop;
end;
$function$;
revoke all on function private.demo_apply_modules(uuid) from public, anon, authenticated;

create or replace function private.enable_demo_modules() returns trigger
language plpgsql security definer set search_path = ''
as $function$
declare
  v_key text;
  v_demo uuid;
begin
  if not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo)
     or (select count(*) from public.memberships where organisation_id = new.organisation_id) <> 1 then
    return new;
  end if;
  -- a demo that the owner gave has the modules the owner chose, no others
  select d.id into v_demo from private.demos d where d.organisation_id = new.organisation_id;
  if found then
    perform private.demo_apply_modules(v_demo);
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
$function$;

do $$
declare c record; v_def text;
begin
  for c in select * from (values
      -- a module that the owner did not choose can't be switched on from inside
      ('private.check_module_rules()', 'if coalesce(v_is_demo, false) and (v_demo_expires is null or v_demo_expires > now()) then',
       'if coalesce(v_is_demo, false) and (v_demo_expires is null or v_demo_expires > now()) and not exists (select 1 from private.demos d where d.organisation_id = new.organisation_id) then'),
      -- a business's own workspace invites its staff
      ('private.block_demo_invitations()', 'where id = new.organisation_id and is_demo)', $q$where id = new.organisation_id and is_demo and private.demo_kind(id) <> 'own')$q$),
      -- and gets the notices of a real one, while it is open
      ('private.action_escalation_sweep()', 'o.suspended_at is null and not o.is_demo', $q$o.suspended_at is null and coalesce(private.demo_kind(o.id), 'own') = 'own'$q$),
      ('private.weather_sites()', 'or o.id in (select sd.organisation_id from private.showcase_demo sd))', $q$or o.id in (select sd.organisation_id from private.showcase_demo sd)
         or o.suspended_at is null and private.demo_kind(o.id) = 'own')$q$),
      -- a closed business gets no notices, and so no pushes, and no nightly figures
      ('private.notify(uuid,uuid,text,text,text,text)', E'  select slug into v_slug from public.organisations where id = p_org;\n', E'  select slug into v_slug from public.organisations where id = p_org and suspended_at is null;\n  if not found then return; end if;\n'),
      ('private.notify(uuid,uuid,text,text,text,text,boolean)', E'  select slug into v_slug from public.organisations where id = p_org;\n', E'  select slug into v_slug from public.organisations where id = p_org and suspended_at is null;\n  if not found then return; end if;\n'),
      ('private.shared_demo_read_only()', 'Start your own demo to try it.', 'Ask Taventra Hub for a demo of your own to try it.'),
      ('private.metrics_nightly()', 'where archived_at is null loop', 'where archived_at is null and suspended_at is null loop'),
      -- what the Console shows: a demo that has ended is not a suspended business
      ('public.admin_overview()', 'where suspended_at is not null and archived_at is null)', 'where suspended_at is not null and archived_at is null and not is_demo)')) x(fn, old, new)
  loop
    v_def := pg_get_functiondef(c.fn::regprocedure);
    if strpos(v_def, c.old) = 0 then raise exception 'demo rules: "%" is no longer in %', left(c.old, 80), c.fn; end if;
    execute replace(v_def, c.old, c.new);
  end loop;
end $$;

-- 3. The end --------------------------------------------------------------------------------------------------------------
-- Closes demos whose time is over, with the suspension that every access rule already checks. One suspended by hand stays so.
create function private.demo_pause_ended(p_org uuid default null) returns integer
language plpgsql security definer set search_path = ''
as $function$
declare r record; n integer := 0;
begin
  for r in
    select d.id, d.organisation_id from private.demos d join public.organisations o on o.id = d.organisation_id
    where o.is_demo and o.demo_expires_at <= now() and o.suspended_at is null and (p_org is null or o.id = p_org)
    order by d.id for update of d, o
  loop
    update public.organisations set suspended_at = now(), suspended_reason = 'The demo has ended.' where id = r.organisation_id;
    update private.demos set paused_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$function$;
revoke all on function private.demo_pause_ended(uuid) from public, anon, authenticated;

-- Moves the end of a demo, whether it is waiting, running or over; one that is over opens again as it was.
create function private.demo_set_end(p_demo uuid, p_ends timestamptz) returns void
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos;
begin
  select * into d from private.demos where id = p_demo for update;
  update private.demos set ends_at = p_ends, paused_at = case when p_ends > now() then null else paused_at end where id = p_demo;
  if d.organisation_id is null then return; end if;
  update public.organisations o set demo_expires_at = p_ends,
    suspended_at = case when p_ends > now() and d.paused_at is not null then null else o.suspended_at end,
    suspended_reason = case when p_ends > now() and d.paused_at is not null then null else o.suspended_reason end
  where o.id = d.organisation_id and o.is_demo;
  if p_ends > now() then perform private.demo_apply_modules(p_demo); else perform private.demo_pause_ended(d.organisation_id); end if;
end;
$function$;
revoke all on function private.demo_set_end(uuid, timestamptz) from public, anon, authenticated;

create function private.demo_copy_name(p_demo uuid) returns text
language sql immutable set search_path = ''
as $function$ select left(replace(p_demo::text, '-', ''), 10); $function$;
revoke all on function private.demo_copy_name(uuid) from public, anon, authenticated;

-- Deletes the business of a demo: a copy at its end, an own workspace only when the owner of Taventra Hub has asked for it.
-- Files go to the queue that empties them; people go when this was the only business they had.
create function private.demo_delete_business(p_demo uuid) returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  d private.demos;
  v_people uuid[];
begin
  select * into d from private.demos where id = p_demo for update;
  if d.id is null or d.bought_at is not null or not (d.delete_asked_at is not null or d.kind = 'sample' and d.ends_at <= now()) then
    raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
  end if;
  if d.organisation_id is not null then
    if not exists (select 1 from public.organisations o where o.id = d.organisation_id and o.is_demo) then
      raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(m.user_id), '{}') into v_people from public.memberships m where m.organisation_id = d.organisation_id;
    insert into private.storage_purge_queue (bucket_id, path)
    select s.bucket_id, s.name from storage.objects s where split_part(s.name, '/', 1) = d.organisation_id::text on conflict do nothing;
    delete from public.organisations where id = d.organisation_id;
    delete from public.audit_logs where organisation_id = d.organisation_id;
  end if;
  v_people := coalesce(v_people, '{}') || case when d.login_user_id is null then '{}'::uuid[] else array[d.login_user_id] end;
  delete from auth.users u where u.id = any (v_people)
    and (d.kind = 'sample' and u.email like '%.oakmere-demo.test' or d.kind = 'own')
    and not exists (select 1 from public.memberships m where m.user_id = u.id)
    and not exists (select 1 from private.platform_admins a where a.user_id = u.id)
    and not exists (select 1 from public.access_grants g where g.email = u.email::extensions.citext)
    and not exists (select 1 from private.demos o where o.login_user_id = u.id and o.id <> d.id);
  if d.kind = 'own' or d.delete_asked_at is not null then
    delete from private.demos where id = d.id;
  end if;
end;
$function$;
revoke all on function private.demo_delete_business(uuid) from public, anon, authenticated;

create or replace function private.cleanup_demos(p_limit integer default 20, p_max_time interval default '20 seconds') returns integer
language plpgsql security definer set search_path = ''
as $function$
declare
  v_start timestamptz := clock_timestamp();
  v_ids uuid[];
  v_id uuid;
  n integer := 0;
begin
  perform private.demo_pause_ended();
  -- 1. Demos that the owner gave: a copy whose time is over, and whatever the owner asked to delete. Never an own workspace by itself.
  select coalesce(array_agg(x.id), '{}') into v_ids
  from (
    select d.id from private.demos d
    where d.bought_at is null
      and (d.delete_asked_at is not null or d.kind = 'sample' and d.ends_at <= now() and (d.organisation_id is not null or d.login_user_id is not null))
    order by d.ends_at limit p_limit
    for update skip locked
  ) x;
  foreach v_id in array v_ids loop
    exit when clock_timestamp() - v_start >= p_max_time;
    begin
      perform private.demo_delete_business(v_id);
      n := n + 1;
    exception when others then
      raise warning 'demo % not deleted: %', v_id, sqlerrm;
    end;
  end loop;

  -- What is left of an example demo is a line in the Console with somebody's name and email: a year is enough.
  delete from private.demos d where d.kind = 'sample' and d.organisation_id is null and d.login_user_id is null and d.ends_at < now() - interval '12 months';

  -- 2. Demos that visitors started before 30/12/2026, oldest first.
  select coalesce(array_agg(x.id order by x.demo_expires_at), '{}') into v_ids
  from (
    select o.id, o.demo_expires_at from public.organisations o
    where o.is_demo and o.demo_expires_at < now() and not exists (select 1 from private.demos d where d.organisation_id = o.id)
    order by o.demo_expires_at
    limit p_limit
    for update skip locked
  ) x;
  foreach v_id in array v_ids loop
    exit when clock_timestamp() - v_start >= p_max_time;
    -- One demo that cannot be deleted must not keep the rest. It is tried again next time.
    begin
      delete from public.organisations where id = v_id;
      delete from public.audit_logs where organisation_id = v_id;
      n := n + 1;
    exception when others then
      raise warning 'demo % not deleted: %', v_id, sqlerrm;
    end;
  end loop;

  select coalesce(array_agg(x.id), '{}') into v_ids
  from (
    select u.id from auth.users u
    where u.is_anonymous and u.created_at < now() - interval '25 hours'
      and not exists (select 1 from public.memberships m where m.user_id = u.id)
    order by u.created_at
    limit p_limit * 10
  ) x;
  foreach v_id in array v_ids loop
    exit when clock_timestamp() - v_start >= p_max_time;
    begin
      delete from auth.users u
      where u.id = v_id and not exists (select 1 from public.memberships m where m.user_id = u.id);
    exception when others then
      raise warning 'demo account % not deleted: %', v_id, sqlerrm;
    end;
  end loop;
  return n;
end;
$function$;

-- 4. Building the copies ----------------------------------------------------------------------------------------------------
-- One at a time and in the background: a copy takes about half a minute, more than any page may wait.
create function private.demo_build_next() returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  d private.demos;
  v_org uuid;
  v_id uuid;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('demo_build', 0)) then return null; end if;
  -- the row is not held while building, so the Console answers meanwhile; it is looked at again before it is written
  select * into d from private.demos where kind = 'sample' and build_state = 'waiting' and ends_at > now() and delete_asked_at is null
  order by created_at, id limit 1;
  if d.id is null then return null; end if;
  v_id := d.id;
  begin
    v_org := private.build_demo_copy(d.login_user_id, private.demo_copy_name(d.id));
    select * into d from private.demos where id = v_id and ends_at > now() and delete_asked_at is null for update;
    if d.id is null then raise exception 'the demo was ended meanwhile'; end if;
    update private.demos set organisation_id = v_org, build_state = 'ready', build_tries = build_tries + 1 where id = d.id;
    update public.organisations set demo_expires_at = d.ends_at where id = v_org;
    perform private.demo_apply_modules(d.id);
  exception when query_canceled or others then
    raise warning 'demo % not built: %', v_id, sqlerrm;
    update private.demos set build_tries = build_tries + 1, build_state = case when build_tries >= 2 then 'failed' else 'waiting' end where id = v_id;
  end;
  perform set_config('request.jwt.claims', '', true);
  return v_id;
end;
$function$;
revoke all on function private.demo_build_next() from public, anon, authenticated;

create function private.demo_work() returns void
language plpgsql security definer set search_path = ''
as $function$
begin
  perform private.demo_pause_ended();
  perform private.demo_build_next();
end;
$function$;
revoke all on function private.demo_work() from public, anon, authenticated;

-- Minutes no other frequent job uses (see 20261215190000_spread_cron_minutes.sql). With nothing to do it is two short looks.
select cron.schedule('demo-work', '3,13,25,34,43,53 * * * *', $$set statement_timeout to '10min'; select private.demo_work()$$);
