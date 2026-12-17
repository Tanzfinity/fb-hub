-- Taventra Hub · Getting started progress (Phase A5, 17/12/2026): one call, one boolean per
-- step, read as the caller (RLS), isolation, anon nothing.
-- Self-rolling-back. success → "SETUP PROGRESS TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid;
  p jsonb; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  keys text[] := array['locations', 'team', 'daily_operations', 'rota', 'food_safety', 'stock', 'events',
                       'tasks', 'sop_library', 'maintenance', 'audits', 'handovers', 'allergens'];
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'setp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Setup A', 'setp-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Setup B', 'setp-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['daily_operations', 'stock']) m on conflict do nothing;

  -- S1 A new business: every step is there; only the first site is done
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  p := public.setup_progress(org_a);
  reset role;
  if not (p ?& keys) or (select count(*) from jsonb_object_keys(p)) <> array_length(keys, 1) then
    raise exception 'SETUP PROGRESS TEST FAILED: S1 wrong keys %', p;
  end if;
  if p <> (select jsonb_object_agg(k, k = 'locations') from unnest(keys) k) then
    raise exception 'SETUP PROGRESS TEST FAILED: S1 new business %', p;
  end if;
  passed := passed + 1;

  -- S2 First checklist, first stock item and an invitation tick their steps
  insert into public.checklist_templates (organisation_id, name) values (org_a, 'Opening checks');
  insert into public.st_items (organisation_id, location_id, name) values (org_a, loc, 'Coffee beans');
  insert into public.invitations (organisation_id, email, role_id, token_hash)
  select org_a, 'setp-new-' || sfx || '@example.test', r.id, md5(sfx) || md5(sfx || 'x') from public.roles r
  where r.organisation_id = org_a and r.key = 'team_member';
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  p := public.setup_progress(org_a);
  reset role;
  if not ((p ->> 'daily_operations')::boolean and (p ->> 'stock')::boolean and (p ->> 'team')::boolean)
     or (p ->> 'events')::boolean then
    raise exception 'SETUP PROGRESS TEST FAILED: S2 steps not ticked %', p;
  end if;
  passed := passed + 1;

  -- S3 Someone from another business learns nothing
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  p := public.setup_progress(org_a);
  reset role;
  if exists (select 1 from jsonb_each(p) where value = 'true'::jsonb) then
    raise exception 'SETUP PROGRESS TEST FAILED: S3 cross-tenant progress visible %', p;
  end if;
  passed := passed + 1;

  -- S4 It runs as the caller (SECURITY INVOKER) with a fixed search path
  if exists (select 1 from pg_proc where oid = 'public.setup_progress(uuid)'::regprocedure
             and (prosecdef or not coalesce(proconfig, '{}') @> array['search_path=""'])) then
    raise exception 'SETUP PROGRESS TEST FAILED: S4 not invoker or search path not fixed';
  end if;
  passed := passed + 1;

  -- S5 Anon cannot call it
  set local role anon;
  ok := false;
  begin p := public.setup_progress(org_a);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'SETUP PROGRESS TEST FAILED: S5 anon could call it'; end if;
  passed := passed + 1;

  -- S6 Rota: a draft shift does not count; any published shift does, even without a
  -- publish record (businesses filled in by import or the demo builder have none)
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'rota') on conflict do nothing;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org_a, loc, null, now() + interval '1 day', now() + interval '1 day 4 hours');
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  p := public.setup_progress(org_a);
  reset role;
  if (p ->> 'rota')::boolean then
    raise exception 'SETUP PROGRESS TEST FAILED: S6 draft shift counted as a published rota';
  end if;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org_a, loc, null, now() + interval '2 days', now() + interval '2 days 4 hours');
  -- new shifts always start as drafts; publish this one directly, with no publish record
  update public.shifts set status = 'published', published_at = now()
  where organisation_id = org_a and starts_at > now() + interval '36 hours';
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  p := public.setup_progress(org_a);
  reset role;
  if not (p ->> 'rota')::boolean then
    raise exception 'SETUP PROGRESS TEST FAILED: S6 published shift did not tick the rota step';
  end if;
  passed := passed + 1;

  raise exception 'SETUP PROGRESS TESTS PASSED (%/6)', passed;
end
$t$;
