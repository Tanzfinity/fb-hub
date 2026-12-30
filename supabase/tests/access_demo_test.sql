-- F&B Hub · Access-by-approval and demo sandbox tests (02/12/2026)
-- Self-rolling-back. success → "ACCESS/DEMO TESTS PASSED". Development database only.
do $t$
declare
  anon_u uuid := gen_random_uuid(); plain uuid := gen_random_uuid(); granted uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text),1,8); v_demo text; n int; ok boolean; res text := '';
  v_ch text; v_sig text; v_sol bigint;
begin
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at) values
   (anon_u, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', null, true, now(), now()),
   (plain, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', 'plain-'||sfx||'@example.test', false, now(), now()),
   (granted, '00000000-0000-0000-0000-000000000000','authenticated','authenticated', 'granted-'||sfx||'@example.test', false, now(), now());
  insert into public.access_grants (email) values ('granted-'||sfx||'@example.test');

  -- D1 Without access you cannot create a workspace or read requests; anyone can ask for access
  perform set_config('request.jwt.claims', json_build_object('sub', plain, 'role','authenticated')::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.create_organisation('No Access', 'noacc-'||sfx, '{restaurant}', 'Site'); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TEST FAILED: D1 ungated org creation'; end if;
  select count(*) into n from public.access_requests;
  if n <> 0 then raise exception 'TEST FAILED: D1 non-admin reads requests'; end if;
  reset role;
  -- A solved challenge from 10 seconds ago (see access_challenge_test.sql)
  v_ch := 'v1.' || (floor(extract(epoch from now())) - 10)::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex');
  v_sig := private.access_challenge_sign(v_ch);
  v_sol := 0;
  while not private.access_challenge_solved(v_ch, v_sol::text, private.access_challenge_bits()) loop v_sol := v_sol + 1; end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', plain, 'role','authenticated')::text, true);
  set local role authenticated;
  perform public.request_access('The Test Inn', 'Pat Tester', 'pat-'||sfx||'@example.test', null, 'Hello', v_ch, v_sig, v_sol::text);
  reset role;
  res := res || 'D1 ok; ';

  -- D2 With a grant you can, and the workspace is not a demo
  perform set_config('request.jwt.claims', json_build_object('sub', granted, 'role','authenticated')::text, true);
  set local role authenticated;
  perform public.create_organisation('Granted Inn', 'granted-'||sfx, '{restaurant}', 'Site');
  select o.is_demo::text into v_demo from public.organisations o where o.slug = 'granted-'||sfx;
  if v_demo <> 'false' then raise exception 'TEST FAILED: D2 org marked demo'; end if;
  reset role;
  res := res || 'D2 ok; ';

  -- D3 Visitors make no business, and no demo either (owner decision of 30/12/2026): the start is gone
  perform set_config('request.jwt.claims', json_build_object('sub', anon_u, 'role','authenticated','is_anonymous',true)::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.create_organisation('Sneaky', 'sneaky-'||sfx, '{restaurant}', 'Site'); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TEST FAILED: D3 anonymous created org'; end if;
  select count(*) into n from public.organisations;
  if n <> 0 then raise exception 'TEST FAILED: D3 a visitor sees % businesses', n; end if;
  reset role;
  if to_regprocedure('public.start_demo()') is not null then raise exception 'TEST FAILED: D3 start_demo is still there'; end if;
  res := res || 'D3 ok';

  raise exception 'ACCESS/DEMO TESTS PASSED: %', res;
end $t$;
