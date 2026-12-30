-- Taventra Hub · The example business can be built more than once: a private copy for one business (owner decision of 30/12/2026).
-- The builder is the same for both. What had to be the only one of its kind (web address, made-up email addresses, names of the
-- online pages, the sign-in) now comes from four small functions, which answer for the copy being built or for the shared one.
-- The functions are changed in place from their latest text, so nothing else in them can differ; each change must be found.
-- Roll back: docs/rollback/2027-01-20-console-demos.sql

-- The copy being built in this transaction ('' = the shared example business).
create function private.demo_copy() returns text
language sql stable set search_path = ''
as $function$ select coalesce(current_setting('taventra.demo_copy', true), ''); $function$;
create function private.demo_slug() returns text
language sql stable set search_path = ''
as $function$ select case private.demo_copy() when '' then 'oakmere-demo' else 'oakmere-' || private.demo_copy() end; $function$;
create function private.demo_domain() returns text
language sql stable set search_path = ''
as $function$ select case private.demo_copy() when '' then '@team.oakmere-demo.test' else '@team.' || private.demo_copy() || '.oakmere-demo.test' end; $function$;
create function private.demo_page_name(p_what text) returns text
language sql stable set search_path = ''
as $function$ select case private.demo_copy() when '' then 'oakmere-' || p_what else 'oakmere-' || private.demo_copy() || '-' || p_what end; $function$;
create function private.demo_build_login() returns uuid
language sql stable security definer set search_path = ''
as $function$ select coalesce(nullif(current_setting('taventra.demo_login', true), '')::uuid, (select d.login_user_id from private.showcase_demo d)); $function$;
revoke all on function private.demo_copy(), private.demo_slug(), private.demo_domain(), private.demo_page_name(text), private.demo_build_login() from public, anon, authenticated;

do $$
declare
  c record; v_def text; v_parts text[];
begin
  -- 1. The builder itself moves to build_oakmere(); build_showcase_demo() becomes a few lines around it.
  v_def := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  for c in select * from (values
      ('FUNCTION private.build_showcase_demo()', 'FUNCTION private.build_oakmere(p_login uuid, p_old uuid)'),
      ($q$c_slug constant text := 'oakmere-demo';$q$, $q$c_slug constant text := private.demo_slug();$q$),
      ($q$c_domain constant text := '@team.oakmere-demo.test';$q$, $q$c_domain constant text := private.demo_domain();$q$),
      ($q$  select login_user_id, organisation_id into v_login, v_old from private.showcase_demo;$q$, $q$  v_login := p_login; v_old := p_old;$q$),
      ($q$  update private.showcase_demo set organisation_id = v_org, built_at = now();
  return c_slug;$q$, $q$  return v_org;$q$),
      (E'\n RETURNS text\n', E'\n RETURNS uuid\n')) x(old, new)
  loop
    v_parts := string_to_array(v_def, c.old);
    if cardinality(v_parts) <> 2 then raise exception 'demo copies: "%" is in the builder % times, not once', left(c.old, 60), cardinality(v_parts) - 1; end if;
    v_def := v_parts[1] || c.new || v_parts[2];
  end loop;
  execute v_def;

  -- 2. The steps that knew the shared one by name.
  for c in select * from (values
      ('private.demo_events_people(uuid,uuid,jsonb)', $q$'@team.oakmere-demo.test'$q$, 'private.demo_domain()'),
      ('private.demo_spa_diary(uuid,uuid,jsonb)', $q$'@team.oakmere-demo.test'$q$, 'private.demo_domain()'),
      ('private.demo_staff_and_guest(uuid,uuid,jsonb)', $q$'%@team.oakmere-demo.test'$q$, $q$'%' || private.demo_domain()$q$),
      ('private.demo_hr(uuid,uuid)', $q$'@team.oakmere-demo.test'$q$, 'private.demo_domain()'),
      ('private.demo_spa_online(uuid,uuid,uuid)', $q$'oakmere-spa'$q$, $q$private.demo_page_name('spa')$q$),
      ('private.demo_event_enquiries(uuid,uuid,uuid)', $q$'oakmere-events'$q$, $q$private.demo_page_name('events')$q$),
      ('private.demo_owner_all_permissions(uuid)', $q$o.slug = 'oakmere-demo'$q$, 'o.slug = private.demo_slug()'),
      ('private.demo_checklist_departments(uuid,uuid)', 'select d.login_user_id into v_login from private.showcase_demo d;', 'v_login := private.demo_build_login();')) x(fn, old, new)
  loop
    v_def := pg_get_functiondef(c.fn::regprocedure);
    if strpos(v_def, c.old) = 0 then raise exception 'demo copies: "%" is no longer in %', c.old, c.fn; end if;
    execute replace(v_def, c.old, c.new);
  end loop;
end $$;
revoke all on function private.build_oakmere(uuid, uuid) from public, anon, authenticated;

create or replace function private.build_showcase_demo() returns text
language plpgsql security definer set search_path = ''
as $function$
declare
  v_login uuid;
  v_old uuid;
  v_org uuid;
begin
  select login_user_id, organisation_id into v_login, v_old from private.showcase_demo;
  perform set_config('taventra.demo_copy', '', true);
  perform set_config('taventra.demo_login', '', true);
  v_org := private.build_oakmere(v_login, v_old);
  update private.showcase_demo set organisation_id = v_org, built_at = now();
  return private.demo_slug();
end;
$function$;

-- A private copy for one demo. Its people have addresses of their own, so no copy touches another or the shared one.
create function private.build_demo_copy(p_login uuid, p_copy text) returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare v_org uuid;
begin
  if p_copy !~ '^[0-9a-f]{10}$' then raise exception 'demo copies: % is not a name for a copy', p_copy; end if;
  perform set_config('taventra.demo_copy', p_copy, true);
  perform set_config('taventra.demo_login', p_login::text, true);
  v_org := private.build_oakmere(p_login, null);
  perform set_config('taventra.demo_copy', '', true);
  perform set_config('taventra.demo_login', '', true);
  return v_org;
end;
$function$;
revoke all on function private.build_demo_copy(uuid, text) from public, anon, authenticated;
