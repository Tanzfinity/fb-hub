-- Taventra Hub · Starting the public demo and deleting expired ones (26/12/2026)
-- Self-rolling-back. success → "DEMO START TESTS PASSED (11/11)". Local database: it fills the
-- 500-demo limit. Two starts at the same moment need two sessions: scripts/db-local/races.sh R6.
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
  delete from public.organisations where is_demo and demo_expires_at < now(); -- a known start
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at)
  select u, zero, 'authenticated', 'authenticated', null, true, now(), now()
  from unnest(v || back || fresh || stale) u;
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at)
  values (person, zero, 'authenticated', 'authenticated', 'demo-start-' || person || '@example.test', false, now() - interval '2 days', now());

  -- S1 A visitor gets one demo; a second start opens the same one
  for i in 1..5 loop
    perform set_config('request.jwt.claims', json_build_object('sub', v[i], 'role', 'authenticated', 'is_anonymous', true)::text, true);
    set local role authenticated;
    v_slug := public.start_demo();
    v_slug2 := public.start_demo();
    reset role;
    if v_slug is distinct from v_slug2 then raise exception 'TEST FAILED: S1 second start made another demo'; end if;
    select id into v_org from public.organisations where slug = v_slug and is_demo and demo_expires_at = now() + interval '24 hours';
    if v_org is null then raise exception 'TEST FAILED: S1 no 24-hour demo'; end if;
    o := o || v_org;
  end loop;
  passed := passed + 1;

  -- Demos 1 to 3 expired (oldest first), 4 is still open, 5 has no end like the showcase
  update public.organisations set demo_expires_at = now() - make_interval(hours => 4 - array_position(o, id)) where id = any (o[1:3]);
  update public.organisations set demo_expires_at = null where id = o[5];
  showcase := o[5];
  update auth.users set created_at = now() - interval '2 days' where id = any (v);

  -- S2 A start leaves other visitors' expired demos to the scheduled clean-up
  perform set_config('request.jwt.claims', json_build_object('sub', back, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  set local role authenticated;
  v_slug := public.start_demo();
  reset role;
  select count(*) into n from public.organisations where id = any (o[1:3]);
  if n <> 3 then raise exception 'TEST FAILED: S2 the visitor''s start deleted % expired demos', 3 - n; end if;
  passed := passed + 1;

  -- S3 An expired demo is never reopened: the visitor gets a new one, on an account over 25 hours old
  update public.organisations set demo_expires_at = now() - interval '30 minutes' where slug = v_slug;
  update auth.users set created_at = now() - interval '2 days' where id = back;
  set local role authenticated;
  v_slug2 := public.start_demo();
  reset role;
  if v_slug2 = v_slug or not exists (select 1 from public.organisations where slug = v_slug2 and demo_expires_at > now()) then
    raise exception 'TEST FAILED: S3 returning visitor got %', v_slug2; end if;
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

  -- S9 500 open demos are the limit; expired ones waiting for the clean-up do not count
  select 500 - count(*) into n from public.organisations where is_demo and (demo_expires_at is null or demo_expires_at > now());
  insert into public.organisations (name, slug) select 'Filler', 'demo-fill-' || g || '-' || substr(fresh::text, 1, 8) from generate_series(1, n) g;
  update public.organisations set is_demo = true, demo_expires_at = now() + interval '1 hour' where name = 'Filler';
  perform set_config('request.jwt.claims', json_build_object('sub', fresh, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.start_demo(); exception when raise_exception then ok := sqlerrm like 'The demo is very busy%'; end;
  reset role;
  if not ok then raise exception 'TEST FAILED: S9 a 501st demo started'; end if;
  update public.organisations set demo_expires_at = now() - interval '1 minute' where slug like 'demo-fill-1-%';
  set local role authenticated;
  v_slug := public.start_demo();
  reset role;
  if v_slug is null then raise exception 'TEST FAILED: S9 an expired demo blocked a new one'; end if;
  passed := passed + 1;

  -- S10 The clean-up is scheduled at least hourly
  select schedule into v_sched from cron.job where jobname = 'demo-cleanup' and active and command = 'select private.cleanup_demos()';
  if v_sched is null or v_sched !~ '^[0-9,]+ \* \* \* \*$' then raise exception 'TEST FAILED: S10 schedule %', v_sched; end if;
  passed := passed + 1;

  -- S11 Only the database may run it, and only signed-in sessions may call start_demo
  if exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
             where p.pronamespace = 'private'::regnamespace and p.proname = 'cleanup_demos' and has_function_privilege(r, p.oid, 'execute'))
     or has_function_privilege('anon', 'public.start_demo()', 'execute')
     or not has_function_privilege('authenticated', 'public.start_demo()', 'execute') then
    raise exception 'TEST FAILED: S11 grants'; end if;
  passed := passed + 1;

  raise exception 'DEMO START TESTS PASSED (%/11)', passed;
end $t$;
