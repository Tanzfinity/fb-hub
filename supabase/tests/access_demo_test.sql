-- F&B Hub · Access-by-approval and demo sandbox tests (02/12/2026)
-- Self-rolling-back. success → "ACCESS/DEMO TESTS PASSED". Development database only.
do $t$
declare
  anon_u uuid := gen_random_uuid(); plain uuid := gen_random_uuid(); granted uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text),1,8); v_slug text; v_slug2 text; v_demo text; n int; ok boolean; r record; res text := '';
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

  -- D3 Anonymous visitors only get their own seeded demo; it cannot invite or see others
  perform set_config('request.jwt.claims', json_build_object('sub', anon_u, 'role','authenticated','is_anonymous',true)::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.create_organisation('Sneaky', 'sneaky-'||sfx, '{restaurant}', 'Site'); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'TEST FAILED: D3 anonymous created org'; end if;
  v_slug := public.start_demo();
  v_slug2 := public.start_demo();
  if v_slug <> v_slug2 then raise exception 'TEST FAILED: D3 second demo created'; end if;
  select into r
    (select count(*) from public.locations l join public.organisations o on o.id=l.organisation_id where o.slug=v_slug) locs,
    (select count(*) from public.checklist_templates t join public.organisations o on o.id=t.organisation_id where o.slug=v_slug) tpls,
    (select count(*) from public.corrective_actions c join public.organisations o on o.id=c.organisation_id where o.slug=v_slug) cas,
    (select count(*) from public.tasks t join public.organisations o on o.id=t.organisation_id where o.slug=v_slug) tasks,
    (select count(*) from public.sop_documents d join public.organisations o on o.id=d.organisation_id where o.slug=v_slug) sops,
    (select count(*) from public.handover_items i join public.organisations o on o.id=i.organisation_id where o.slug=v_slug) items,
    (select count(*) from public.incident_reports i join public.organisations o on o.id=i.organisation_id where o.slug=v_slug) issues,
    (select count(*) from public.briefings b join public.organisations o on o.id=b.organisation_id where o.slug=v_slug) briefs,
    (select count(*) from public.action_items((select o.id from public.organisations o where o.slug = v_slug))) actions,
    (select count(*) from public.pms_connections c join public.organisations o on o.id=c.organisation_id where o.slug=v_slug and c.mode='practice') pms_conns,
    (select count(*) from public.pms_daily_figures f join public.organisations o on o.id=f.organisation_id where o.slug=v_slug and f.source='practice') pms_days,
    (select o.is_demo from public.organisations o where o.slug = v_slug) demo;
  if not r.demo or r.locs <> 2 or r.tpls <> 3 or r.cas <> 1 or r.tasks <> 4 or r.sops <> 2 or r.items <> 3 or r.issues <> 2 or r.briefs <> 1 or r.actions < 3
     or r.pms_conns <> 1 or r.pms_days <> 14 then
    raise exception 'TEST FAILED: D3 seed %', row_to_json(r); end if;
  ok := false;
  begin
    insert into public.invitations (organisation_id, email, role_id, token_hash)
    select o.id, 'x@example.test', (select ro.id from public.roles ro where ro.organisation_id=o.id and ro.key='team_member'), md5('x')
    from public.organisations o where o.slug = v_slug;
  exception when raise_exception or insufficient_privilege then ok := true; end;
  if not ok then raise exception 'TEST FAILED: D3 demo invitation allowed'; end if;
  select count(*) into n from public.organisations o where o.slug = 'granted-'||sfx;
  if n <> 0 then raise exception 'TEST FAILED: D3 demo sees other org'; end if;
  reset role;
  res := res || 'D3 ok ' || row_to_json(r)::text;

  raise exception 'ACCESS/DEMO TESTS PASSED: %', res;
end $t$;
