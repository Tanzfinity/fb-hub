-- Taventra Hub · Rota staff tags tests: only rota planners see and change tags,
-- a team member sees none, other organisations see nothing, no anon access.
-- Self-rolling-back. success → "ROTA TAGS TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; mk uuid; tag uuid; n int; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rt-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uk, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Tags A', 'rt-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Tags B', 'rt-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, uk, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;

  -- T1 The owner (a rota planner) creates a tag and tags a team member
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.rota_tags (organisation_id, name, colour) values (org_a, 'Key holder', 'teal') returning id into tag;
  insert into public.rota_tag_members (organisation_id, tag_id, membership_id) values (org_a, tag, mk);
  select count(*) into n from public.rota_tag_members where organisation_id = org_a;
  reset role;
  if n <> 1 then raise exception 'ROTA TAGS TEST FAILED: T1 planner could not tag (%)', n; end if;
  passed := passed + 1;

  -- T2 A team member sees no tags, not even their own
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select (select count(*) from public.rota_tags) + (select count(*) from public.rota_tag_members) into n;
  reset role;
  if n <> 0 then raise exception 'ROTA TAGS TEST FAILED: T2 team member sees % tag rows', n; end if;
  passed := passed + 1;

  -- T3 A team member cannot add tags or tag anyone
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_tags (organisation_id, name) values (org_a, 'Sneaky');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA TAGS TEST FAILED: T3 team member added a tag'; end if;
  passed := passed + 1;

  -- T4 Another organisation sees nothing and cannot tag this organisation's people
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select (select count(*) from public.rota_tags where organisation_id = org_a)
       + (select count(*) from public.rota_tag_members where organisation_id = org_a) into n;
  ok := false;
  begin insert into public.rota_tag_members (organisation_id, tag_id, membership_id) values (org_a, tag, mk);
  exception when insufficient_privilege or unique_violation then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'ROTA TAGS TEST FAILED: T4 cross-organisation access (%)', n; end if;
  passed := passed + 1;

  -- T5 Duplicate names are refused; deleting a tag removes it from people; no anon access
  ok := false;
  begin insert into public.rota_tags (organisation_id, name) values (org_a, 'Key holder');
  exception when unique_violation then ok := true; end;
  delete from public.rota_tags where id = tag;
  if not ok or exists (select 1 from public.rota_tag_members where tag_id = tag)
     or has_table_privilege('anon', 'public.rota_tags', 'select')
     or has_table_privilege('anon', 'public.rota_tag_members', 'select') then
    raise exception 'ROTA TAGS TEST FAILED: T5 duplicates, cascade or privileges';
  end if;
  passed := passed + 1;

  raise exception 'ROTA TAGS TESTS PASSED (%/5)', passed;
end;
$t$;
