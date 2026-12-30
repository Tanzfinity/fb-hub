-- Taventra Hub · A new workspace doesn't start with the whole Library in My work (30/12/2026).
-- Self-rolling-back. success → "REG START TESTS PASSED (6/6)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  u uuid := gen_random_uuid(); org uuid; old uuid; fresh uuid; n int; n2 int; passed int := 0;
  c text := json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rst-' || sfx || '@example.test', now(), now(), now());
  insert into public.access_grants (email) values ('rst-' || sfx || '@example.test') on conflict do nothing;
  perform set_config('request.jwt.claims', c, true);
  set local role authenticated;
  select id into org from public.create_organisation('RST Org', 'rst-' || sfx, '{restaurant}', 'Site');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'regulatory_intelligence', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'regulatory_intelligence') on conflict do nothing;

  -- One was in the Library before the business joined, one was verified after.
  insert into public.reg_items (canonical_url, title, categories, in_library, status) values ('https://www.gov.uk/test-old-' || sfx, 'Old', '{employment}', true, 'verified') returning id into old;
  insert into public.reg_items (canonical_url, title, categories, in_library, status) values ('https://www.gov.uk/test-new-' || sfx, 'New', '{employment}', true, 'verified') returning id into fresh;
  insert into public.reg_item_versions (item_id, version_no, content_hash, change_kind) values (old, 1, 'a', 'new'), (fresh, 1, 'b', 'new');
  insert into public.reg_verifications (version_id, verifier, decision, created_at)
  select v.id, u, 'verified', now() + case when v.item_id = old then interval '-1 day' else interval '1 minute' end
  from public.reg_item_versions v where v.item_id in (old, fresh);

  perform set_config('request.jwt.claims', c, true);
  set local role authenticated;
  -- S1 Nothing decided yet: the starting Library is not work
  select count(*) into n from private.action_items_for(org, array['reg_assessment']) a where a.ref_id = old;
  if n <> 0 then raise exception 'REG START TEST FAILED: S1 the starting Library is in My work'; end if;
  passed := passed + 1;
  -- S2 What is verified after the business joined always is
  select count(*) into n from private.action_items_for(org, array['reg_assessment']) a where a.ref_id = fresh;
  if n <> 1 then raise exception 'REG START TEST FAILED: S2 a new regulation is missing'; end if;
  passed := passed + 1;
  -- S3 The same when every kind is asked for
  select count(*) filter (where a.ref_id = old), count(*) filter (where a.ref_id = fresh) into n, n2 from private.action_items_for(org, null) a;
  if n <> 0 or n2 <> 1 then raise exception 'REG START TEST FAILED: S3 % / %', n, n2; end if;
  passed := passed + 1;
  -- S4 The Library itself hides nothing
  select count(*) into n from public.reg_awaiting_assessment(org) where item_id = old;
  if n <> 1 then raise exception 'REG START TEST FAILED: S4 missing from the Library'; end if;
  passed := passed + 1;
  -- S5 One that somebody already gave to a colleague or put off stays
  reset role;
  insert into public.action_item_states (organisation_id, kind, ref_id, title, owner_id, updated_by) values (org, 'reg_assessment', old, 'Old', u, u);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org, array['reg_assessment']) a where a.ref_id = old;
  reset role;
  if n <> 1 then raise exception 'REG START TEST FAILED: S5 an assigned regulation is gone'; end if;
  delete from public.action_item_states where organisation_id = org;
  passed := passed + 1;
  -- S6 From the first decision, everything still to decide is listed
  insert into public.reg_assessments (organisation_id, item_id, status) values (org, fresh, 'implemented');
  set local role authenticated;
  select count(*) filter (where a.ref_id = old), count(*) filter (where a.ref_id = fresh) into n, n2 from private.action_items_for(org, array['reg_assessment']) a;
  reset role;
  if n <> 1 or n2 <> 0 then raise exception 'REG START TEST FAILED: S6 % / %', n, n2; end if;
  passed := passed + 1;
  raise exception 'REG START TESTS PASSED (%/6)', passed;
end
$t$;
