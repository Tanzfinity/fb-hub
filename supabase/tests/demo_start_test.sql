-- Taventra Hub · Nobody starts a demo from the website; those that visitors started before 30/12/2026 are deleted after their end (26/12/2026)
-- Self-rolling-back. success → "DEMO START TESTS PASSED (9/9)". Demos that the owner gives: console_demos_test.sql.
do $t$
declare
  zero constant uuid := '00000000-0000-0000-0000-000000000000';
  v uuid[] := array(select gen_random_uuid() from generate_series(1, 5)); -- visitors with a demo
  back uuid := gen_random_uuid();    -- a visitor who returns after their demo expired
  fresh uuid := gen_random_uuid();   -- anonymous today, no demo
  stale uuid := gen_random_uuid();   -- made two days old in S6, no demo
  person uuid := gen_random_uuid();  -- a real account, two days old, no business
  o uuid[] := '{}'; v_org uuid; v_slug text; v_slug2 text; v_sched text;
  showcase uuid; n int; i int; passed int := 0; ok boolean;
begin
  execute $f$create function pg_temp.visitor_demo(p_user uuid, p_slug text default null) returns uuid language plpgsql as $b$
    declare v_org uuid; v_role uuid;
    begin
      perform set_config('request.jwt.claims', '', true);
      insert into public.organisations (name, slug) values ('Demo', coalesce(p_slug, 'demo-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))) returning id into v_org;
      update public.organisations set is_demo = true, demo_expires_at = now() + interval '24 hours' where id = v_org;
      insert into public.roles (organisation_id, key, name, is_system) values (v_org, 'owner', 'Owner', true) returning id into v_role;
      insert into public.memberships (organisation_id, user_id, role_id) values (v_org, p_user, v_role);
      return v_org;
    end $b$ $f$;
  delete from public.organisations where is_demo and demo_expires_at < now(); -- a known start
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at)
  select u, zero, 'authenticated', 'authenticated', null, true, now(), now()
  from unnest(v || back || fresh || stale) u;
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at)
  values (person, zero, 'authenticated', 'authenticated', 'demo-start-' || person || '@example.test', false, now() - interval '2 days', now());

  -- S1 Nobody starts a demo any more, whoever asks; a visitor's demo from before is made by hand here
  if to_regprocedure('public.start_demo()') is not null then raise exception 'TEST FAILED: S1 start_demo is still there'; end if;
  for i in 1..5 loop
    perform set_config('request.jwt.claims', json_build_object('sub', v[i], 'role', 'authenticated', 'is_anonymous', true)::text, true);
    set local role authenticated;
    ok := false;
    begin perform public.create_organisation('Sneaky', 'demo-start-sneaky-' || i, '{hotel}', 'Site'); exception when raise_exception then ok := true; end;
    reset role;
    if not ok then raise exception 'TEST FAILED: S1 a visitor made a business'; end if;
    o := o || pg_temp.visitor_demo(v[i]);
  end loop;
  passed := passed + 1;

  -- Demos 1 to 3 expired (oldest first), 4 is still open, 5 has no end like the showcase
  update public.organisations set demo_expires_at = now() - make_interval(hours => 4 - array_position(o, id)) where id = any (o[1:3]);
  update public.organisations set demo_expires_at = null where id = o[5];
  showcase := o[5];
  update auth.users set created_at = now() - interval '2 days' where id = any (v);

  -- S2 They stay open until their end and are closed after it; a returning visitor's one too
  v_org := pg_temp.visitor_demo(back);
  update public.organisations set demo_expires_at = now() - interval '30 minutes' where id = v_org returning slug into v_slug;
  v_slug2 := v_slug || '-b';
  if pg_temp.visitor_demo(back, v_slug2) is null then raise exception 'TEST FAILED: S2'; end if;
  if private.demo_kind(o[4]) <> 'visitor' or exists (select 1 from private.demos d where d.organisation_id = any (o)) then raise exception 'TEST FAILED: S2 a visitor''s demo is taken for one the owner gave'; end if;
  passed := passed + 1;

  -- S4 The clean-up works in batches, oldest first
  perform set_config('request.jwt.claims', '', true);
  n := private.cleanup_demos(2);
  if n <> 2
     or exists (select 1 from public.organisations where id = any (o[1:2]))
     or not exists (select 1 from public.organisations where id = o[3]) then
    raise exception 'TEST FAILED: S4 batch of two'; end if;
  passed := passed + 1;

  -- S5 It starts no more deletions once its time is up
  n := private.cleanup_demos(20, interval '0');
  if n <> 0 or not exists (select 1 from public.organisations where id = o[3]) then
    raise exception 'TEST FAILED: S5 time limit ignored'; end if;
  passed := passed + 1;

  -- S6 One demo or account that cannot be deleted does not keep the others
  update auth.users set created_at = now() - interval '2 days' where id = stale;
  create table private.demo_start_test_block (org uuid references public.organisations (id), person uuid references auth.users (id));
  insert into private.demo_start_test_block values (o[3], stale);
  n := private.cleanup_demos();
  if n <> 1 or exists (select 1 from public.organisations where slug = v_slug)
     or not exists (select 1 from public.organisations where id = o[3]) then
    raise exception 'TEST FAILED: S6 deleted % with one blocked', n; end if;
  delete from private.demo_start_test_block;
  passed := passed + 1;

  -- S7 Everything expired goes, with its audit trail; open demos and the showcase stay
  if private.cleanup_demos() <> 1 then raise exception 'TEST FAILED: S7 last expired demo'; end if;
  select count(*) into n from public.audit_logs where organisation_id = any (o[1:3]);
  if n <> 0 then raise exception 'TEST FAILED: S7 % audit rows left', n; end if;
  if (select count(*) from public.organisations where id in (o[4], showcase) or slug = v_slug2) <> 3 then
    raise exception 'TEST FAILED: S7 an open demo was deleted'; end if;
  passed := passed + 1;

  -- S8 Anonymous accounts go after 25 hours when they hold no demo; nobody else does
  select count(*) into n from auth.users where id = any (v[1:3] || stale);
  if n <> 0 then raise exception 'TEST FAILED: S8 % old anonymous accounts left', n; end if;
  select count(*) into n from auth.users where id = any (v[4:5] || back || fresh || person);
  if n <> 5 then raise exception 'TEST FAILED: S8 % of 5 accounts kept', n; end if;
  passed := passed + 1;

  -- S10 The clean-up is scheduled at least hourly
  select schedule into v_sched from cron.job where jobname = 'demo-cleanup' and active and command = 'select private.cleanup_demos()';
  if v_sched is null or v_sched !~ '^[0-9,]+ \* \* \* \*$' then raise exception 'TEST FAILED: S10 schedule %', v_sched; end if;
  passed := passed + 1;

  -- S11 Only the database may run it
  if exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
             where p.pronamespace = 'private'::regnamespace and p.proname in ('cleanup_demos', 'demo_work') and has_function_privilege(r, p.oid, 'execute')) then
    raise exception 'TEST FAILED: S11 grants'; end if;
  passed := passed + 1;

  raise exception 'DEMO START TESTS PASSED (%/9)', passed;
end $t$;
