-- Taventra Hub tests: events.sheets permission, field / template tables and their read rules.
-- T01 isolation, T02 nothing for anon, T03 no direct writes, T04 what a sheet writer sees,
-- T05 extra fields, T06 field answers, T07 templates, T08 priced lines locked for sheet writers,
-- T09 stale line ids, T10 applying a template, T11 closed events, T12 extra fields on issued sheets,
-- T13 named readers, T14 department readers, T15 who assigns readers and who reads the reader rows,
-- T16 reader notifications (none while reopened) and removal, T17 share audit, T18 events.menu permission, T19 adding
-- menu versions, T20 who sees menus and their files, T21 menus on issued sheets and withdrawal, T22 database rules
-- (constraint timing, lock then re-check, Owner roles hold events.menu), T23 menu-only and sheets-only roles,
-- T24 reader limits and refusals, T25 isolation across every table once all hold rows.
-- Self-rolling-back. success -> "EVENTS SHEETS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; us: team member (given
  -- events.sheets in the fixture) at site 1; us2: the same at site 2 only; ub: owner of another
  -- organisation; uvo: view-only member (events.view without events.sheets) at site 1
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uvo uuid := gen_random_uuid();
  -- readers (a role with no events permission): uk1 kitchen at site 1, uk2 kitchen at site 2,
  -- ubar bar at site 1, upo porter at site 1 with no department
  uk1 uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid(); ubar uuid := gen_random_uuid();
  upo uuid := gen_random_uuid();
  -- menus: uhc head chef at site 1; e8 provisional event at site 1, e9 for the version cap
  uhc uuid := gen_random_uuid(); e8 uuid; e9 uuid; mid uuid; p1 text; p2 text; p3 text; px text; lo_n int;
  -- umo: a custom role with only events.menu at site 1; uso: only events.sheets at site 1
  umo uuid := gen_random_uuid(); uso uuid := gen_random_uuid(); sp1 uuid; sp2 uuid; fn text; def text;
  r_none uuid; dk uuid; dbar uuid; dfar uuid; e7 uuid; ids uuid[];
  e5 uuid; e6 uuid; f2v int; lo uuid; tpx uuid; f3 uuid; tp2 uuid; lp uuid; lu uuid; mvo uuid; r_vo uuid; e1 uuid; e2 uuid; e3 uuid; e4 uuid; f1 uuid; tn text; sc_i int; f2 uuid; tp uuid; msg text; st text; sc timestamptz; txt text;
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; ms uuid; ms2 uuid;
  n int; ok boolean; npass int := 0; v int; rep jsonb; snap jsonb;
  d0 timestamptz := date_trunc('day', now()) + interval '5 days 18 hours';
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s2 text := json_build_object('sub', us2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_vo text := json_build_object('sub', uvo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k1 text := json_build_object('sub', uk1, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k2 text := json_build_object('sub', uk2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_bar text := json_build_object('sub', ubar, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_po text := json_build_object('sub', upo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_hc text := json_build_object('sub', uhc, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_mo text := json_build_object('sub', umo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_so text := json_build_object('sub', uso, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ev-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, us2, ub, uvo, uk1, uk2, ubar, upo, uhc, umo, uso]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('EV Org A', 'ev-a-' || sfx, '{restaurant}', 'Site A');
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
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('EV Org B', 'ev-b-' || sfx, '{restaurant}', 'Site B');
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
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member'), (us2, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  insert into public.roles (organisation_id, key, name, is_system) values (org_a, 'ev_view_only', 'EV view only', false)
  returning id into r_vo;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_vo, 'events.view');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uvo, r_vo);
  -- Fixture: the team member role may write function sheets
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r.id, 'events.sheets' from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  on conflict do nothing;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ms2 from public.memberships where organisation_id = org_a and user_id = us2;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, ms, loc), (org_a, ms2, loc2);
  select id into mvo from public.memberships where organisation_id = org_a and user_id = uvo;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mvo, loc);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'events' from unnest(array[org_a, org_b]) o on conflict do nothing;

  -- Data (inserted as the table owner: the write functions arrive in later migrations)
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at)
  values (org_a, loc, 'EV enquiry', 'party', 'enquiry', d0, d0 + interval '4 hours', 20, null) returning id into e1;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV provisional', 'party', 'provisional', d0, d0 + interval '4 hours', 20) returning id into e2;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at)
  values (org_a, loc, 'EV confirmed', 'party', 'confirmed', d0, d0 + interval '4 hours', 20, now()) returning id into e3;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc2, 'EV site 2 enquiry', 'party', 'enquiry', d0, d0 + interval '4 hours', 20) returning id into e4;
  insert into public.ev_event_details (event_id, organisation_id, contact_name) values (e1, org_a, 'Jo Smith');
  insert into public.ev_sheet_lines (organisation_id, event_id, position, section, description) values (org_a, e1, 0, 'food', 'Canapes');
  insert into public.ev_dietary (organisation_id, event_id, position, guest_label, requirement) values (org_a, e1, 0, 'Table 1', 'Vegan');
  insert into public.ev_tasks (organisation_id, event_id, title, due_on) values (org_a, e1, 'Book florist', current_date + 3);
  insert into public.ev_fields (organisation_id, name, position) values (org_a, 'Cake', 0) returning id into f1;
  insert into public.ev_event_field_values (event_id, field_id, organisation_id, value) values (e1, f1, org_a, 'Three tiers');
  insert into public.ev_event_field_values (event_id, field_id, organisation_id, value) values (e3, f1, org_a, 'None');
  insert into public.ev_sheet_templates (organisation_id, name, field_values, lines) values (org_a, 'Wedding', jsonb_build_object(f1::text, 'x'), '[]'::jsonb);
  -- the other business has rows too
  insert into public.ev_fields (organisation_id, name, position) values (org_b, 'Cake', 0);

  -- T01 The other business's owner sees nothing of organisation A in the new tables (ev_menus
  -- again in T20, once menus exist)
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.ev_fields where organisation_id = org_a)
       + (select count(*) from public.ev_event_field_values)
       + (select count(*) from public.ev_sheet_templates)
       + (select count(*) from public.ev_menus) into n;
  reset role;
  if n <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T01 other business sees % rows', n; end if;
  npass := npass + 1;

  -- T02 Nothing for anon
  for tn in select unnest(array['ev_fields', 'ev_event_field_values', 'ev_sheet_templates', 'ev_sheet_readers', 'ev_menus']) loop
    if has_table_privilege('anon', 'public.' || tn, 'select') or has_table_privilege('anon', 'public.' || tn, 'insert') then
      raise exception 'EVENTS SHEETS TEST FAILED: T02 anon has access to %', tn;
    end if;
  end loop;
  npass := npass + 1;

  -- T03 No direct writes, even for the owner and a manager
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  for tn in select unnest(array['ev_fields', 'ev_event_field_values', 'ev_sheet_templates', 'ev_sheet_readers', 'ev_menus']) loop
    ok := false;
    begin
      if tn = 'ev_sheet_readers' then
        insert into public.ev_sheet_readers (organisation_id, event_id, user_id) values (org_a, e2, um);
      elsif tn = 'ev_menus' then
        insert into public.ev_menus (organisation_id, event_id, version, file_path, file_name, mime_type, size_bytes)
        values (org_a, e2, 1, org_a || '/' || e2 || '/' || um || '/direct.pdf', 'Direct', 'application/pdf', 100);
      elsif tn = 'ev_fields' then
        insert into public.ev_fields (organisation_id, name, position) values (org_a, 'Direct', 1);
      elsif tn = 'ev_event_field_values' then
        insert into public.ev_event_field_values (event_id, field_id, organisation_id, value) values (e2, f1, org_a, 'Direct');
      else
        insert into public.ev_sheet_templates (organisation_id, name, field_values, lines) values (org_a, 'Direct', '{}', '[]');
      end if;
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T03 direct insert into % allowed', tn; end if;
  end loop;
  reset role;
  npass := npass + 1;

  -- T04 A sheet writer sees enquiries and provisional events at their site, the working
  -- extras, dietary needs and tasks, but not organiser details, priced lines or templates
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id in (e1, e2);
  select count(*) into v from public.ev_events where id = e4;
  if n <> 2 or v <> 0 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 events seen (% / % at site 2)', n, v; end if;
  select count(*) into n from public.ev_event_details;
  select count(*) into v from public.ev_sheet_lines;
  if n <> 0 or v <> 0 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 details % / lines % visible', n, v; end if;
  select count(*) into n from public.ev_dietary where event_id = e1;
  select count(*) into v from public.ev_tasks where event_id = e1;
  if n <> 1 or v <> 1 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 dietary % / tasks %', n, v; end if;
  select count(*) into n from public.ev_fields where organisation_id = org_a;
  select count(*) into v from public.ev_event_field_values where event_id = e1;
  if n <> 1 or v <> 1 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 fields % / answers %', n, v; end if;
  select count(*) into n from public.ev_sheet_templates;
  if n <> 0 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 sheet writer reads % templates', n; end if;
  -- site 2 team member: site 2 only
  perform set_config('request.jwt.claims', c_s2, true);
  select count(*) into n from public.ev_events where id in (e1, e2, e3);
  select count(*) into v from public.ev_events where id = e4;
  if n <> 0 or v <> 1 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 site 2 writer sees % / %', n, v; end if;
  -- view-only member: confirmed events only, no extras
  perform set_config('request.jwt.claims', c_vo, true);
  select count(*) into n from public.ev_events where id in (e1, e2, e3, e4);
  select count(*) into v from public.ev_events where id = e3;
  if n <> 1 or v <> 1 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 view-only sees % events', n; end if;
  select count(*) into n from public.ev_event_field_values;
  select count(*) into v from public.ev_dietary;
  if n <> 0 or v <> 0 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T04 view-only sees answers % / dietary %', n, v; end if;
  select count(*) into n from public.ev_fields where organisation_id = org_a;
  reset role;
  if n <> 1 then raise exception 'EVENTS SHEETS TEST FAILED: T04 view-only cannot read the field list (%)', n; end if;
  -- the manager still reads templates
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.ev_sheet_templates;
  reset role;
  if n <> 1 then raise exception 'EVENTS SHEETS TEST FAILED: T04 manager reads % templates', n; end if;
  npass := npass + 1;

  -- T05 Extra fields: managers only, unique names, up to 50 active, reordering
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  f2 := public.ev_save_field(org_a, null, 'Parking');
  msg := null; st := null;
  begin perform public.ev_save_field(org_a, null, 'cake ');
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'There is already a field with this name.' or st <> 'P0001' then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T05 duplicate name gave % / %', st, msg; end if;
  reset role;
  insert into public.ev_fields (organisation_id, name, position)
  select org_a, 'Filler ' || g, 10 + g from generate_series(1, 48) g;
  set local role authenticated;
  msg := null; st := null;
  begin perform public.ev_save_field(org_a, null, 'One too many');
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'A business can have up to 50 extra fields.' or st <> 'P0001' then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T05 51st field gave % / %', st, msg; end if;
  reset role;
  -- restoring an archived field while 50 are active is refused too
  insert into public.ev_fields (organisation_id, name, position, archived_at) values (org_a, 'Filler old', 99, now())
  returning id into f3;
  set local role authenticated;
  msg := null; st := null;
  begin perform public.ev_set_field_archived(org_a, f3, false);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  reset role;
  if msg is distinct from 'A business can have up to 50 extra fields.' or st is distinct from 'P0001' then
    raise exception 'EVENTS SHEETS TEST FAILED: T05 restoring a 51st field gave % / %', st, msg; end if;
  delete from public.ev_fields where organisation_id = org_a and name like 'Filler %';
  -- a sheet writer cannot add fields
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_save_field(org_a, null, 'Writer field');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T05 writer added a field (%)', st; end if;
  -- another business's owner cannot rename organisation A's field through their own business
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_save_field(org_b, f1, 'Taken over');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' or (select name from public.ev_fields where id = f1) <> 'Cake' then
    raise exception 'EVENTS SHEETS TEST FAILED: T05 other business renamed a field (%)', st; end if;
  -- ordering: Cake 0, Parking 1; Parking up swaps; up again does nothing; down swaps back
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_move_field(org_a, f2, 'up');
  perform public.ev_move_field(org_a, f2, 'up');
  select (select position from public.ev_fields where id = f2), (select position from public.ev_fields where id = f1) into n, v;
  if n <> 0 or v <> 1 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T05 after up Parking % Cake %', n, v; end if;
  perform public.ev_move_field(org_a, f2, 'down');
  select (select position from public.ev_fields where id = f2), (select position from public.ev_fields where id = f1) into n, v;
  reset role;
  if n <> 1 or v <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T05 after down Parking % Cake %', n, v; end if;
  npass := npass + 1;

  -- T06 Field answers: writers save, only real changes touch sheet_changed_at, archived fields
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.ev_save_field_values(org_a, e1, jsonb_build_array(jsonb_build_object('field_id', f2, 'value', 'Car park')));
  select value into txt from public.ev_event_field_values where event_id = e1 and field_id = f2;
  select sheet_changed_at into sc from public.ev_events where id = e1;
  reset role;
  if txt is distinct from 'Car park' or sc is null then
    raise exception 'EVENTS SHEETS TEST FAILED: T06 answer % / sheet_changed_at %', txt, sc; end if;
  update public.ev_events set sheet_changed_at = null where id = e1;
  set local role authenticated;
  perform public.ev_save_field_values(org_a, e1, jsonb_build_array(jsonb_build_object('field_id', f2, 'value', ' Car park ')));
  select sheet_changed_at into sc from public.ev_events where id = e1;
  reset role;
  if sc is not null then raise exception 'EVENTS SHEETS TEST FAILED: T06 an unchanged answer set sheet_changed_at'; end if;
  -- unknown field
  set local role authenticated;
  msg := null; st := null;
  begin perform public.ev_save_field_values(org_a, e1, jsonb_build_array(jsonb_build_object('field_id', gen_random_uuid(), 'value', 'x')));
  exception when others then msg := sqlerrm; st := sqlstate; end;
  reset role;
  if msg is distinct from 'Unknown field.' or st <> 'P0001' then
    raise exception 'EVENTS SHEETS TEST FAILED: T06 unknown field gave % / %', st, msg; end if;
  -- archive both fields (manager)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_field_archived(org_a, f1, true);
  perform public.ev_set_field_archived(org_a, f2, true);
  -- writer: change and clear an existing answer on an archived field; no new answers
  perform set_config('request.jwt.claims', c_s, true);
  perform public.ev_save_field_values(org_a, e1, jsonb_build_array(jsonb_build_object('field_id', f1, 'value', 'Two tiers')));
  select value into txt from public.ev_event_field_values where event_id = e1 and field_id = f1;
  if txt is distinct from 'Two tiers' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T06 archived answer not changed (%)', txt; end if;
  perform public.ev_save_field_values(org_a, e1, jsonb_build_array(jsonb_build_object('field_id', f1, 'value', '')));
  select count(*) into n from public.ev_event_field_values where event_id = e1 and field_id = f1;
  if n <> 0 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T06 archived answer not cleared'; end if;
  msg := null; st := null;
  begin perform public.ev_save_field_values(org_a, e2, jsonb_build_array(jsonb_build_object('field_id', f2, 'value', 'New')));
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'This field is no longer used.' or st <> 'P0001' then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T06 new answer to archived field gave % / %', st, msg; end if;
  -- view-only user
  perform set_config('request.jwt.claims', c_vo, true);
  st := null;
  begin perform public.ev_save_field_values(org_a, e1, jsonb_build_array(jsonb_build_object('field_id', f1, 'value', 'No')));
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T06 view-only saved answers (%)', st; end if;
  -- a sheet writer at another property cannot answer for this event
  perform set_config('request.jwt.claims', c_s2, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_save_field_values(org_a, e1, jsonb_build_array(jsonb_build_object('field_id', f2, 'value', 'Site 2')));
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T06 site 2 writer saved answers (%)', st; end if;
  npass := npass + 1;

  -- T07 Templates: managers save (unknown field keys dropped); writers choose without prices
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  tp := public.ev_save_template(org_a, null, 'Wedding menu', 'wedding',
    jsonb_build_object(f1::text, 'Three tier', gen_random_uuid()::text, 'Ghost'),
    '[{"section":"food","description":" Canapes ","quantity":20,"unit_price_pence":450},{"section":"timings","at_time":"18:00","description":"Arrival"}]'::jsonb);
  msg := null; st := null;
  begin perform public.ev_save_template(org_a, null, 'wedding MENU ', null, '{}'::jsonb, '[]'::jsonb);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'There is already a template with this name.' or st <> 'P0001' then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T07 duplicate template gave % / %', st, msg; end if;
  msg := null; st := null;
  begin perform public.ev_save_template(org_a, null, 'Bad lines', null, '{}'::jsonb, '[{"section":"nope","description":"x"}]'::jsonb);
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from 'P0001' then raise exception 'EVENTS SHEETS TEST FAILED: T07 bad section accepted (%)', st; end if;
  -- an answer to a real field must be text of up to 500 characters (unknown keys are still dropped);
  -- a number is not an answer, and JSON null means no answer
  set local role authenticated;
  foreach rep in array array[jsonb_build_object(f1::text, 5), jsonb_build_object(f1::text, repeat('x', 501))] loop
    msg := null; st := null;
    begin perform public.ev_save_template(org_a, null, 'Bad answer', null, rep, '[]'::jsonb);
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg is distinct from (case when rep ->> f1::text = '5' then 'The answers are not valid.' else 'An answer can be up to 500 characters.' end)
       or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T07 bad answer % gave % / %', rep, st, msg; end if;
  end loop;
  msg := null; st := null;
  begin tpx := public.ev_save_template(org_a, null, 'Null answer', null, jsonb_build_object(f1::text, null), '[]'::jsonb);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  reset role;
  if st is not null or (select field_values from public.ev_sheet_templates where id = tpx) is distinct from '{}'::jsonb then
    raise exception 'EVENTS SHEETS TEST FAILED: T07 null answer gave % / %', st, msg; end if;
  delete from public.ev_sheet_templates where id = tpx;
  select (select count(*) from jsonb_object_keys(field_values)), jsonb_array_length(lines), (lines -> 0 ->> 'unit_price_pence')::int,
         lines -> 0 ->> 'description'
    into n, v, sc_i, txt from public.ev_sheet_templates where id = tp;
  if n <> 1 or v <> 2 or sc_i <> 450 or txt <> 'Canapes' then
    raise exception 'EVENTS SHEETS TEST FAILED: T07 stored % keys / % lines / price % / %', n, v, sc_i, txt; end if;
  -- the writer chooses a template: name and line count, no prices
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select line_count into v from public.ev_template_choices(org_a) where name = 'Wedding menu';
  select count(*) into n from public.ev_sheet_templates;
  st := null;
  begin perform public.ev_save_template(org_a, null, 'Writer template', null, '{}'::jsonb, '[]'::jsonb);
  exception when others then st := sqlstate; end;
  reset role;
  if v is distinct from 2 or n <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T07 choices line_count % / direct rows %', v, n; end if;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T07 writer saved a template (%)', st; end if;
  if pg_get_function_result('public.ev_template_choices(uuid)'::regprocedure) ilike '%price%' then
    raise exception 'EVENTS SHEETS TEST FAILED: T07 choices expose a price column'; end if;
  -- archived templates are not offered; view-only users cannot choose
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_template_archived(org_a, tp, true);
  perform set_config('request.jwt.claims', c_s, true);
  select count(*) into n from public.ev_template_choices(org_a) where name = 'Wedding menu';
  perform set_config('request.jwt.claims', c_vo, true);
  st := null;
  begin perform * from public.ev_template_choices(org_a);
  exception when others then st := sqlstate; end;
  reset role;
  if n <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T07 archived template offered'; end if;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T07 view-only chose templates (%)', st; end if;
  -- another business's owner cannot restore organisation A's template through their own business
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_set_template_archived(org_b, tp, false);
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' or (select archived_at from public.ev_sheet_templates where id = tp) is null then
    raise exception 'EVENTS SHEETS TEST FAILED: T07 other business restored a template (%)', st; end if;
  npass := npass + 1;

  -- T08 Sheet writers keep prices: priced lines keep their price, quantity and place on the sheet
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV sheet', 'party', 'provisional', d0 + interval '1 day', d0 + interval '1 day 4 hours', 40)
  returning id into e5;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_sheet(org_a, e5,
    '[{"section":"food","description":"Buffet","quantity":40,"unit_price_pence":1250},{"section":"timings","at_time":"18:00","description":"Arrival"}]',
    '[]');
  reset role;
  select id into lp from public.ev_sheet_lines where event_id = e5 and position = 0;
  select id into lu from public.ev_sheet_lines where event_id = e5 and position = 1;
  -- the writer moves the priced line second, rewords it and sends a price of 1p
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.ev_save_sheet(org_a, e5, jsonb_build_array(
    jsonb_build_object('id', lu, 'section', 'timings', 'at_time', '18:00', 'description', 'Arrival'),
    jsonb_build_object('id', lp, 'section', 'food', 'description', 'Hot buffet', 'quantity', 40, 'unit_price_pence', 1)), '[]');
  reset role;
  select position, unit_price_pence, description into n, v, txt from public.ev_sheet_lines where id = lp;
  if n is distinct from 1 or v is distinct from 1250 or txt is distinct from 'Hot buffet'
     or (select position from public.ev_sheet_lines where id = lu) is distinct from 0 then
    raise exception 'EVENTS SHEETS TEST FAILED: T08 writer save left position % / price % / %', n, v, txt; end if;
  -- changing the quantity of a priced line, or leaving it out, is refused
  set local role authenticated;
  for rep in select unnest(array[
      jsonb_build_array(jsonb_build_object('id', lu, 'section', 'timings', 'description', 'Arrival'),
        jsonb_build_object('id', lp, 'section', 'food', 'description', 'Hot buffet', 'quantity', 41)),
      jsonb_build_array(jsonb_build_object('id', lu, 'section', 'timings', 'description', 'Arrival'))]) loop
    msg := null; st := null;
    begin perform public.ev_save_sheet(org_a, e5, rep, '[]');
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg is distinct from 'Only an events manager can remove a priced line or change its quantity.' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T08 locked line save gave % / %', st, msg; end if;
  end loop;
  -- an invalid edit to a priced line is refused before writing, and the error never shows the price
  for rep in select unnest(array[
      jsonb_build_object('id', lp, 'section', 'nope', 'description', 'Hot buffet', 'quantity', 40),
      jsonb_build_object('id', lp, 'section', 'food', 'description', '  ', 'quantity', 40),
      jsonb_build_object('id', lp, 'section', 'food', 'description', 'Hot buffet', 'quantity', 40, 'notes', repeat('n', 501))]) loop
    msg := null; st := null; txt := null;
    begin perform public.ev_save_sheet(org_a, e5,
      jsonb_build_array(jsonb_build_object('id', lu, 'section', 'timings', 'description', 'Arrival'), rep), '[]');
    exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate, txt = pg_exception_detail; end;
    if st is distinct from 'P0001' or msg not like 'Line 2 is not valid%' or msg like '%1250%' or coalesce(txt, '') like '%1250%' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T08 invalid priced line gave % / % / detail %', st, msg, txt; end if;
  end loop;
  -- deleting the unpriced line works; a new line from a writer has no price
  perform public.ev_save_sheet(org_a, e5, jsonb_build_array(
    jsonb_build_object('id', lp, 'section', 'food', 'description', 'Hot buffet', 'quantity', 40),
    jsonb_build_object('section', 'drinks', 'description', 'Fizz', 'quantity', 40, 'unit_price_pence', 600)), '[]');
  reset role;
  select count(*) into n from public.ev_sheet_lines where event_id = e5;
  select unit_price_pence, position into v, sc_i from public.ev_sheet_lines where event_id = e5 and description = 'Fizz';
  if n <> 2 or exists (select 1 from public.ev_sheet_lines where id = lu) or v is not null or sc_i is distinct from 1
     or (select unit_price_pence from public.ev_sheet_lines where id = lp) is distinct from 1250 then
    raise exception 'EVENTS SHEETS TEST FAILED: T08 after delete % lines, Fizz price % position %', n, v, sc_i; end if;
  -- a manager still sets prices, and the lines keep their ids
  select id into lu from public.ev_sheet_lines where event_id = e5 and description = 'Fizz';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_sheet(org_a, e5, jsonb_build_array(
    jsonb_build_object('id', lp, 'section', 'food', 'description', 'Hot buffet', 'quantity', 42, 'unit_price_pence', 1300),
    jsonb_build_object('id', lu, 'section', 'drinks', 'description', 'Fizz', 'quantity', 40)), '[]');
  reset role;
  select unit_price_pence, quantity into v, n from public.ev_sheet_lines where id = lp;
  if v is distinct from 1300 or n is distinct from 42 or (select position from public.ev_sheet_lines where id = lu) is distinct from 1 then
    raise exception 'EVENTS SHEETS TEST FAILED: T08 manager price % / quantity %', v, n; end if;
  npass := npass + 1;

  -- T09 An id that is not a line of this event means the sheet changed: nothing is saved
  select count(*) into v from public.ev_sheet_lines where event_id = e5;
  select id into lo from public.ev_sheet_lines where event_id = e1 limit 1;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  for rep in select unnest(array[
      jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'section', 'food', 'description', 'Ghost'),
        jsonb_build_object('id', lp, 'section', 'food', 'description', 'Hot buffet', 'quantity', 42)),
      jsonb_build_array(jsonb_build_object('id', lo,
        'section', 'food', 'description', 'Other event'),
        jsonb_build_object('id', lp, 'section', 'food', 'description', 'Hot buffet', 'quantity', 42))]) loop
    msg := null; st := null;
    begin perform public.ev_save_sheet(org_a, e5, rep, '[]');
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg is distinct from 'This sheet changed while you were editing. Reload it and try again.' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T09 stale id gave % / %', st, msg; end if;
  end loop;
  reset role;
  select count(*) into n from public.ev_sheet_lines where event_id = e5;
  if n <> v then raise exception 'EVENTS SHEETS TEST FAILED: T09 line count moved from % to %', v, n; end if;
  npass := npass + 1;

  -- T10 Applying a template: lines appended with prices, only empty answers of active fields filled
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_field_archived(org_a, f1, false);
  perform public.ev_set_field_archived(org_a, f2, false);
  f3 := public.ev_save_field(org_a, null, 'Old field');
  tp2 := public.ev_save_template(org_a, null, 'Party pack', 'party',
    jsonb_build_object(f1::text, 'Two tier', f2::text, '20 spaces', f3::text, 'Old answer'),
    '[{"section":"food","description":"Cake service","quantity":40,"unit_price_pence":300},{"section":"room","description":"Balloons"}]'::jsonb);
  perform public.ev_set_field_archived(org_a, f3, true);
  perform set_config('request.jwt.claims', c_s, true);
  perform public.ev_save_field_values(org_a, e5, jsonb_build_array(jsonb_build_object('field_id', f1, 'value', 'Three tier')));
  reset role;
  update public.ev_events set sheet_changed_at = null where id = e5;
  set local role authenticated;
  rep := public.ev_apply_template(org_a, e5, tp2);
  -- an archived template is refused
  msg := null; st := null;
  begin perform public.ev_apply_template(org_a, e5, tp);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  reset role;
  if rep is distinct from '{"lines_added": 2, "answers_filled": 1}'::jsonb then
    raise exception 'EVENTS SHEETS TEST FAILED: T10 apply returned %', rep; end if;
  if msg is distinct from 'This template is no longer used.' or st is distinct from 'P0001' then
    raise exception 'EVENTS SHEETS TEST FAILED: T10 archived template gave % / %', st, msg; end if;
  if (select value from public.ev_event_field_values where event_id = e5 and field_id = f1) is distinct from 'Three tier'
     or (select value from public.ev_event_field_values where event_id = e5 and field_id = f2) is distinct from '20 spaces'
     or exists (select 1 from public.ev_event_field_values where event_id = e5 and field_id = f3) then
    raise exception 'EVENTS SHEETS TEST FAILED: T10 answers after apply are wrong'; end if;
  select position, unit_price_pence into n, v from public.ev_sheet_lines where event_id = e5 and description = 'Cake service';
  if n is distinct from 2 or v is distinct from 300
     or (select position from public.ev_sheet_lines where event_id = e5 and description = 'Balloons') is distinct from 3
     or (select sheet_changed_at from public.ev_events where id = e5) is null then
    raise exception 'EVENTS SHEETS TEST FAILED: T10 applied line position % / price %', n, v; end if;
  -- no room: a sheet with 199 lines takes nothing
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV full sheet', 'party', 'provisional', d0 + interval '2 days', d0 + interval '2 days 4 hours', 40)
  returning id into e6;
  insert into public.ev_sheet_lines (organisation_id, event_id, position, section, description)
  select org_a, e6, g, 'other', 'Line ' || g from generate_series(0, 198) g;
  set local role authenticated;
  msg := null; st := null;
  begin perform public.ev_apply_template(org_a, e6, tp2);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  reset role;
  if msg is distinct from 'This template has 2 lines; the sheet has room for 1.' or st is distinct from 'P0001' then
    raise exception 'EVENTS SHEETS TEST FAILED: T10 full sheet gave % / %', st, msg; end if;
  select count(*) into n from public.ev_sheet_lines where event_id = e6;
  select count(*) into v from public.ev_event_field_values where event_id = e6;
  if n <> 199 or v <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T10 full sheet now % lines / % answers', n, v; end if;
  -- a template line that breaks the sheet rules (stored directly) is refused without showing its price
  insert into public.ev_sheet_templates (organisation_id, name, field_values, lines)
  values (org_a, 'Broken', '{}'::jsonb, '[{"section":"nope","description":"Bad","quantity":1,"unit_price_pence":777}]'::jsonb)
  returning id into tpx;
  set local role authenticated;
  msg := null; st := null; txt := null;
  begin perform public.ev_apply_template(org_a, e5, tpx);
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate, txt = pg_exception_detail; end;
  reset role;
  if st is distinct from 'P0001' or msg is distinct from 'This template has a line that is not valid. Ask an events manager to check it.'
     or coalesce(txt, '') like '%777%' or (select count(*) from public.ev_sheet_lines where event_id = e5) <> 4 then
    raise exception 'EVENTS SHEETS TEST FAILED: T10 broken template gave % / % / detail %', st, msg, txt; end if;
  -- the editor's line reader: the writer sees that a line is priced, never the price
  set local role authenticated;
  select x.priced, x.unit_price_pence into ok, v from public.ev_sheet_lines_for_editor(org_a, e5) x where x.description = 'Cake service';
  select count(*), min(x.position), max(x.position) into n, sc_i, f2v from public.ev_sheet_lines_for_editor(org_a, e5) x;
  reset role;
  if ok is distinct from true or v is not null or n <> 4 or sc_i <> 0 or f2v <> 3 then
    raise exception 'EVENTS SHEETS TEST FAILED: T10 writer reads priced % / price % / % lines', ok, v, n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select x.unit_price_pence into v from public.ev_sheet_lines_for_editor(org_a, e5) x where x.description = 'Cake service';
  reset role;
  if v is distinct from 300 then raise exception 'EVENTS SHEETS TEST FAILED: T10 manager reads price %', v; end if;
  foreach txt in array array[c_vo, c_s2, c_b] loop
    perform set_config('request.jwt.claims', txt, true);
    set local role authenticated;
    st := null;
    begin perform * from public.ev_sheet_lines_for_editor(org_a, e5);
    exception when others then st := sqlstate; end;
    reset role;
    if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T10 % read the editor lines (%)', txt, st; end if;
  end loop;
  -- a writer at another property cannot apply a template here
  perform set_config('request.jwt.claims', c_s2, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_apply_template(org_a, e5, tp2);
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T10 site 2 writer applied a template (%)', st; end if;
  npass := npass + 1;

  -- T11 A closed event refuses the writer's sheet, answers and template
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_status(org_a, e6, 'cancelled', 'Client cancelled');
  perform set_config('request.jwt.claims', c_s, true);
  for n in 1..3 loop
    msg := null; st := null;
    begin
      if n = 1 then
        perform public.ev_save_sheet(org_a, e6, '[{"section":"food","description":"Late"}]', '[]');
      elsif n = 2 then
        perform public.ev_save_field_values(org_a, e6, jsonb_build_array(jsonb_build_object('field_id', f1, 'value', 'Late')));
      else
        perform public.ev_apply_template(org_a, e6, tp2);
      end if;
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg is distinct from 'This event is closed. Reopen it before changing it.' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T11 call % on a closed event gave % / %', n, st, msg; end if;
  end loop;
  reset role;
  npass := npass + 1;

  -- T12 Issued sheets carry the extra fields as they were at issue, archived ones included
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_status(org_a, e5, 'confirmed', null);
  v := public.ev_issue_sheet(org_a, e5, null);
  reset role;
  select snapshot into snap from public.ev_sheet_versions where event_id = e5 and version = v;
  if not (snap -> 'fields' @> '[{"name":"Cake","value":"Three tier"}]'::jsonb)
     or snap -> 'fields' is distinct from '[{"name":"Cake","value":"Three tier"},{"name":"Parking","value":"20 spaces"}]'::jsonb then
    raise exception 'EVENTS SHEETS TEST FAILED: T12 first snapshot fields %', snap -> 'fields'; end if;
  set local role authenticated;
  perform public.ev_set_field_archived(org_a, f1, true);
  v := public.ev_issue_sheet(org_a, e5, 'Cake field archived');
  reset role;
  select snapshot into snap from public.ev_sheet_versions where event_id = e5 and version = v;
  if v <> 2 or not (snap -> 'fields' @> '[{"name":"Cake","value":"Three tier"}]'::jsonb) then
    raise exception 'EVENTS SHEETS TEST FAILED: T12 second snapshot (v%) fields %', v, snap -> 'fields'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_issue_sheet(org_a, e5, 'Writer issue');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T12 writer issued a sheet (%)', st; end if;
  npass := npass + 1;

  -- Readers fixture: a role with no events permission; Kitchen is business-wide, Bar is at
  -- site 1, "Far bar" is at site 2. e7 is a provisional event at site 1 with one sheet line.
  insert into public.roles (organisation_id, key, name, is_system) values (org_a, 'ev_none', 'EV no events', false)
  returning id into r_none;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x, r_none from unnest(array[uk1, uk2, ubar, upo]) x;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, null, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into dbar;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc2, 'Far bar', 'bar') returning id into dfar;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, x.l, x.d from (values (uk1, loc, dk), (uk2, loc2, dk), (ubar, loc, dbar), (upo, loc, null::uuid)) x(u, l, d)
  join public.memberships m on m.organisation_id = org_a and m.user_id = x.u;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV readers', 'party', 'provisional', d0 + interval '3 days', d0 + interval '3 days 4 hours', 30)
  returning id into e7;
  -- the porter also owns an open task on e7 (notified once on issue, not twice)
  insert into public.ev_tasks (organisation_id, event_id, title, due_on, assignee_id) values (org_a, e7, 'Set up chairs', current_date + 3, upo);
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_sheet(org_a, e7, '[{"section":"food","description":"Buffet","quantity":30,"unit_price_pence":900}]', '[{"guest_label":"Table 2","requirement":"Coeliac"}]');
  perform public.ev_save_field_values(org_a, e7, jsonb_build_array(jsonb_build_object('field_id', f2, 'value', 'Rear gate')));
  reset role;
  insert into public.ev_event_details (event_id, organisation_id, contact_name) values (e7, org_a, 'Sam Client')
  on conflict (event_id) do update set contact_name = excluded.contact_name;

  -- T13 A named reader sees only the issued sheet of a confirmed event: nothing before, and never
  -- the working sheet, dietary rows, organiser details or field answers
  if to_regclass('public.ev_sheet_readers') is null then
    raise exception 'EVENTS SHEETS TEST FAILED: T13 ev_sheet_readers does not exist'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_sheet_readers(org_a, e7, array[dk], array[upo]);
  perform set_config('request.jwt.claims', c_po, true);
  select count(*) into n from public.ev_events;
  reset role;
  if n <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T13 porter sees % events before confirmation', n; end if;
  if (select count(*) from public.notifications where recipient_id = upo and kind = 'events.sheet_issued') <> 0 then
    raise exception 'EVENTS SHEETS TEST FAILED: T13 porter notified before any sheet was issued'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_status(org_a, e7, 'confirmed', null);
  v := public.ev_issue_sheet(org_a, e7, null);
  perform set_config('request.jwt.claims', c_po, true);
  select count(*) into n from public.ev_events;
  select count(*) into v from public.ev_events where id = e7;
  select count(*) into sc_i from public.ev_sheet_versions where event_id = e7;
  select count(*) into f2v from public.ev_sheet_versions where event_id <> e7;
  if n <> 1 or v <> 1 or sc_i <> 1 or f2v <> 0 then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T13 porter sees % events (e7 %), % versions, % other versions', n, v, sc_i, f2v; end if;
  select (select count(*) from public.ev_sheet_lines) + (select count(*) from public.ev_dietary)
       + (select count(*) from public.ev_event_details) + (select count(*) from public.ev_event_field_values)
       + (select count(*) from public.ev_sheet_readers) into n;
  reset role;
  if n <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T13 porter reads % working rows', n; end if;
  npass := npass + 1;

  -- T14 A department reader is anyone assigned to it at the event's property, while Events is
  -- open to them
  perform set_config('request.jwt.claims', c_k1, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id = e7;
  perform set_config('request.jwt.claims', c_k2, true);
  select count(*) into v from public.ev_events;
  perform set_config('request.jwt.claims', c_bar, true);
  select count(*) into sc_i from public.ev_events;
  reset role;
  if n <> 1 or v <> 0 or sc_i <> 0 then
    raise exception 'EVENTS SHEETS TEST FAILED: T14 kitchen site 1 % / kitchen site 2 % / bar %', n, v, sc_i; end if;
  -- a department module limit closes Events for Kitchen
  insert into public.department_modules (organisation_id, department_id, module_key) values (org_a, dk, 'food_safety');
  perform set_config('request.jwt.claims', c_k1, true);
  set local role authenticated;
  select count(*) into n from public.ev_events;
  reset role;
  if n <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T14 kitchen sees % events with Events closed', n; end if;
  npass := npass + 1;

  -- T15 Who assigns readers, and which departments and people can be chosen
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.ev_set_sheet_readers(org_a, e7, array[dk], array[upo]);
  rep := public.ev_reader_options(org_a, e7);
  -- the reader rows through their own policy: the writer sees both, cannot write them directly
  select count(*) into n from public.ev_sheet_readers where event_id = e7;
  if n <> 2 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T15 writer reads % reader rows', n; end if;
  st := null;
  begin delete from public.ev_sheet_readers where event_id = e7;
  exception when others then st := sqlstate; end;
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T15 writer deleted reader rows directly (%)', st; end if;
  st := null;
  begin insert into public.ev_sheet_readers (organisation_id, event_id, department_id) values (org_a, e7, dbar);
  exception when others then st := sqlstate; end;
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T15 writer inserted a reader row directly (%)', st; end if;
  -- the view-only member and the other business's owner see none; anon cannot read the table
  perform set_config('request.jwt.claims', c_vo, true);
  select count(*) into n from public.ev_sheet_readers;
  perform set_config('request.jwt.claims', c_b, true);
  select count(*) into v from public.ev_sheet_readers;
  reset role;
  if n <> 0 or v <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T15 view-only reads % / other business reads % reader rows', n, v; end if;
  set local role anon;
  st := null;
  begin perform 1 from public.ev_sheet_readers limit 1;
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T15 anon read reader rows (%)', st; end if;
  if (select count(*) from public.ev_sheet_readers where event_id = e7) <> 2 then
    raise exception 'EVENTS SHEETS TEST FAILED: T15 writer save left % readers', (select count(*) from public.ev_sheet_readers where event_id = e7); end if;
  if not (rep -> 'departments' @> jsonb_build_array(jsonb_build_object('id', dk, 'name', 'Kitchen', 'events_open', false),
                                                   jsonb_build_object('id', dbar, 'name', 'Bar', 'events_open', true)))
     or rep -> 'departments' @> jsonb_build_array(jsonb_build_object('id', dfar))
     or not (rep -> 'people' @> jsonb_build_array(jsonb_build_object('id', upo, 'events_open', true),
                                                 jsonb_build_object('id', ubar, 'departments', jsonb_build_array('Bar'), 'department_ids', jsonb_build_array(dbar), 'events_open', true),
                                                 jsonb_build_object('id', uk1, 'departments', jsonb_build_array('Kitchen'), 'department_ids', jsonb_build_array(dk), 'events_open', false),
                                                 jsonb_build_object('id', upo, 'department_ids', '[]'::jsonb)))
     or rep -> 'people' @> jsonb_build_array(jsonb_build_object('id', uk2)) then
    raise exception 'EVENTS SHEETS TEST FAILED: T15 reader options %', rep; end if;
  foreach txt in array array[c_vo, c_b, c_po] loop
    perform set_config('request.jwt.claims', txt, true);
    set local role authenticated;
    st := null;
    begin perform public.ev_set_sheet_readers(org_a, e7, array[]::uuid[], array[]::uuid[]);
    exception when others then st := sqlstate; end;
    if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T15 % set readers (%)', txt, st; end if;
    st := null;
    begin perform public.ev_reader_options(org_a, e7);
    exception when others then st := sqlstate; end;
    reset role;
    if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T15 % read reader options (%)', txt, st; end if;
  end loop;
  select array_agg(gen_random_uuid()) into ids from generate_series(1, 21);
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  for n in 1..3 loop
    msg := null; st := null; txt := null;
    begin
      if n = 1 then perform public.ev_set_sheet_readers(org_a, e7, array[dk], array[upo, uk2]);
      elsif n = 2 then perform public.ev_set_sheet_readers(org_a, e7, array[dk, dfar], array[upo]);
      else perform public.ev_set_sheet_readers(org_a, e7, ids, array[upo]);
      end if;
    exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate, txt = pg_exception_detail; end;
    if st is distinct from 'P0001' or coalesce(txt, '') <> ''
       or (n = 3 and msg is distinct from 'Choose up to 20 departments and 50 people.') then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T15 bad choice % gave % / % / %', n, st, msg, txt; end if;
  end loop;
  reset role;
  if (select count(*) from public.ev_sheet_readers where event_id = e7) <> 2 then
    raise exception 'EVENTS SHEETS TEST FAILED: T15 a refused save changed the readers'; end if;
  npass := npass + 1;

  -- T16 Issue notifies each reader once (the porter is also a task owner); adding a department
  -- after issue notifies its people; removing a reader removes their access
  select count(*) into n from public.notifications where recipient_id = upo and kind = 'events.sheet_issued';
  select count(*) into v from public.notifications where recipient_id = uk1 and kind = 'events.sheet_issued';
  select count(*) into sc_i from public.notifications where recipient_id in (ubar, uk2) and kind = 'events.sheet_issued';
  if n <> 1 or v <> 1 or sc_i <> 0 then
    raise exception 'EVENTS SHEETS TEST FAILED: T16 issue notified porter % / kitchen % / bar and site 2 %', n, v, sc_i; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.ev_set_sheet_readers(org_a, e7, array[dk, dbar], array[upo]);
  reset role;
  select count(*), max(link) into n, txt from public.notifications where recipient_id = ubar and kind = 'events.sheet_issued';
  if n <> 1 or txt is distinct from '/app/ev-a-' || sfx || '/events/' || e7 || '/sheet'
     or (select count(*) from public.notifications where recipient_id in (upo, uk1) and kind = 'events.sheet_issued') <> 2
     or exists (select 1 from public.notifications where recipient_id = us and kind = 'events.sheet_issued') then
    raise exception 'EVENTS SHEETS TEST FAILED: T16 adding Bar notified bar % (%)', n, txt; end if;
  set local role authenticated;
  perform public.ev_set_sheet_readers(org_a, e7, array[dk, dbar], null);
  perform set_config('request.jwt.claims', c_po, true);
  select count(*) into n from public.ev_events;
  perform set_config('request.jwt.claims', c_bar, true);
  select count(*) into v from public.ev_events where id = e7;
  reset role;
  if n <> 0 or v <> 1 then raise exception 'EVENTS SHEETS TEST FAILED: T16 after removal porter % / bar %', n, v; end if;
  -- ...and while the event is reopened (provisional) a new reader is not told: they could not open it
  select count(*) into sc_i from public.notifications where recipient_id = upo and kind = 'events.sheet_issued';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_status(org_a, e7, 'provisional', null);
  perform set_config('request.jwt.claims', c_s, true);
  perform public.ev_set_sheet_readers(org_a, e7, array[dk, dbar], array[upo]);
  reset role;
  select count(*) into n from public.notifications where recipient_id = upo and kind = 'events.sheet_issued';
  if n <> sc_i then
    raise exception 'EVENTS SHEETS TEST FAILED: T16 a reader added while provisional was notified (% -> %)', sc_i, n; end if;
  -- Put e7 back as it was for the later tests: porter not a reader, event confirmed.
  set local role authenticated;
  perform public.ev_set_sheet_readers(org_a, e7, array[dk, dbar], null);
  perform set_config('request.jwt.claims', c_m, true);
  perform public.ev_set_status(org_a, e7, 'confirmed', null);
  reset role;
  npass := npass + 1;

  -- T17 Each email or PDF press is audited: who, which event and version, how; never contents
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.log_export(org_a, 'event_sheet', jsonb_build_object('event_id', e7, 'version', 1, 'via', 'email', 'title', 'EV readers'));
  reset role;
  select count(*), max(changes::text) into n, txt from public.audit_logs
  where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'event_sheet';
  if n <> 1 or txt::jsonb is distinct from jsonb_build_object('kind', 'event_sheet', 'event_id', e7, 'version', 1, 'via', 'email') then
    raise exception 'EVENTS SHEETS TEST FAILED: T17 audit rows % / %', n, txt; end if;
  perform set_config('request.jwt.claims', c_po, true);
  set local role authenticated;
  st := null;
  begin perform public.log_export(org_a, 'event_sheet', jsonb_build_object('event_id', e7, 'version', 1, 'via', 'pdf'));
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T17 porter logged a share (%)', st; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  foreach rep in array array[jsonb_build_object('event_id', e7, 'version', 1, 'via', 'fax'),
                             jsonb_build_object('event_id', e7, 'version', 9, 'via', 'pdf')] loop
    st := null;
    begin perform public.log_export(org_a, 'event_sheet', rep);
    exception when others then st := sqlstate; end;
    if st is distinct from 'P0001' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T17 % accepted (%)', rep, st; end if;
  end loop;
  reset role;
  if (select count(*) from public.audit_logs where organisation_id = org_a and entity_type = 'export') <> 1 then
    raise exception 'EVENTS SHEETS TEST FAILED: T17 refused shares were audited'; end if;
  npass := npass + 1;

  -- T18 events.menu: on the Head Chef template and its system roles; a team member without it
  -- cannot add a menu; anon has nothing
  if not exists (select 1 from public.role_template_permissions where role_key = 'head_chef' and permission_key = 'events.menu')
     or not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                    where r.organisation_id = org_a and r.key = 'head_chef' and rp.permission_key = 'events.menu') then
    raise exception 'EVENTS SHEETS TEST FAILED: T18 head chef template or role lacks events.menu'; end if;
  if exists (select 1 from public.role_template_permissions where role_key = 'team_member' and permission_key = 'events.menu') then
    raise exception 'EVENTS SHEETS TEST FAILED: T18 team member template holds events.menu'; end if;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, uhc, r.id from public.roles r where r.organisation_id = org_a and r.key = 'head_chef';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc from public.memberships m where m.organisation_id = org_a and m.user_id = uhc;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV menu', 'party', 'provisional', d0 + interval '4 days', d0 + interval '4 days 4 hours', 50)
  returning id into e8;
  p1 := org_a || '/' || e8 || '/' || uhc || '/menu-v1.pdf';
  p2 := org_a || '/' || e8 || '/' || uhc || '/menu-v2.png';
  -- the team member (a sheet writer without events.menu) cannot upload or add a menu
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st := null;
  begin insert into storage.objects (bucket_id, name, owner_id, metadata)
        values ('event-menus', org_a || '/' || e8 || '/' || us || '/mine.pdf', us::text, '{"mimetype":"application/pdf","size":100}');
  exception when others then st := sqlstate; end;
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T18 team member uploaded a menu file (%)', st; end if;
  st := null;
  begin perform public.ev_add_menu(org_a, e8, org_a || '/' || e8 || '/' || us || '/mine.pdf', 'Menu');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T18 team member added a menu (%)', st; end if;
  if has_table_privilege('anon', 'public.ev_menus', 'select') or has_table_privilege('anon', 'public.ev_menus', 'insert') then
    raise exception 'EVENTS SHEETS TEST FAILED: T18 anon has access to ev_menus'; end if;
  set local role anon;
  st := null;
  begin perform 1 from public.ev_menus limit 1;
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T18 anon read ev_menus (%)', st; end if;
  npass := npass + 1;

  -- T19 Adding menus: the head chef uploads into their own folder and adds versions 1 and 2;
  -- other folders, other events, wrong types or sizes, reused files, a 21st version and closed
  -- events are refused
  perform set_config('request.jwt.claims', c_hc, true);
  set local role authenticated;
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', p1, uhc::text, '{"mimetype":"application/pdf","size":204800}'),
         ('event-menus', p2, uhc::text, '{"mimetype":"image/png","size":10485760}');
  v := public.ev_add_menu(org_a, e8, p1, ' Summer menu.pdf ');
  n := public.ev_add_menu(org_a, e8, p2, 'Summer menu (final).png');
  if v <> 1 or n <> 2 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T19 versions % / %', v, n; end if;
  -- uploading into someone else's folder is refused by the bucket
  st := null;
  begin insert into storage.objects (bucket_id, name, owner_id, metadata)
        values ('event-menus', org_a || '/' || e8 || '/' || us || '/x.pdf', uhc::text, '{"mimetype":"application/pdf","size":100}');
  exception when others then st := sqlstate; end;
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T19 uploaded into another folder (%)', st; end if;
  -- the other event's folder (e3 is a confirmed event at site 1) is fine to upload to, but not to add to e8
  px := org_a || '/' || e3 || '/' || uhc || '/other-event.pdf';
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', px, uhc::text, '{"mimetype":"application/pdf","size":100}');
  reset role;
  select sheet_changed_at into sc from public.ev_events where id = e8;
  if sc is null then raise exception 'EVENTS SHEETS TEST FAILED: T19 adding a menu did not mark the sheet changed'; end if;
  select file_name, mime_type, size_bytes, uploaded_by into txt, st, n, mid from public.ev_menus where event_id = e8 and version = 1;
  if txt is distinct from 'Summer menu.pdf' or st is distinct from 'application/pdf' or n is distinct from 204800 or mid is distinct from uhc then
    raise exception 'EVENTS SHEETS TEST FAILED: T19 stored % / % / % / %', txt, st, n, mid; end if;
  -- fixture objects that the bucket rules would not let the head chef create (test setup only)
  insert into storage.objects (bucket_id, name, owner_id, metadata) values
    ('event-menus', org_a || '/' || e8 || '/' || us || '/someone-else.pdf', us::text, '{"mimetype":"application/pdf","size":100}'),
    ('event-menus', org_a || '/' || e8 || '/' || uhc || '/notes.txt', uhc::text, '{"mimetype":"text/plain","size":100}'),
    ('event-menus', org_a || '/' || e8 || '/' || uhc || '/huge.pdf', uhc::text, '{"mimetype":"application/pdf","size":10485761}'),
    ('event-menus', org_a || '/' || e6 || '/' || uhc || '/cancelled.pdf', uhc::text, '{"mimetype":"application/pdf","size":100}');
  perform set_config('request.jwt.claims', c_hc, true);
  set local role authenticated;
  for n in 1..7 loop
    msg := null; st := null; txt := null;
    begin
      if n = 1 then perform public.ev_add_menu(org_a, e8, org_a || '/' || e8 || '/' || us || '/someone-else.pdf', 'Menu');
      elsif n = 2 then perform public.ev_add_menu(org_a, e8, px, 'Menu');
      elsif n = 3 then perform public.ev_add_menu(org_a, e8, org_a || '/' || e8 || '/' || uhc || '/never-uploaded.pdf', 'Menu');
      elsif n = 4 then perform public.ev_add_menu(org_a, e8, org_a || '/' || e8 || '/' || uhc || '/notes.txt', 'Menu');
      elsif n = 5 then perform public.ev_add_menu(org_a, e8, org_a || '/' || e8 || '/' || uhc || '/huge.pdf', 'Menu');
      elsif n = 6 then perform public.ev_add_menu(org_a, e8, p1, 'Menu again');
      else perform public.ev_add_menu(org_a, e6, org_a || '/' || e6 || '/' || uhc || '/cancelled.pdf', 'Menu');
      end if;
    exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate, txt = pg_exception_detail; end;
    if st is distinct from 'P0001' or coalesce(txt, '') <> ''
       or (n in (1, 2, 3) and msg is distinct from 'This file was not uploaded for this event. Upload it again.')
       or (n in (4, 5) and msg is distinct from 'Attach a PDF, JPEG, PNG or WebP file of up to 10 MB.')
       or (n = 6 and msg is distinct from 'This file has already been added.')
       or (n = 7 and msg is distinct from 'This event is closed. Reopen it before changing it.') then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T19 refusal % gave % / % / %', n, st, msg, txt; end if;
  end loop;
  -- the other business's owner cannot add a menu to organisation A's event through their own business
  perform set_config('request.jwt.claims', c_b, true);
  st := null;
  begin perform public.ev_add_menu(org_b, e8, p1, 'Menu');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T19 other business added a menu (%)', st; end if;
  if (select count(*) from public.ev_menus where event_id = e8) <> 2 then
    raise exception 'EVENTS SHEETS TEST FAILED: T19 refused adds left % menus', (select count(*) from public.ev_menus where event_id = e8); end if;
  -- a 21st version is refused (20 versions stored directly as fixture rows)
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV menu cap', 'party', 'provisional', d0 + interval '5 days', d0 + interval '5 days 4 hours', 50)
  returning id into e9;
  insert into public.ev_menus (organisation_id, event_id, version, file_path, file_name, mime_type, size_bytes, uploaded_by)
  select org_a, e9, g, org_a || '/' || e9 || '/' || uhc || '/v' || g || '.pdf', 'v' || g, 'application/pdf', 100, uhc
  from generate_series(1, 20) g;
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', org_a || '/' || e9 || '/' || uhc || '/v21.pdf', uhc::text, '{"mimetype":"application/pdf","size":100}');
  perform set_config('request.jwt.claims', c_hc, true);
  set local role authenticated;
  msg := null; st := null;
  begin perform public.ev_add_menu(org_a, e9, org_a || '/' || e9 || '/' || uhc || '/v21.pdf', 'v21');
  exception when others then msg := sqlerrm; st := sqlstate; end;
  reset role;
  if msg is distinct from 'An event can have up to 20 menu versions.' or st is distinct from 'P0001' then
    raise exception 'EVENTS SHEETS TEST FAILED: T19 21st version gave % / %', st, msg; end if;
  npass := npass + 1;

  -- T20 Who sees menus: sheet writers and menu holders see every version; view-only members and
  -- readers see current versions once the event is confirmed; other businesses see nothing.
  -- The files follow the same rule.
  perform set_config('request.jwt.claims', c_vo, true);
  set local role authenticated;
  select count(*) into n from public.ev_menus where event_id = e8;
  select count(*) into v from storage.objects where bucket_id = 'event-menus' and name in (p1, p2);
  reset role;
  if n <> 0 or v <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T20 view-only sees % menus / % files while provisional', n, v; end if;
  -- the team member is given events.menu: uploads version 3 after confirmation, then withdraws it
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r.id, 'events.menu' from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_sheet(org_a, e8, '[{"section":"food","description":"Three courses","quantity":50}]', '[]');
  perform public.ev_set_status(org_a, e8, 'confirmed', null);
  perform public.ev_set_sheet_readers(org_a, e8, array[]::uuid[], array[upo]);
  p3 := org_a || '/' || e8 || '/' || us || '/menu-v3.webp';
  perform set_config('request.jwt.claims', c_s, true);
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', p3, us::text, '{"mimetype":"image/webp","size":5000}');
  v := public.ev_add_menu(org_a, e8, p3, 'Draft menu.webp');
  select id into mid from public.ev_menus where event_id = e8 and version = 3;
  perform public.ev_withdraw_menu(org_a, mid);
  select count(*) into n from public.ev_menus where event_id = e8;
  select count(*) into sc_i from storage.objects where bucket_id = 'event-menus' and name in (p1, p2, p3);
  reset role;
  if v <> 3 or n <> 3 or sc_i <> 3 then raise exception 'EVENTS SHEETS TEST FAILED: T20 writer version % sees % menus / % files', v, n, sc_i; end if;
  if (select withdrawn_by from public.ev_menus where id = mid) is distinct from us then
    raise exception 'EVENTS SHEETS TEST FAILED: T20 withdrawal not recorded'; end if;
  foreach txt in array array[c_vo, c_po] loop
    perform set_config('request.jwt.claims', txt, true);
    set local role authenticated;
    select count(*), min(version), max(version) into n, v, sc_i from public.ev_menus where event_id = e8;
    select count(*) into f2v from storage.objects where bucket_id = 'event-menus' and name in (p1, p2, p3);
    select count(*) into lo_n from storage.objects where bucket_id = 'event-menus' and name = p3;
    reset role;
    if n <> 2 or v <> 1 or sc_i <> 2 or f2v <> 2 or lo_n <> 0 then
      raise exception 'EVENTS SHEETS TEST FAILED: T20 % sees % menus (v% to v%) / % files / withdrawn file %', txt, n, v, sc_i, f2v, lo_n; end if;
  end loop;
  -- people with no route to the event: the bar reader (not on e8), the site 2 writer, the other business
  foreach txt in array array[c_bar, c_s2, c_b] loop
    perform set_config('request.jwt.claims', txt, true);
    set local role authenticated;
    select count(*) into n from public.ev_menus;
    select count(*) into v from storage.objects where bucket_id = 'event-menus';
    reset role;
    if n <> 0 or v <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T20 % sees % menus / % files', txt, n, v; end if;
  end loop;
  npass := npass + 1;

  -- T21 The issued sheet records the current menu; withdrawing it changes what the next issue
  -- records; only the uploader or an events manager can withdraw
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  v := public.ev_issue_sheet(org_a, e8, null);
  reset role;
  select snapshot into snap from public.ev_sheet_versions where event_id = e8 and version = v;
  if snap -> 'menu' ->> 'version' is distinct from '2' or snap -> 'menu' ->> 'file_name' is distinct from 'Summer menu (final).png'
     or snap -> 'menu' ->> 'id' is distinct from (select id::text from public.ev_menus where event_id = e8 and version = 2)
     or snap -> 'fields' is null or snap -> 'lines' -> 0 ->> 'description' is distinct from 'Three courses' then
    raise exception 'EVENTS SHEETS TEST FAILED: T21 first snapshot menu % / lines %', snap -> 'menu', snap -> 'lines'; end if;
  -- the readers fixture: the named reader was told about the issue (Task 8 behaviour kept)
  if (select count(*) from public.notifications where recipient_id = upo and kind = 'events.sheet_issued' and link like '%' || e8 || '%') <> 1 then
    raise exception 'EVENTS SHEETS TEST FAILED: T21 reader not notified of the issue'; end if;
  select id into mid from public.ev_menus where event_id = e8 and version = 2;
  -- the team member (events.menu, not the uploader, no events.manage) cannot withdraw version 2
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_withdraw_menu(org_a, mid);
  exception when others then st := sqlstate; end;
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T21 non-uploader withdrew a menu (%)', st; end if;
  -- the other business's owner cannot either
  perform set_config('request.jwt.claims', c_b, true);
  st := null;
  begin perform public.ev_withdraw_menu(org_b, mid);
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T21 other business withdrew a menu (%)', st; end if;
  update public.ev_events set sheet_changed_at = null where id = e8;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_withdraw_menu(org_a, mid);
  msg := null; st := null;
  begin perform public.ev_withdraw_menu(org_a, mid);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'This menu version is already withdrawn.' or st is distinct from 'P0001' then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T21 second withdrawal gave % / %', st, msg; end if;
  if (select sheet_changed_at from public.ev_events where id = e8) is null then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T21 withdrawal did not mark the sheet changed'; end if;
  v := public.ev_issue_sheet(org_a, e8, 'Menu version 2 withdrawn');
  reset role;
  select snapshot into snap from public.ev_sheet_versions where event_id = e8 and version = v;
  if v <> 2 or snap -> 'menu' ->> 'version' is distinct from '1' then
    raise exception 'EVENTS SHEETS TEST FAILED: T21 second snapshot (v%) menu %', v, snap -> 'menu'; end if;
  -- the first issued version is unchanged, and a sheet with no current menu records null
  if (select snapshot -> 'menu' ->> 'version' from public.ev_sheet_versions where event_id = e8 and version = 1) is distinct from '2' then
    raise exception 'EVENTS SHEETS TEST FAILED: T21 the first issued version changed'; end if;
  if (select snapshot -> 'menu' from public.ev_sheet_versions where event_id = e7 and version = 1) is distinct from 'null'::jsonb then
    raise exception 'EVENTS SHEETS TEST FAILED: T21 a sheet without a menu recorded %',
      (select snapshot -> 'menu' from public.ev_sheet_versions where event_id = e7 and version = 1); end if;
  -- menu rows cannot be rewritten, even by their owner (only withdrawal, through the function)
  perform set_config('request.jwt.claims', c_hc, true);
  set local role authenticated;
  st := null;
  begin update public.ev_menus set file_name = 'Changed' where event_id = e8;
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T21 direct update allowed (%)', st; end if;
  npass := npass + 1;

  -- T22 Database rules: the line position constraint is checked per statement unless a save
  -- defers it; the template-line cleaner needs no definer rights; every write function checks
  -- permission before it locks the event and again once it holds the lock (the event may have
  -- moved property in between); every Owner role and the Owner template hold events.menu
  if (select condeferrable and not condeferred from pg_constraint
      where conname = 'ev_sheet_lines_event_id_position_key') is distinct from true then
    raise exception 'EVENTS SHEETS TEST FAILED: T22 position constraint is not deferrable initially immediate'; end if;
  if (select p.prosecdef from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
      where ns.nspname = 'private' and p.proname = 'ev_clean_template_lines') is distinct from false then
    raise exception 'EVENTS SHEETS TEST FAILED: T22 ev_clean_template_lines is security definer'; end if;
  foreach fn in array array['public.ev_save_sheet(uuid,uuid,jsonb,jsonb)', 'public.ev_apply_template(uuid,uuid,uuid)',
                            'public.ev_save_field_values(uuid,uuid,jsonb)', 'public.ev_add_menu(uuid,uuid,text,text)',
                            'public.ev_set_sheet_readers(uuid,uuid,uuid[],uuid[])'] loop
    def := pg_get_functiondef(fn::regprocedure);
    txt := case when fn like 'public.ev_add_menu%' then 'private.ev_can_attach_menu(' else 'private.ev_can_write_sheet(' end;
    if strpos(def, 'for update') = 0 or strpos(def, txt) = 0 or strpos(def, txt) > strpos(def, 'for update')
       or strpos(substr(def, strpos(def, 'for update')), txt) = 0 then
      raise exception 'EVENTS SHEETS TEST FAILED: T22 % does not check, lock, then check again', fn; end if;
  end loop;
  if not exists (select 1 from public.role_template_permissions where role_key = 'owner' and permission_key = 'events.menu')
     or exists (select 1 from public.roles r where r.key = 'owner' and r.is_system
                and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'events.menu')) then
    raise exception 'EVENTS SHEETS TEST FAILED: T22 an Owner role or the Owner template lacks events.menu'; end if;
  npass := npass + 1;

  -- T23 A role with only events.menu opens the events at its property, provisional ones included,
  -- and can attach a menu there; a role with only events.sheets reads the spaces and tasks at its
  -- property. Neither sees site 2.
  insert into public.roles (organisation_id, key, name, is_system) values (org_a, 'ev_menu_only', 'EV menu only', false) returning id into r_vo;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_vo, 'events.menu');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, umo, r_vo);
  insert into public.roles (organisation_id, key, name, is_system) values (org_a, 'ev_sheets_only', 'EV sheets only', false) returning id into r_vo;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_vo, 'events.sheets');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uso, r_vo);
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m.id, loc from public.memberships m where m.organisation_id = org_a and m.user_id in (umo, uso);
  insert into public.ev_spaces (organisation_id, location_id, name) values (org_a, loc, 'EV hall') returning id into sp1;
  insert into public.ev_spaces (organisation_id, location_id, name) values (org_a, loc2, 'EV far hall') returning id into sp2;
  perform set_config('request.jwt.claims', c_mo, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id in (e2, e3);
  select count(*) into v from public.ev_events where id = e4;
  if n <> 2 or v <> 0 then reset role; raise exception 'EVENTS SHEETS TEST FAILED: T23 menu-only sees % events at site 1 / % at site 2', n, v; end if;
  px := org_a || '/' || e2 || '/' || umo || '/provisional-menu.pdf';
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', px, umo::text, '{"mimetype":"application/pdf","size":100}');
  v := public.ev_add_menu(org_a, e2, px, 'Provisional menu.pdf');
  -- the menu-only role still cannot write the sheet
  st := null;
  begin perform public.ev_save_sheet(org_a, e2, '[]', '[]');
  exception when others then st := sqlstate; end;
  reset role;
  if v <> 1 or st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T23 menu-only added version % / wrote sheet (%)', v, st; end if;
  perform set_config('request.jwt.claims', c_so, true);
  set local role authenticated;
  select count(*) into n from public.ev_spaces where id in (sp1, sp2);
  select count(*) into v from public.ev_spaces where id = sp1;
  select count(*) into sc_i from public.ev_tasks where event_id = e1;
  select count(*) into f2v from public.ev_events where id = e4;
  reset role;
  if n <> 1 or v <> 1 or sc_i <> 1 or f2v <> 0 then
    raise exception 'EVENTS SHEETS TEST FAILED: T23 sheets-only sees % spaces (site 1 %), % tasks, % site 2 events', n, v, sc_i, f2v; end if;
  npass := npass + 1;

  -- T24 Refusals: a reader loses the sheet when the event is cancelled; more than 50 people; a
  -- version that is not a whole number in the share audit; a quantity or price that is not a
  -- whole number in a sheet save
  perform set_config('request.jwt.claims', c_bar, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id = e7;
  perform set_config('request.jwt.claims', c_m, true);
  perform public.ev_set_status(org_a, e7, 'cancelled', 'Client cancelled');
  perform set_config('request.jwt.claims', c_bar, true);
  select count(*) into v from public.ev_events where id = e7;
  select count(*) into sc_i from public.ev_sheet_versions where event_id = e7;
  reset role;
  if n <> 1 or v <> 0 or sc_i <> 0 then
    raise exception 'EVENTS SHEETS TEST FAILED: T24 bar reader sees e7 % before / % after cancel (% versions)', n, v, sc_i; end if;
  select array_agg(gen_random_uuid()) into ids from generate_series(1, 51);
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  msg := null; st := null;
  begin perform public.ev_set_sheet_readers(org_a, e8, array[]::uuid[], ids);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'Choose up to 20 departments and 50 people.' or st is distinct from 'P0001' then
    reset role; raise exception 'EVENTS SHEETS TEST FAILED: T24 51 people gave % / %', st, msg; end if;
  foreach txt in array array['abc', '1.5', '', ' 1', '1e2', '-1', '9999999'] loop
    msg := null; st := null;
    begin perform public.log_export(org_a, 'event_sheet', jsonb_build_object('event_id', e8, 'version', txt, 'via', 'pdf'));
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg is distinct from 'Choose an issued version of this sheet.' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T24 share version "%" gave % / %', txt, st, msg; end if;
  end loop;
  foreach rep in array array['{"section":"food","description":"Soup","quantity":"abc"}'::jsonb,
                             '{"section":"food","description":"Soup","quantity":"1e3"}'::jsonb,
                             '{"section":"food","description":"Soup","quantity":1.5}'::jsonb,
                             '{"section":"food","description":"Soup","quantity":9999999}'::jsonb] loop
    msg := null; st := null;
    begin perform public.ev_save_sheet(org_a, e8, jsonb_build_array(rep), '[]');
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg not like 'Line 1 is not valid%' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T24 quantity % gave % / %', rep -> 'quantity', st, msg; end if;
  end loop;
  perform set_config('request.jwt.claims', c_m, true);
  foreach rep in array array['{"section":"food","description":"Soup","unit_price_pence":"abc"}'::jsonb,
                             '{"section":"food","description":"Soup","unit_price_pence":123456789}'::jsonb] loop
    msg := null; st := null;
    begin perform public.ev_save_sheet(org_a, e8, jsonb_build_array(rep), '[]');
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg not like 'Line 1 is not valid%' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS TEST FAILED: T24 price % gave % / %', rep -> 'unit_price_pence', st, msg; end if;
  end loop;
  reset role;
  npass := npass + 1;

  -- T25 Isolation once every new table holds organisation A rows: A's owner sees them (the
  -- positive control) and the other business's owner sees none
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select (select count(*) from public.ev_fields where organisation_id = org_a)
       * (select count(*) from public.ev_event_field_values where organisation_id = org_a)
       * (select count(*) from public.ev_sheet_templates where organisation_id = org_a)
       * (select count(*) from public.ev_sheet_readers where organisation_id = org_a)
       * (select count(*) from public.ev_menus where organisation_id = org_a)
       * (select count(*) from public.ev_sheet_versions where organisation_id = org_a) into n;
  perform set_config('request.jwt.claims', c_b, true);
  select (select count(*) from public.ev_fields where organisation_id = org_a)
       + (select count(*) from public.ev_event_field_values)
       + (select count(*) from public.ev_sheet_templates)
       + (select count(*) from public.ev_sheet_readers)
       + (select count(*) from public.ev_menus)
       + (select count(*) from public.ev_sheet_versions where organisation_id = org_a) into v;
  reset role;
  if n = 0 or v <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T25 owner A product % / other business sees % rows', n, v; end if;
  npass := npass + 1;

  raise exception 'EVENTS SHEETS TESTS PASSED (%/25)', npass;
end
$t$;
