-- Taventra Hub · Saves from an out-of-date page: checklist and audit templates, procedures and HACCP drafts (code audit M6).
-- Self-rolling-back. success → "STALE DRAFTS TESTS PASSED (10/10)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  org uuid; org_b uuid; loc uuid; tpl uuid; atp uuid; doc uuid; ver uuid; hv uuid; plan uuid; n int; passed int := 0;
  s0 text; s1 text; v text; r_mgr uuid;
  days constant text := '{1,2,3,4,5,6,7}';
  q constant text := '[{"section":"Bar","label":"Clean","weight":1}]';
  c_old constant text := 'ERR:P0001:%changed this on __/__/____ at __:__, after this page was opened. Nothing was saved%';
  c_none constant text := 'ERR:P0001:This page is out of date.%';
  k constant text := 'STALE DRAFTS TEST FAILED: ';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sd-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[ua, ub, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'SD A', 'sd-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(ux, format('select id from public.create_organisation(%L, %L, ''{pub}'', ''Pub B'')', 'SD B', 'sd-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org, org_b]) o, unnest(array['daily_operations', 'audits', 'sop_library', 'food_safety']) m on conflict do nothing;
  select id into r_mgr from public.roles where organisation_id = org and key = 'general_manager';
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ub, r_mgr);
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, id, loc from public.memberships where organisation_id = org and user_id = ub;
  update public.profiles set full_name = 'Priya Shah', preferred_name = null where id = ub;

  -- C1 Checklist: B saves, then A saves from the page opened before: refused, and B's check stays
  tpl := pg_temp.as_user(ua, format('select public.save_checklist_template(%L, null, %L, ''Opening'', null, ''opening'', ''daily'', %L, null, ''[{"kind":"check","label":"Taps on"}]'')', org, loc, days))::uuid;
  -- now() does not move inside one transaction, so the page opened before is given an earlier time.
  select (updated_at - interval '1 hour')::text into s0 from public.checklist_templates where id = tpl;
  select updated_at::text into s1 from public.checklist_templates where id = tpl;
  v := pg_temp.as_user(ub, format('select public.save_checklist_template(%L, %L, %L, ''Opening'', null, ''opening'', ''daily'', %L, null, ''[{"kind":"check","label":"Taps on"},{"kind":"check","label":"Gas off"}]'', null, %L)', org, tpl, loc, days, s1));
  if v like 'ERR%' then raise exception '%C1 the current page was refused: %', k, v; end if;
  v := pg_temp.as_user(ua, format('select public.save_checklist_template(%L, %L, %L, ''Opening'', null, ''opening'', ''daily'', %L, null, ''[{"kind":"check","label":"Taps on"}]'', null, %L)', org, tpl, loc, days, s0));
  select count(*) into n from public.checklist_items i join public.checklist_templates c on c.current_version_id = i.version_id where c.id = tpl;
  if v not like c_old or v not like '%Priya Shah%' or n <> 2 then raise exception '%C1 % (% checks)', k, v, n; end if;
  passed := passed + 1;
  -- C2 A page that does not say what it showed
  v := pg_temp.as_user(ua, format('select public.save_checklist_template(%L, %L, %L, ''Opening'', null, ''opening'', ''daily'', %L, null, ''[{"kind":"check","label":"Taps on"}]'')', org, tpl, loc, days));
  if v not like c_none then raise exception '%C2 %', k, v; end if;
  passed := passed + 1;
  -- C3 Another business learns nothing: not who changed it, nor that it exists
  v := pg_temp.as_user(ux, format('select public.save_checklist_template(%L, %L, %L, ''X1'', null, ''opening'', ''daily'', %L, null, ''[{"kind":"check","label":"Taps on"}]'', null, %L)', org, tpl, loc, days, s0));
  if v not like 'ERR%' or v like '%Priya%' or v like '%changed this%' then raise exception '%C3 %', k, v; end if;
  v := pg_temp.as_user(ux, format('select private.stale_save_text(%L, ''checklist_templates'', %L)', org, tpl));
  if v not like 'ERR:42501%' then raise exception '%C3 the text itself: %', k, v; end if;
  v := pg_temp.as_user(ua, format('select private.stale_save_text(%L, ''hr_details'', %L)', org, tpl));
  if v not like 'ERR:42501%' then raise exception '%C3 any record: %', k, v; end if;
  passed := passed + 1;

  -- A1 Audit template: the same
  atp := pg_temp.as_user(ua, format('select public.au_save_template(%L, null, %L, ''Walk'', null, ''other'', 80, ''weekly'', %L)', org, loc, q))::uuid;
  select updated_at::text, (updated_at - interval '1 hour')::text into s1, s0 from public.au_templates where id = atp;
  v := pg_temp.as_user(ub, format('select public.au_save_template(%L, %L, %L, ''Walk'', null, ''other'', 90, ''weekly'', %L, %L)', org, atp, loc, q, s1));
  if v like 'ERR%' then raise exception '%A1 the current page was refused: %', k, v; end if;
  v := pg_temp.as_user(ua, format('select public.au_save_template(%L, %L, %L, ''Walk'', null, ''other'', 80, ''weekly'', %L, %L)', org, atp, loc, q, s0));
  if v not like c_old or v not like '%Priya Shah%' or (select pass_mark from public.au_templates where id = atp) <> 90 then raise exception '%A1 %', k, v; end if;
  passed := passed + 1;
  v := pg_temp.as_user(ua, format('select public.au_save_template(%L, %L, %L, ''Walk'', null, ''other'', 80, ''weekly'', %L)', org, atp, loc, q));
  if v not like c_none then raise exception '%A2 %', k, v; end if;
  passed := passed + 1;

  -- S1 Procedure never published: title and text are saved together, or not at all
  doc := pg_temp.as_user(ua, format('insert into public.sop_documents (organisation_id, title) values (%L, ''Fire'') returning id', org))::uuid;
  ver := pg_temp.as_user(ua, format('insert into public.sop_versions (organisation_id, document_id, version_no, body) values (%L, %L, 1, ''Leave by the front door.'') returning id', org, doc))::uuid;
  select updated_at::text, (updated_at - interval '1 hour')::text into s1, s0 from public.sop_versions where id = ver;
  v := pg_temp.as_user(ub, format('select public.sop_save_draft(%L, %L, %L, ''Fire drill'', null, ''Leave by the back door.'', ''Door'', true, null, null)', org, ver, s1));
  if v <> doc::text or (select title from public.sop_documents where id = doc) <> 'Fire drill' then raise exception '%S1 the current page: %', k, v; end if;
  v := pg_temp.as_user(ua, format('select public.sop_save_draft(%L, %L, %L, ''Fire old'', null, ''Leave by the front door.'', null, true, null, null, true)', org, ver, s0));
  if v not like c_old or v not like '%Priya Shah%' or (select title from public.sop_documents where id = doc) <> 'Fire drill'
     or (select body || status from public.sop_versions where id = ver) <> 'Leave by the back door.draft' then raise exception '%S1 %', k, v; end if;
  v := pg_temp.as_user(ua, format('select public.sop_save_draft(%L, %L, null, ''Fire old'', null, ''x'', null, true, null, null)', org, ver));
  if v not like c_none then raise exception '%S1 no version seen: %', k, v; end if;
  passed := passed + 1;
  -- S2 Save and send for review in one step; then nobody can write it
  v := pg_temp.as_user(ua, format('select public.sop_save_draft(%L, %L, %L, ''Fire drill'', null, ''Leave by the side door.'', null, true, null, null, true)', org, ver, s1));
  if v <> doc::text or (select status from public.sop_versions where id = ver) <> 'in_review' then raise exception '%S2 %', k, v; end if;
  v := pg_temp.as_user(ub, format('select public.sop_save_draft(%L, %L, %L, ''Late'', null, ''Late words here.'', null, true, null, null)', org, ver, s1));
  if v not like 'ERR:P0001:Only drafts%' or (select title from public.sop_documents where id = doc) <> 'Fire drill' then raise exception '%S2 in review: %', k, v; end if;
  passed := passed + 1;
  -- S3 Another business
  v := pg_temp.as_user(ux, format('select public.sop_save_draft(%L, %L, %L, ''Mine'', null, ''Mine mine mine.'', null, true, null, null)', org, ver, s1));
  if v not like 'ERR:P0001:Procedure not found.%' or has_function_privilege('anon', 'public.sop_save_draft(uuid, uuid, timestamptz, text, uuid, text, text, boolean, uuid[], uuid[], boolean)', 'execute') then raise exception '%S3 %', k, v; end if;
  passed := passed + 1;

  -- H1 HACCP draft: the save returns the new time, and the builder goes on saving with it
  hv := pg_temp.as_user(ua, format('select public.fs_haccp_start(%L, %L, ''england'', ''{"scope":"One","steps":[{"name":"Delivery"}]}'')', org, loc))::uuid;
  select plan_id, saved_at::text into plan, s0 from public.fs_haccp_versions where id = hv;
  s1 := pg_temp.as_user(ub, format('select public.fs_haccp_save_draft(%L, %L, ''{"scope":"Two","steps":[{"name":"Delivery"},{"name":"Storage"}]}'', %L)', org, hv, s0));
  v := pg_temp.as_user(ub, format('select public.fs_haccp_save_draft(%L, %L, ''{"scope":"Three","steps":[{"name":"Delivery"},{"name":"Storage"}]}'', %L)', org, hv, s1));
  if s1 like 'ERR%' or v like 'ERR%' then raise exception '%H1 the open builder was refused: % %', k, s1, v; end if;
  passed := passed + 1;
  -- H2 The older page can neither save nor publish; nor can one that does not say
  s1 := v;
  v := pg_temp.as_user(ua, format('select public.fs_haccp_save_draft(%L, %L, ''{"scope":"One"}'', %L)', org, hv, s0));
  if v not like 'ERR:P0001:This plan was saved on __/__/____ at __:__ by a colleague%' or (select scope from public.fs_haccp_versions where id = hv) <> 'Three'
     or pg_temp.as_user(ua, format('select public.fs_haccp_publish(%L, %L, null, %L)', org, hv, s0)) not like 'ERR:P0001:This plan was saved%'
     or pg_temp.as_user(ua, format('select public.fs_haccp_publish(%L, %L)', org, hv)) not like c_none
     or pg_temp.as_user(ua, format('select public.fs_haccp_save_draft(%L, %L, ''{"scope":"One"}'')', org, hv)) not like c_none
     or pg_temp.as_user(ua, format('select public.fs_haccp_publish(%L, %L, null, %L)', org, hv, s1)) <> '' then raise exception '%H2 %', k, v; end if;
  passed := passed + 1;
  raise exception 'STALE DRAFTS TESTS PASSED (%/10)', passed;
end;
$t$;
