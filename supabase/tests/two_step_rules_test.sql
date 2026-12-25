-- Taventra Hub · Two-step sign-in rules: finish the code before anything else (25/12/2026).
-- Self-rolling-back. success → "TWO STEP RULES TESTS PASSED". Development database only.
do $t$
declare
  u_app uuid := gen_random_uuid(); u_plain uuid := gen_random_uuid(); u_adm uuid := gen_random_uuid();
  f_app uuid := gen_random_uuid(); f_adm uuid := gen_random_uuid(); f_new uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org2 uuid; r jsonb; n int; ok boolean; passed int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ts-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[u_app, u_plain, u_adm]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into private.platform_admins (user_id) values (u_adm);
  delete from private.app_settings where key = 'console_two_step_required';
  perform set_config('request.jwt.claims', json_build_object('sub', u_app, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select id into org from public.create_organisation('TS Bistro', 'ts-' || sfx, '{restaurant}', 'Main site');
  select id into org2 from public.create_organisation('TS Second', 'ts2-' || sfx, '{restaurant}', 'Main site');

  -- T1 Nobody without a finished app is held back (an app that was never finished does not count)
  if public.my_two_step_pending() or (public.workspace_context('ts-' || sfx) -> 'two_step_pending')::boolean then
    raise exception 'TWO STEP TEST FAILED: T1 held back without an app'; end if;
  reset role;
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
  values (f_app, u_app, 'totp', 'unverified', now(), now());
  set local role authenticated;
  if public.my_two_step_pending() then raise exception 'TWO STEP TEST FAILED: T1 unfinished app counted'; end if;
  passed := passed + 1;

  -- T2 Finishing the app tells the person, once in each of their businesses; other changes do not
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update auth.mfa_factors set status = 'verified', updated_at = now() where id = f_app;
  update auth.mfa_factors set status = 'verified', updated_at = now() where id = f_app;
  select count(*), count(distinct organisation_id) into n, passed from public.notifications
  where recipient_id = u_app and kind = 'security.two_step_on';
  if n <> 2 or passed <> 2 then raise exception 'TWO STEP TEST FAILED: T2 % notices in % businesses', n, passed; end if;
  passed := 2;

  -- T3 With a finished app, a password-only session is pending; a two-step session is not
  perform set_config('request.jwt.claims', json_build_object('sub', u_app, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  if not public.my_two_step_pending() or not (public.workspace_context('ts-' || sfx) -> 'two_step_pending')::boolean then
    raise exception 'TWO STEP TEST FAILED: T3 password-only session not pending'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_app, 'role', 'authenticated')::text, true);
  if not public.my_two_step_pending() then raise exception 'TWO STEP TEST FAILED: T3 no level claim treated as two-step'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_app, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if public.my_two_step_pending() or (public.workspace_context('ts-' || sfx) -> 'two_step_pending')::boolean then
    raise exception 'TWO STEP TEST FAILED: T3 two-step session still pending'; end if;
  passed := passed + 1;

  -- T4 Someone else's app does not hold a person back, and signed-out visitors cannot ask
  perform set_config('request.jwt.claims', json_build_object('sub', u_plain, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if public.my_two_step_pending() then raise exception 'TWO STEP TEST FAILED: T4 another person''s app counted'; end if;
  reset role;
  if has_function_privilege('anon', 'public.my_two_step_pending()', 'execute')
     or has_function_privilege('anon', 'public.console_two_step()', 'execute')
     or has_function_privilege('anon', 'private.two_step_pending()', 'execute') then
    raise exception 'TWO STEP TEST FAILED: T4 anon may call the checks'; end if;
  passed := passed + 1;

  -- T5 Console: an admin with no app still gets in, and is asked to set one up
  perform set_config('request.jwt.claims', json_build_object('sub', u_adm, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  if not public.am_platform_admin() or public.console_two_step() <> 'suggest' then
    raise exception 'TWO STEP TEST FAILED: T5 admin without an app: % %', public.am_platform_admin(), public.console_two_step(); end if;
  perform public.admin_overview();
  passed := passed + 1;

  -- T6 Console: an admin with an app needs the code, for the pages, the functions and the tables
  reset role;
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
  values (f_adm, u_adm, 'totp', 'verified', now(), now());
  set local role authenticated;
  if public.am_platform_admin() or public.console_two_step() <> 'verify' then raise exception 'TWO STEP TEST FAILED: T6 password-only admin accepted'; end if;
  ok := false;
  begin perform public.admin_set_suspension(org, true, 'test'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'TWO STEP TEST FAILED: T6 password-only admin suspended a business'; end if;
  select count(*) into n from public.access_grants;
  if n <> 0 then raise exception 'TWO STEP TEST FAILED: T6 password-only admin read access grants'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_adm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not public.am_platform_admin() or public.console_two_step() <> 'ok' then raise exception 'TWO STEP TEST FAILED: T6 two-step admin refused'; end if;
  perform public.admin_overview();
  passed := passed + 1;

  -- T7 The owner's switch makes it compulsory for the Console
  reset role;
  insert into private.app_settings (key, value) values ('console_two_step_required', 'on');
  delete from auth.mfa_factors where id = f_adm;
  perform set_config('request.jwt.claims', json_build_object('sub', u_adm, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  if public.am_platform_admin() or public.console_two_step() <> 'required' then raise exception 'TWO STEP TEST FAILED: T7 switch had no effect'; end if;
  passed := passed + 1;

  -- T8 Nobody else learns anything from the Console check
  perform set_config('request.jwt.claims', json_build_object('sub', u_plain, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if public.am_platform_admin() or public.console_two_step() is not null then raise exception 'TWO STEP TEST FAILED: T8 outsider got a Console answer'; end if;
  reset role;
  passed := passed + 1;

  -- T9 A failing notice never stops someone turning two-step sign-in on
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
  values (f_new, u_app, 'totp', 'unverified', now(), now());
  alter table public.notifications add constraint ts_break check (kind <> 'security.two_step_on') not valid;
  update auth.mfa_factors set status = 'verified' where id = f_new;
  if (select status::text from auth.mfa_factors where id = f_new) <> 'verified' then raise exception 'TWO STEP TEST FAILED: T9'; end if;
  passed := passed + 1;

  raise exception 'TWO STEP RULES TESTS PASSED: % of 9 checks (all changes rolled back)', passed;
end $t$;
