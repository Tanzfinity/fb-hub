-- Taventra Hub tests: events.sheets permission, field / template tables and their read rules.
-- T01 isolation, T02 nothing for anon, T03 no direct writes, T04 what a sheet writer sees,
-- T05 extra fields, T06 field answers, T07 templates.
-- Self-rolling-back. success -> "EVENTS SHEETS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; uv: supervisor at site 1; us: team member (given
  -- events.sheets in the fixture) at site 1; us2: the same at site 2 only; ub: owner of another
  -- organisation; uvo: view-only member (events.view without events.sheets) at site 1
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uvo uuid := gen_random_uuid(); mvo uuid; r_vo uuid; e1 uuid; e2 uuid; e3 uuid; e4 uuid; f1 uuid; tn text; sc_i int; f2 uuid; tp uuid; msg text; st text; sc timestamptz; txt text;
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mv uuid; ms uuid; ms2 uuid;
  hall uuid; garden uuid; far uuid; ev1 uuid; ev2 uuid; ev3 uuid; past uuid; t1 uuid; t2 uuid;
  n int; ok boolean; npass int := 0; v int; rep jsonb; snap jsonb;
  d0 timestamptz := date_trunc('day', now()) + interval '5 days 18 hours';
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s2 text := json_build_object('sub', us2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_vo text := json_build_object('sub', uvo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ev-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uv, us, us2, ub, uvo]) as x;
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
  select org_a, x.u, r.id from (values (um, 'manager'), (uv, 'supervisor'), (us, 'team_member'), (us2, 'team_member')) x(u, k)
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
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ms2 from public.memberships where organisation_id = org_a and user_id = us2;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, mv, loc), (org_a, ms, loc), (org_a, ms2, loc2);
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

  -- T01 The other business's owner sees nothing of organisation A in the three new tables
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.ev_fields where organisation_id = org_a)
       + (select count(*) from public.ev_event_field_values)
       + (select count(*) from public.ev_sheet_templates) into n;
  reset role;
  if n <> 0 then raise exception 'EVENTS SHEETS TEST FAILED: T01 other business sees % rows', n; end if;
  npass := npass + 1;

  -- T02 Nothing for anon
  for tn in select unnest(array['ev_fields', 'ev_event_field_values', 'ev_sheet_templates']) loop
    if has_table_privilege('anon', 'public.' || tn, 'select') or has_table_privilege('anon', 'public.' || tn, 'insert') then
      raise exception 'EVENTS SHEETS TEST FAILED: T02 anon has access to %', tn;
    end if;
  end loop;
  npass := npass + 1;

  -- T03 No direct writes, even for the owner and a manager
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  for tn in select unnest(array['ev_fields', 'ev_event_field_values', 'ev_sheet_templates']) loop
    ok := false;
    begin
      if tn = 'ev_fields' then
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
  delete from public.ev_fields where organisation_id = org_a and name like 'Filler %';
  -- a sheet writer cannot add fields
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_save_field(org_a, null, 'Writer field');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS TEST FAILED: T05 writer added a field (%)', st; end if;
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
  npass := npass + 1;

  raise exception 'EVENTS SHEETS TESTS PASSED (%/7)', npass;
end
$t$;
