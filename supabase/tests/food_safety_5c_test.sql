-- F&B Hub · Phase 5c tests: entries made offline (device time), photo evidence on food
-- safety records, countersigning completed checklists, and how long food safety records
-- are kept (retention and deletion).
-- Self-rolling-back. success → "FOOD SAFETY 5C TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner; um: manager at site A; us: team member at site A; ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; mm uuid; ms uuid;
  fridge uuid; task uuid; log1 uuid; log_old uuid; tpl uuid; ver uuid; it uuid; run_s uuid; run_m uuid;
  photo text; photo_old text; today date; tz text; n int; ok boolean; passed int := 0; rec record; j jsonb;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fs5c-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('FS5C Org A', 'fs5c-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('FS5C Org B', 'fs5c-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mm, loc), (org_a, ms, loc);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o, unnest(array['food_safety', 'daily_operations']) m on conflict do nothing;
  today := private.org_today(org_a);
  select coalesce(timezone, 'Europe/London') into tz from public.organisations where id = org_a;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org_a, loc, 'Fridge 1', 'fridge', 5)
  returning id into fridge;
  -- A daily cleaning task that started three days ago (trusted insert).
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency, starts_on)
  values (org_a, loc, 'Clean the slicer', 'daily', today - 3) returning id into task;

  -- G1 A reading made offline keeps the device time; too old or in the future is refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, recorded_at, client_id)
  values (org_a, fridge, 3.2, now() - interval '2 hours', gen_random_uuid()) returning id into log1;
  ok := false;
  begin insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, recorded_at)
        values (org_a, fridge, 3.2, now() - interval '4 days');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G1 4-day-old reading accepted'; end if;
  ok := false;
  begin insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, recorded_at)
        values (org_a, fridge, 3.2, now() + interval '1 hour');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G1 future reading accepted'; end if;
  reset role;
  select * into rec from public.fs_temperature_logs where id = log1;
  if abs(extract(epoch from (rec.recorded_at - (now() - interval '2 hours')))) > 5 or rec.recorded_by <> us then
    raise exception 'FOOD SAFETY 5C TEST FAILED: G1 device time or person not kept';
  end if;
  passed := passed + 1;

  -- G2 A sign-off made yesterday on the device counts as on time; one made now for an
  --    earlier day is late and needs a note
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start, signed_at)
  values (org_a, task, today - 1, ((today - 1) + time '21:00') at time zone tz);
  ok := false;
  begin insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start) values (org_a, task, today - 2);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G2 late sign-off without a note'; end if;
  reset role;
  select * into rec from public.fs_cleaning_signoffs where task_id = task and period_start = today - 1;
  if rec.late or rec.signed_by <> us then
    raise exception 'FOOD SAFETY 5C TEST FAILED: G2 offline sign-off marked late or wrong person';
  end if;
  passed := passed + 1;

  -- G3 Photos: only from the recorder's own folder in this organisation
  photo := org_a::text || '/' || us::text || '/' || gen_random_uuid()::text || '.jpg';
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, photo_path)
  values (org_a, fridge, 3.9, photo);
  ok := false;
  begin insert into public.fs_deliveries (organisation_id, location_id, supplier_name, outcome, photo_path)
        values (org_a, loc, 'Supplier', 'accepted', org_a::text || '/' || um::text || '/' || gen_random_uuid()::text || '.jpg');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G3 photo from another person''s folder'; end if;
  ok := false;
  begin insert into public.fs_cleaning_signoffs (organisation_id, task_id, photo_path)
        values (org_a, task, org_b::text || '/' || us::text || '/' || gen_random_uuid()::text || '.jpg');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G3 photo from another organisation'; end if;
  reset role;
  passed := passed + 1;

  -- G4 Photo storage: upload only into your own folder; viewing follows the record
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into storage.objects (bucket_id, name, owner_id) values ('food-safety-photos', photo, us::text);
  ok := false;
  begin insert into storage.objects (bucket_id, name, owner_id)
        values ('food-safety-photos', org_a::text || '/' || um::text || '/x.jpg', us::text);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G4 uploaded into another folder'; end if;
  select count(*) into n from storage.objects where bucket_id = 'food-safety-photos' and name = photo;
  reset role;
  if n <> 1 then raise exception 'FOOD SAFETY 5C TEST FAILED: G4 recorder cannot see the photo'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'food-safety-photos' and name = photo;
  reset role;
  if n <> 0 then raise exception 'FOOD SAFETY 5C TEST FAILED: G4 another organisation sees the photo'; end if;
  passed := passed + 1;

  -- G5 Countersigning: only a completed checklist, only by a checklist manager, never your own
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select public.save_checklist_template(org_a, null, loc, 'Fridge check', null, 'food_safety', 'daily',
    '{1,2,3,4,5,6,7}', null, '[{"kind":"temperature","label":"Fridge","min":"0","max":"5","unit":"°C"}]'::jsonb) into tpl;
  select current_version_id into ver from public.checklist_templates where id = tpl;
  select id into it from public.checklist_items where version_id = ver;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (org_a, loc, tpl, ver, today) returning id into run_m;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number)
  values (gen_random_uuid(), org_a, run_m, it, 3);
  update public.checklist_runs set status = 'completed' where id = run_m;
  ok := false;
  begin insert into public.checklist_verifications (organisation_id, run_id) values (org_a, run_m);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G5 manager countersigned own checklist'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (org_a, loc, tpl, ver, today - 1) returning id into run_s;
  ok := false;
  -- Refused by the trigger (not completed) or the security rule (not a manager), whichever runs first.
  begin insert into public.checklist_verifications (organisation_id, run_id) values (org_a, run_s);
  exception when insufficient_privilege or raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G5 team member countersigned'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin insert into public.checklist_verifications (organisation_id, run_id) values (org_a, run_s);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G5 unfinished checklist countersigned'; end if;
  reset role;
  passed := passed + 1;

  -- G6 An out-of-range checklist waits in the Action Centre until a manager countersigns it,
  --    once; the countersignature cannot be changed or removed
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number)
  values (gen_random_uuid(), org_a, run_s, it, 8);
  update public.checklist_runs set status = 'completed' where id = run_s;
  select count(*) into n from public.action_items(org_a) where kind = 'checklist_countersign';
  reset role;
  if n <> 0 then raise exception 'FOOD SAFETY 5C TEST FAILED: G6 team member asked to countersign'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'checklist_countersign' and ref_id = run_s;
  if n <> 1 then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G6 not in the manager''s Action Centre'; end if;
  insert into public.checklist_verifications (organisation_id, run_id, note) values (org_a, run_s, 'Fridge serviced');
  select count(*) into n from public.action_items(org_a) where kind = 'checklist_countersign';
  if n <> 0 then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G6 still waiting after countersigning'; end if;
  ok := false;
  begin insert into public.checklist_verifications (organisation_id, run_id) values (org_a, run_s);
  exception when unique_violation then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G6 countersigned twice'; end if;
  ok := false;
  begin update public.checklist_verifications set note = 'Changed' where run_id = run_s;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G6 countersignature changed'; end if;
  ok := false;
  begin delete from public.checklist_verifications where run_id = run_s;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G6 countersignature removed'; end if;
  reset role;
  select count(*) into n from public.checklist_verifications where run_id = run_s and verified_by = um and location_id = loc;
  if n <> 1 then raise exception 'FOOD SAFETY 5C TEST FAILED: G6 countersignature not recorded as the manager'; end if;
  passed := passed + 1;

  -- G7 Retention: only owners set it (12 to 120 months) and only owners delete
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.organisations set food_safety_retention_months = 12 where id = org_a;
  get diagnostics n = row_count;
  ok := false;
  begin perform public.fs_purge_expired(org_a, false);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'FOOD SAFETY 5C TEST FAILED: G7 manager set retention or deleted records'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.fs_purge_expired(org_a, false);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G7 deleted with no retention chosen'; end if;
  ok := false;
  begin update public.organisations set food_safety_retention_months = 6 where id = org_a;
  exception when check_violation then ok := true; end;
  if not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G7 kept for less than 12 months'; end if;
  update public.organisations set food_safety_retention_months = 12 where id = org_a;
  reset role;
  passed := passed + 1;

  -- G8 Deleting expired records: a dry run only counts; the real run deletes what is older,
  --    keeps the rest, returns photo paths and writes the audit log
  photo_old := org_a::text || '/' || us::text || '/' || gen_random_uuid()::text || '.jpg';
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, photo_path)
  values (org_a, fridge, 2.0, photo_old) returning id into log_old;
  insert into storage.objects (bucket_id, name, owner_id) values ('food-safety-photos', photo_old, us::text);
  reset role;
  update public.fs_temperature_logs set recorded_at = now() - interval '13 months' where id = log_old;   -- trusted back-date
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  -- Evidence for a record that still exists cannot be deleted.
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'food-safety-photos' and name = photo_old;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G8 photo of a live record deleted'; end if;
  j := public.fs_purge_expired(org_a);
  if (j ->> 'temperatures')::int <> 1 or exists (select 1 from public.fs_temperature_logs where id = log_old) is false then
    reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G8 dry run wrong (%)', j;
  end if;
  j := public.fs_purge_expired(org_a, false);
  if (j ->> 'temperatures')::int <> 1 or j -> 'photos' <> to_jsonb(array[photo_old]) then
    reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G8 purge result wrong (%)', j;
  end if;
  delete from storage.objects where bucket_id = 'food-safety-photos' and name = photo_old;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'FOOD SAFETY 5C TEST FAILED: G8 photo of a deleted record not removable'; end if;
  if exists (select 1 from public.fs_temperature_logs where id = log_old)
     or not exists (select 1 from public.fs_temperature_logs where id = log1)
     or not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'food_safety_retention'
                    and actor_id = uo and (changes ->> 'temperatures')::int = 1) then
    raise exception 'FOOD SAFETY 5C TEST FAILED: G8 wrong records deleted or not audited';
  end if;
  passed := passed + 1;

  -- G9 Another organisation sees no countersignatures and cannot delete A's records
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.checklist_verifications where organisation_id = org_a;
  ok := false;
  begin perform public.fs_purge_expired(org_a, false);
  exception when insufficient_privilege then ok := true; end;
  if n <> 0 or not ok then reset role; raise exception 'FOOD SAFETY 5C TEST FAILED: G9 B reached A''s records'; end if;
  ok := false;
  begin insert into public.checklist_verifications (organisation_id, run_id) values (org_a, run_m);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'FOOD SAFETY 5C TEST FAILED: G9 B countersigned A''s checklist'; end if;
  passed := passed + 1;

  raise exception 'FOOD SAFETY 5C TESTS PASSED: % of 9 checks (all changes rolled back)', passed;
end;
$t$;
