-- Taventra Hub · The notice of a new briefing is plain words: the marks of bold, headings and lists are left out.
-- Self-rolling-back. success → "BRIEFING NOTICE WORDS TESTS PASSED (5/5)". Local harness and CI.
do $t$
declare
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; other uuid; b uuid; got text; n int; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'bn-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org from public.create_organisation('Briefing A', 'bn-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into other from public.create_organisation('Briefing B', 'bn-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org, other]) o where status = 'available' on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, key from public.modules cross join unnest(array[org, other]) o where status = 'available' on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id, status)
  select org, us, r.id, 'active' from public.roles r where r.organisation_id = org and r.key = 'team_member';

  -- B1 The marks are left out and the lines are kept
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.briefings (organisation_id, briefing_date, title, body, published_by) values (org, current_date, 'Today',
    E'## Service\n**Covers:** 60 for lunch, 140 tonight.\n\n- Show-round at 15:00\n* Use the **reach-in** fridge\n1. Count the till', uo)
  returning id into b;
  select body into got from public.notifications where organisation_id = org and recipient_id = us and link like '%/briefings/' || b;
  if got is distinct from E'Service\nCovers: 60 for lunch, 140 tonight.\n\nShow-round at 15:00\nUse the reach-in fridge\n1. Count the till' then
    raise exception 'BRIEFING NOTICE WORDS TEST FAILED: B1 %', got;
  end if;
  passed := passed + 1;

  -- B2 Signs that are not marks stay: a sum, a range, a minus, a single star
  insert into public.briefings (organisation_id, briefing_date, title, body, published_by)
  values (org, current_date, 'Signs', E'2 * 3 tables, 15:00-17:00, freezer at -18, #1 table\n-18 is right', uo) returning id into b;
  select body into got from public.notifications where organisation_id = org and recipient_id = us and link like '%/briefings/' || b;
  if got is distinct from E'2 * 3 tables, 15:00-17:00, freezer at -18, #1 table\n-18 is right' then
    raise exception 'BRIEFING NOTICE WORDS TEST FAILED: B2 %', got;
  end if;
  passed := passed + 1;

  -- B3 A long briefing is cut after the marks are gone, so none is left half open
  insert into public.briefings (organisation_id, briefing_date, title, body, published_by)
  values (org, current_date, 'Long', repeat('x', 290) || ' **bold words here**', uo) returning id into b;
  select body into got from public.notifications where organisation_id = org and recipient_id = us and link like '%/briefings/' || b;
  if char_length(got) <> 300 or got like '%*%' then raise exception 'BRIEFING NOTICE WORDS TEST FAILED: B3 %', got; end if;
  passed := passed + 1;

  -- B4 The briefing itself keeps its marks, and the other business hears nothing
  select count(*) into n from public.briefings where organisation_id = org and body like '%**%';
  if n <> 2 then raise exception 'BRIEFING NOTICE WORDS TEST FAILED: B4 briefings %', n; end if;
  select count(*) into n from public.notifications where organisation_id = other or recipient_id = ux;
  if n <> 0 then raise exception 'BRIEFING NOTICE WORDS TEST FAILED: B4 other business %', n; end if;
  passed := passed + 1;

  -- B5 The helper is for the database only
  if has_function_privilege('anon', 'private.plain_words(text)', 'execute')
     or has_function_privilege('authenticated', 'private.plain_words(text)', 'execute') then
    raise exception 'BRIEFING NOTICE WORDS TEST FAILED: B5 grants';
  end if;
  passed := passed + 1;

  raise exception 'BRIEFING NOTICE WORDS TESTS PASSED (%/5)', passed;
end $t$;
