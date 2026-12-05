-- Taventra Hub · Phase 8B follow-up: the check on the public request-access form.
-- A signed challenge, solved in the browser (17 zero bits of SHA-256), at least 3 seconds
-- and at most 2 hours old, used once. Self-rolling-back.
-- success → "ACCESS CHALLENGE TESTS PASSED (9/9)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  j jsonb; v_ch text; v_sig text; v_sig2 text; v_sol bigint; v_old text; ok boolean; n int; passed int := 0;
  v_mail text := 'chal-' || sfx || '@example.test';
begin
  -- C1 Signed-out visitors get a signed challenge with the set difficulty
  set local role anon;
  j := public.access_challenge();
  reset role;
  if j->>'challenge' !~ '^v1\.[0-9]{10}\.[0-9a-f]{32}$' or (j->>'bits')::int <> 17
     or j->>'signature' <> private.access_challenge_sign(j->>'challenge') then
    raise exception 'ACCESS CHALLENGE TEST FAILED: C1 challenge %', j;
  end if;
  passed := passed + 1;

  -- C2 Signed-out visitors cannot read the key or call the private helpers
  set local role anon;
  ok := false;
  begin perform private.access_challenge_sign('x'); exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin perform 1 from private.access_challenge_key; exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'ACCESS CHALLENGE TEST FAILED: C2 private helpers reachable'; end if;
  passed := passed + 1;

  -- C3 The old version without a challenge no longer exists
  if to_regprocedure('public.request_access(text, text, text, text, text)') is not null then
    raise exception 'ACCESS CHALLENGE TEST FAILED: C3 old request_access still there';
  end if;
  passed := passed + 1;

  -- A challenge from 10 seconds ago, solved here
  v_ch := 'v1.' || (floor(extract(epoch from now())) - 10)::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex');
  v_sig := private.access_challenge_sign(v_ch);
  v_sol := 0;
  while not private.access_challenge_solved(v_ch, v_sol::text, 17) loop v_sol := v_sol + 1; end loop;

  -- C4 A wrong signature is refused
  set local role anon;
  ok := false;
  begin perform public.request_access('Inn', 'Pat Tester', v_mail, null, null, v_ch, repeat('0', 64), v_sol::text);
  exception when invalid_parameter_value then ok := true; end;
  reset role;
  if not ok then raise exception 'ACCESS CHALLENGE TEST FAILED: C4 wrong signature accepted'; end if;
  passed := passed + 1;

  -- C5 A wrong answer is refused
  set local role anon;
  ok := false;
  begin perform public.request_access('Inn', 'Pat Tester', v_mail, null, null, v_ch, v_sig, (v_sol + 1)::text);
  exception when invalid_parameter_value then ok := true; end;
  reset role;
  if not ok and private.access_challenge_solved(v_ch, (v_sol + 1)::text, 17) then ok := true; end if;
  if not ok then raise exception 'ACCESS CHALLENGE TEST FAILED: C5 wrong answer accepted'; end if;
  passed := passed + 1;

  -- C6 A challenge sent straight away (under 3 seconds) is refused, even if solved
  v_old := 'v1.' || floor(extract(epoch from now()))::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex');
  n := 0;
  while not private.access_challenge_solved(v_old, n::text, 17) loop n := n + 1; end loop;
  v_sig2 := private.access_challenge_sign(v_old);
  set local role anon;
  ok := false;
  begin perform public.request_access('Inn', 'Pat Tester', v_mail, null, null, v_old, v_sig2, n::text);
  exception when invalid_parameter_value then ok := true; end;
  reset role;
  if not ok then raise exception 'ACCESS CHALLENGE TEST FAILED: C6 instant send accepted'; end if;
  passed := passed + 1;

  -- C7 The right answer is accepted once and records the request
  set local role anon;
  perform public.request_access('Chal Inn', 'Pat Tester', v_mail, null, 'Hello', v_ch, v_sig, v_sol::text);
  reset role;
  select count(*) into n from public.access_requests where email = v_mail::extensions.citext;
  if n <> 1 then raise exception 'ACCESS CHALLENGE TEST FAILED: C7 request not recorded (%)', n; end if;
  passed := passed + 1;

  -- C8 The same challenge cannot be used again
  set local role anon;
  ok := false;
  begin perform public.request_access('Chal Inn 2', 'Pat Tester', 'other-' || v_mail, null, null, v_ch, v_sig, v_sol::text);
  exception when invalid_parameter_value then ok := true; end;
  reset role;
  if not ok then raise exception 'ACCESS CHALLENGE TEST FAILED: C8 challenge used twice'; end if;
  passed := passed + 1;

  -- C9 A challenge over 2 hours old is refused
  v_old := 'v1.' || (floor(extract(epoch from now())) - 3 * 3600)::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex');
  n := 0;
  while not private.access_challenge_solved(v_old, n::text, 17) loop n := n + 1; end loop;
  v_sig2 := private.access_challenge_sign(v_old);
  set local role anon;
  ok := false;
  begin perform public.request_access('Inn', 'Pat Tester', 'old-' || v_mail, null, null, v_old, v_sig2, n::text);
  exception when invalid_parameter_value then ok := true; end;
  reset role;
  if not ok then raise exception 'ACCESS CHALLENGE TEST FAILED: C9 expired challenge accepted'; end if;
  passed := passed + 1;

  raise exception 'ACCESS CHALLENGE TESTS PASSED (%/9)', passed;
end;
$t$;
