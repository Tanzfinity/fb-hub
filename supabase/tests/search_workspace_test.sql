-- Taventra Hub · search_workspace (Phase A2, 17/12/2026)
-- One call that searches the records a person can already see. Self-rolling-back.
-- success → "SEARCH WORKSPACE TESTS PASSED (7/7)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc_a uuid; loc_b uuid; n int; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sw-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ub, ut]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- Two businesses, each with every module granted and switched on (fixture only)
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('SW Org A', 'sw-a-' || sfx, '{hotel}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('SW Org B', 'sw-b-' || sfx, '{hotel}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, key from public.modules, unnest(array[org_a, org_b]) o where status = 'available'
  on conflict do nothing;
  select id into loc_a from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ut, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc_a from public.memberships m where m.organisation_id = org_a and m.user_id = ut;

  -- Records (written as the database owner; the searches below run as each person)
  insert into public.tasks (organisation_id, location_id, title) values
    (org_a, loc_a, 'Zqx clean the cellar'), (org_b, loc_b, 'Zqx other business task'),
    (org_a, loc_a, 'Zqy 50% off board'), (org_a, loc_a, 'Zqy 500 off board'),
    (org_a, loc_a, 'Zqy a_b label'), (org_a, loc_a, 'Zqy axb label');
  insert into public.st_items (organisation_id, location_id, name) values (org_a, loc_a, 'Zqx flour');
  insert into public.incident_reports (organisation_id, location_id, kind, title, reported_by)
  values (org_a, loc_a, 'maintenance', 'Zqx tap leaking', ua);

  -- S1 the owner finds their own business's records, each with its kind
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.search_workspace(org_a, 'zqx')
  where (kind, title) in (('tasks', 'Zqx clean the cellar'), ('stock_items', 'Zqx flour'), ('issues', 'Zqx tap leaking'));
  if n <> 3 then raise exception 'SEARCH WORKSPACE TEST FAILED: S1 owner found % of 3', n; end if;
  passed := passed + 1;

  -- S2 another business's records never appear, whichever business is asked for
  select count(*) into n from public.search_workspace(org_a, 'zqx') where title = 'Zqx other business task';
  if n <> 0 then raise exception 'SEARCH WORKSPACE TEST FAILED: S2 saw another business'; end if;
  select count(*) into n from public.search_workspace(org_b, 'zqx');
  if n <> 0 then raise exception 'SEARCH WORKSPACE TEST FAILED: S2 searched a business they are not in (% rows)', n; end if;
  passed := passed + 1;

  -- S3 a team member does not see what RLS hides from them (an issue someone else reported)
  reset role;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.search_workspace(org_a, 'zqx') where kind = 'issues';
  if n <> 0 then raise exception 'SEARCH WORKSPACE TEST FAILED: S3 team member saw a hidden issue'; end if;
  passed := passed + 1;

  -- S4 anonymous visitors cannot run it
  reset role;
  if has_function_privilege('anon', 'public.search_workspace(uuid, text)', 'execute') then
    raise exception 'SEARCH WORKSPACE TEST FAILED: S4 anon can execute';
  end if;
  passed := passed + 1;

  -- S5 a switched-off module returns nothing from that module
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'stock';
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.search_workspace(org_a, 'zqx') where kind = 'stock_items';
  if n <> 0 then raise exception 'SEARCH WORKSPACE TEST FAILED: S5 stock off but % rows', n; end if;
  passed := passed + 1;

  -- S6 % and _ are plain text
  select count(*) into n from public.search_workspace(org_a, '50%');
  if n <> 1 then raise exception 'SEARCH WORKSPACE TEST FAILED: S6 "50%%" matched % rows', n; end if;
  select count(*) into n from public.search_workspace(org_a, 'a_b');
  if n <> 1 then raise exception 'SEARCH WORKSPACE TEST FAILED: S6 "a_b" matched % rows', n; end if;
  passed := passed + 1;

  -- S7 fewer than two characters finds nothing; at most six rows per kind
  select count(*) into n from public.search_workspace(org_a, 'z');
  if n <> 0 then raise exception 'SEARCH WORKSPACE TEST FAILED: S7 one letter matched % rows', n; end if;
  select max(c) into n from (select count(*) c from public.search_workspace(org_a, 'zq') group by kind) x;
  if n > 6 then raise exception 'SEARCH WORKSPACE TEST FAILED: S7 % rows in one kind', n; end if;
  passed := passed + 1;

  raise exception 'SEARCH WORKSPACE TESTS PASSED (%/7)', passed;
end;
$t$;
