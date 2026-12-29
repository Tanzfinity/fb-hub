-- Taventra Hub tests: event menus and the later Events hardening (split from events_sheets_test.sql
-- on 06/12/2026 so that each file can be run whole). T18 events.menu permission, T19 adding menu
-- versions, T20 who sees menus and their files, T21 menus on issued sheets and withdrawal, T22
-- database rules (constraint timing, lock then re-check, Owner roles hold events.menu and no allergen
-- manage/approve permission outside demo businesses), T23 menu-only and sheets-only roles (rooms
-- included), T24 reader limits and refusals (a reader loses the sheet when the event is reopened or
-- cancelled), T25 isolation across every table once all hold rows, T26 menu holders see issued
-- sheets of confirmed and completed events only; writers see every issued sheet.
-- Self-rolling-back. success -> "EVENTS SHEETS MENUS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; us: team member (given events.sheets in the fixture) at
  -- site 1; us2: the same at site 2 only; ub: owner of another organisation; uvo: view-only member
  -- (events.view only) at site 1; readers (a role with no events permission): ubar in the Bar at
  -- site 1, upo porter at site 1 with no department; uhc head chef at site 1; umo: a custom role
  -- with only events.menu at site 1; uso: only events.sheets at site 1
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uvo uuid := gen_random_uuid(); ubar uuid := gen_random_uuid(); upo uuid := gen_random_uuid();
  uhc uuid := gen_random_uuid(); umo uuid := gen_random_uuid(); uso uuid := gen_random_uuid();
  -- e1 enquiry with a task, e2 provisional, e3 confirmed (site 1); e4 enquiry at site 2; e6
  -- cancelled; e7 confirmed with an issued sheet read by the Bar; e8 menus; e9 version cap;
  -- e10 / e11 issued then reopened / cancelled (T26)
  e1 uuid; e2 uuid; e3 uuid; e4 uuid; e6 uuid; e7 uuid; e8 uuid; e9 uuid; e10 uuid; e11 uuid;
  mid uuid; p1 text; p2 text; p3 text; px text; lo_n int; sp1 uuid; sp2 uuid; fn text; def text;
  r_none uuid; r_vo uuid; dbar uuid; f1 uuid; ids uuid[]; mm uuid; ms uuid; ms2 uuid; mvo uuid;
  msg text; st text; sc timestamptz; sc_i int; f2v int; txt text;
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid;
  n int; npass int := 0; v int; rep jsonb; snap jsonb;
  d0 timestamptz := date_trunc('day', now()) + interval '5 days 18 hours';
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s2 text := json_build_object('sub', us2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_vo text := json_build_object('sub', uvo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_bar text := json_build_object('sub', ubar, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_po text := json_build_object('sub', upo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_hc text := json_build_object('sub', uhc, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_mo text := json_build_object('sub', umo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_so text := json_build_object('sub', uso, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'evm-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, us2, ub, uvo, ubar, upo, uhc, umo, uso]) as x;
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

  -- Data (inserted as the table owner where no write function is under test)
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV enquiry', 'party', 'enquiry', d0, d0 + interval '4 hours', 20) returning id into e1;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV provisional', 'party', 'provisional', d0, d0 + interval '4 hours', 20) returning id into e2;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at)
  values (org_a, loc, 'EV confirmed', 'party', 'confirmed', d0, d0 + interval '4 hours', 20, now()) returning id into e3;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc2, 'EV site 2 enquiry', 'party', 'enquiry', d0, d0 + interval '4 hours', 20) returning id into e4;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, cancelled_at, cancelled_reason)
  values (org_a, loc, 'EV cancelled', 'party', 'cancelled', d0, d0 + interval '4 hours', 20, now(), 'Client cancelled') returning id into e6;
  insert into public.ev_tasks (organisation_id, event_id, title, due_on) values (org_a, e1, 'Book florist', current_date + 3);
  insert into public.ev_fields (organisation_id, name, position) values (org_a, 'Cake', 0) returning id into f1;
  insert into public.ev_event_field_values (event_id, field_id, organisation_id, value) values (e3, f1, org_a, 'None');
  insert into public.ev_sheet_templates (organisation_id, name, field_values, lines) values (org_a, 'Wedding', jsonb_build_object(f1::text, 'x'), '[]'::jsonb);
  insert into public.ev_fields (organisation_id, name, position) values (org_b, 'Cake', 0);
  -- Readers: a role with no events permission; the Bar is at site 1; the porter has no department.
  -- e7 is confirmed at site 1 with one line and an issued sheet (no menu) that the Bar reads.
  insert into public.roles (organisation_id, key, name, is_system) values (org_a, 'ev_none', 'EV no events', false)
  returning id into r_none;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x, r_none from unnest(array[ubar, upo]) x;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into dbar;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, x.d from (values (ubar, dbar), (upo, null::uuid)) x(u, d)
  join public.memberships m on m.organisation_id = org_a and m.user_id = x.u;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV readers', 'party', 'provisional', d0 + interval '3 days', d0 + interval '3 days 4 hours', 30)
  returning id into e7;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_sheet(org_a, e7, '[{"section":"food","description":"Buffet","quantity":30,"unit_price_pence":900}]', '[{"guest_label":"Table 2","requirement":"Coeliac"}]');
  perform public.ev_set_sheet_readers(org_a, e7, array[dbar], null);
  perform public.ev_set_status(org_a, e7, 'confirmed', null);
  perform public.ev_issue_sheet(org_a, e7, null);
  reset role;

  -- T18 events.menu: on the Head Chef template and its system roles; a team member without it
  -- cannot add a menu; anon has nothing
  if not exists (select 1 from public.role_template_permissions where role_key = 'head_chef' and permission_key = 'events.menu')
     or not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                    where r.organisation_id = org_a and r.key = 'head_chef' and rp.permission_key = 'events.menu') then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T18 head chef template or role lacks events.menu'; end if;
  if exists (select 1 from public.role_template_permissions where role_key = 'team_member' and permission_key = 'events.menu') then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T18 team member template holds events.menu'; end if;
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
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T18 team member uploaded a menu file (%)', st; end if;
  st := null;
  begin perform public.ev_add_menu(org_a, e8, org_a || '/' || e8 || '/' || us || '/mine.pdf', 'Menu');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T18 team member added a menu (%)', st; end if;
  if has_table_privilege('anon', 'public.ev_menus', 'select') or has_table_privilege('anon', 'public.ev_menus', 'insert') then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T18 anon has access to ev_menus'; end if;
  set local role anon;
  st := null;
  begin perform 1 from public.ev_menus limit 1;
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T18 anon read ev_menus (%)', st; end if;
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
  if v <> 1 or n <> 2 then reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 versions % / %', v, n; end if;
  -- uploading into someone else's folder is refused by the bucket
  st := null;
  begin insert into storage.objects (bucket_id, name, owner_id, metadata)
        values ('event-menus', org_a || '/' || e8 || '/' || us || '/x.pdf', uhc::text, '{"mimetype":"application/pdf","size":100}');
  exception when others then st := sqlstate; end;
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 uploaded into another folder (%)', st; end if;
  -- the other event's folder (e3 is a confirmed event at site 1) is fine to upload to, but not to add to e8
  px := org_a || '/' || e3 || '/' || uhc || '/other-event.pdf';
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', px, uhc::text, '{"mimetype":"application/pdf","size":100}');
  reset role;
  select sheet_changed_at into sc from public.ev_events where id = e8;
  if sc is null then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 adding a menu did not mark the sheet changed'; end if;
  select file_name, mime_type, size_bytes, uploaded_by into txt, st, n, mid from public.ev_menus where event_id = e8 and version = 1;
  if txt is distinct from 'Summer menu.pdf' or st is distinct from 'application/pdf' or n is distinct from 204800 or mid is distinct from uhc then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 stored % / % / % / %', txt, st, n, mid; end if;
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
      reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 refusal % gave % / % / %', n, st, msg, txt; end if;
  end loop;
  -- the other business's owner cannot add a menu to organisation A's event through their own business
  perform set_config('request.jwt.claims', c_b, true);
  st := null;
  begin perform public.ev_add_menu(org_b, e8, p1, 'Menu');
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 other business added a menu (%)', st; end if;
  if (select count(*) from public.ev_menus where event_id = e8) <> 2 then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 refused adds left % menus', (select count(*) from public.ev_menus where event_id = e8); end if;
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
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T19 21st version gave % / %', st, msg; end if;
  npass := npass + 1;

  -- T20 Who sees menus: sheet writers and menu holders see every version; view-only members and
  -- readers see current versions once the event is confirmed; other businesses see nothing.
  -- The files follow the same rule.
  perform set_config('request.jwt.claims', c_vo, true);
  set local role authenticated;
  select count(*) into n from public.ev_menus where event_id = e8;
  select count(*) into v from storage.objects where bucket_id = 'event-menus' and name in (p1, p2);
  reset role;
  if n <> 0 or v <> 0 then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T20 view-only sees % menus / % files while provisional', n, v; end if;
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
  if v <> 3 or n <> 3 or sc_i <> 3 then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T20 writer version % sees % menus / % files', v, n, sc_i; end if;
  if (select withdrawn_by from public.ev_menus where id = mid) is distinct from us then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T20 withdrawal not recorded'; end if;
  foreach txt in array array[c_vo, c_po] loop
    perform set_config('request.jwt.claims', txt, true);
    set local role authenticated;
    select count(*), min(version), max(version) into n, v, sc_i from public.ev_menus where event_id = e8;
    select count(*) into f2v from storage.objects where bucket_id = 'event-menus' and name in (p1, p2, p3);
    select count(*) into lo_n from storage.objects where bucket_id = 'event-menus' and name = p3;
    reset role;
    if n <> 2 or v <> 1 or sc_i <> 2 or f2v <> 2 or lo_n <> 0 then
      raise exception 'EVENTS SHEETS MENUS TEST FAILED: T20 % sees % menus (v% to v%) / % files / withdrawn file %', txt, n, v, sc_i, f2v, lo_n; end if;
  end loop;
  -- people with no route to the event: the bar reader (not on e8), the site 2 writer, the other business
  foreach txt in array array[c_bar, c_s2, c_b] loop
    perform set_config('request.jwt.claims', txt, true);
    set local role authenticated;
    select count(*) into n from public.ev_menus;
    select count(*) into v from storage.objects where bucket_id = 'event-menus';
    reset role;
    if n <> 0 or v <> 0 then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T20 % sees % menus / % files', txt, n, v; end if;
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
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 first snapshot menu % / lines %', snap -> 'menu', snap -> 'lines'; end if;
  -- the readers fixture: the named reader was told about the issue (Task 8 behaviour kept)
  if (select count(*) from public.notifications where recipient_id = upo and kind = 'events.sheet_issued' and link like '%' || e8 || '%') <> 1 then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 reader not notified of the issue'; end if;
  select id into mid from public.ev_menus where event_id = e8 and version = 2;
  -- the team member (events.menu, not the uploader, no events.manage) cannot withdraw version 2
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st := null;
  begin perform public.ev_withdraw_menu(org_a, mid);
  exception when others then st := sqlstate; end;
  if st is distinct from '42501' then reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 non-uploader withdrew a menu (%)', st; end if;
  -- the other business's owner cannot either
  perform set_config('request.jwt.claims', c_b, true);
  st := null;
  begin perform public.ev_withdraw_menu(org_b, mid);
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 other business withdrew a menu (%)', st; end if;
  update public.ev_events set sheet_changed_at = null where id = e8;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_withdraw_menu(org_a, mid);
  msg := null; st := null;
  begin perform public.ev_withdraw_menu(org_a, mid);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'This menu version is already withdrawn.' or st is distinct from 'P0001' then
    reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 second withdrawal gave % / %', st, msg; end if;
  if (select sheet_changed_at from public.ev_events where id = e8) is null then
    reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 withdrawal did not mark the sheet changed'; end if;
  v := public.ev_issue_sheet(org_a, e8, 'Menu version 2 withdrawn');
  reset role;
  select snapshot into snap from public.ev_sheet_versions where event_id = e8 and version = v;
  if v <> 2 or snap -> 'menu' ->> 'version' is distinct from '1' then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 second snapshot (v%) menu %', v, snap -> 'menu'; end if;
  -- the first issued version is unchanged, and a sheet with no current menu records null
  if (select snapshot -> 'menu' ->> 'version' from public.ev_sheet_versions where event_id = e8 and version = 1) is distinct from '2' then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 the first issued version changed'; end if;
  if (select snapshot -> 'menu' from public.ev_sheet_versions where event_id = e7 and version = 1) is distinct from 'null'::jsonb then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 a sheet without a menu recorded %',
      (select snapshot -> 'menu' from public.ev_sheet_versions where event_id = e7 and version = 1); end if;
  -- menu rows cannot be rewritten, even by their owner (only withdrawal, through the function)
  perform set_config('request.jwt.claims', c_hc, true);
  set local role authenticated;
  st := null;
  begin update public.ev_menus set file_name = 'Changed' where event_id = e8;
  exception when others then st := sqlstate; end;
  reset role;
  if st is distinct from '42501' then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T21 direct update allowed (%)', st; end if;
  npass := npass + 1;

  -- T22 Database rules: the line position constraint is checked per statement unless a save
  -- defers it; the template-line cleaner needs no definer rights; every write function checks
  -- permission before it locks the event and again once it holds the lock (the event may have
  -- moved property in between); every Owner role and the Owner template hold events.menu but not
  -- allergen manage/approve
  if (select condeferrable and not condeferred from pg_constraint
      where conname = 'ev_sheet_lines_event_id_position_key') is distinct from true then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T22 position constraint is not deferrable initially immediate'; end if;
  if (select p.prosecdef from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
      where ns.nspname = 'private' and p.proname = 'ev_clean_template_lines') is distinct from false then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T22 ev_clean_template_lines is security definer'; end if;
  foreach fn in array array['public.ev_save_sheet(uuid,uuid,jsonb,jsonb,uuid[],jsonb,jsonb)', 'public.ev_apply_template(uuid,uuid,uuid)',
                            'public.ev_save_field_values(uuid,uuid,jsonb)', 'public.ev_add_menu(uuid,uuid,text,text)',
                            'public.ev_set_sheet_readers(uuid,uuid,uuid[],uuid[])'] loop
    def := pg_get_functiondef(fn::regprocedure);
    txt := case when fn like 'public.ev_add_menu%' then 'private.ev_can_attach_menu(' else 'private.ev_can_write_sheet(' end;
    if strpos(def, 'for update') = 0 or strpos(def, txt) = 0 or strpos(def, txt) > strpos(def, 'for update')
       or strpos(substr(def, strpos(def, 'for update')), txt) = 0 then
      raise exception 'EVENTS SHEETS MENUS TEST FAILED: T22 % does not check, lock, then check again', fn; end if;
  end loop;
  if not exists (select 1 from public.role_template_permissions where role_key = 'owner' and permission_key = 'events.menu')
     or exists (select 1 from public.roles r where r.key = 'owner' and r.is_system
                and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'events.menu')) then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T22 an Owner role or the Owner template lacks events.menu'; end if;
  -- ...but no allergen manage/approve permission (owner decision 06/12/2026: those only on the demo
  -- business's Owner role): not on the Owner template, not on a new business's Owner role, not on
  -- any system Owner role outside demo businesses
  if exists (select 1 from public.role_template_permissions where role_key = 'owner'
             and permission_key in ('allergens.manage', 'allergens.approve'))
     or exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                join public.organisations o on o.id = r.organisation_id
                where r.key = 'owner' and r.is_system and not o.is_demo
                  and rp.permission_key in ('allergens.manage', 'allergens.approve'))
     or exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                where r.organisation_id = org_a and r.key = 'owner' and rp.permission_key in ('allergens.manage', 'allergens.approve')) then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T22 an Owner role or the Owner template holds allergen manage/approve'; end if;
  npass := npass + 1;

  -- T23 A role with only events.menu opens the events at its property, provisional ones included,
  -- and its rooms, and can attach a menu there; a role with only events.sheets reads the spaces and
  -- tasks at its property. Neither sees site 2.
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
  if n <> 2 or v <> 0 then reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T23 menu-only sees % events at site 1 / % at site 2', n, v; end if;
  px := org_a || '/' || e2 || '/' || umo || '/provisional-menu.pdf';
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', px, umo::text, '{"mimetype":"application/pdf","size":100}');
  v := public.ev_add_menu(org_a, e2, px, 'Provisional menu.pdf');
  -- the room shows on the event page: the menu-only role reads the spaces at its property only
  select count(*) into sc_i from public.ev_spaces where id = sp1;
  select count(*) into f2v from public.ev_spaces where id = sp2;
  if sc_i <> 1 or f2v <> 0 then reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T23 menu-only reads % site 1 / % site 2 spaces', sc_i, f2v; end if;
  -- the menu-only role still cannot write the sheet
  st := null;
  begin perform public.ev_save_sheet(org_a, e2, '[]', '[]');
  exception when others then st := sqlstate; end;
  reset role;
  if v <> 1 or st is distinct from '42501' then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T23 menu-only added version % / wrote sheet (%)', v, st; end if;
  perform set_config('request.jwt.claims', c_so, true);
  set local role authenticated;
  select count(*) into n from public.ev_spaces where id in (sp1, sp2);
  select count(*) into v from public.ev_spaces where id = sp1;
  select count(*) into sc_i from public.ev_tasks where event_id = e1;
  select count(*) into f2v from public.ev_events where id = e4;
  reset role;
  if n <> 1 or v <> 1 or sc_i <> 1 or f2v <> 0 then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T23 sheets-only sees % spaces (site 1 %), % tasks, % site 2 events', n, v, sc_i, f2v; end if;
  npass := npass + 1;

  -- T24 Refusals: a reader loses the sheet when the event is reopened (provisional or enquiry) and
  -- gets it back on re-confirmation, and loses it when the event is cancelled; more than 50 people; a
  -- version that is not a whole number in the share audit; a quantity or price that is not a
  -- whole number in a sheet save
  perform set_config('request.jwt.claims', c_bar, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id = e7;
  select count(*) into sc_i from public.ev_sheet_versions where event_id = e7;
  if n <> 1 or sc_i <> 1 then reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T24 bar reader sees e7 % / % versions while confirmed', n, sc_i; end if;
  foreach txt in array array['provisional', 'enquiry', 'confirmed'] loop
    perform set_config('request.jwt.claims', c_m, true);
    perform public.ev_set_status(org_a, e7, txt, null);
    perform set_config('request.jwt.claims', c_bar, true);
    select count(*) into v from public.ev_events where id = e7;
    select count(*) into sc_i from public.ev_sheet_versions where event_id = e7;
    if (txt = 'confirmed' and (v <> 1 or sc_i <> 1)) or (txt <> 'confirmed' and (v <> 0 or sc_i <> 0)) then
      reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T24 bar reader sees e7 % / % versions when %', v, sc_i, txt; end if;
  end loop;
  perform set_config('request.jwt.claims', c_m, true);
  perform public.ev_set_status(org_a, e7, 'cancelled', 'Client cancelled');
  perform set_config('request.jwt.claims', c_bar, true);
  select count(*) into v from public.ev_events where id = e7;
  select count(*) into sc_i from public.ev_sheet_versions where event_id = e7;
  reset role;
  if n <> 1 or v <> 0 or sc_i <> 0 then
    raise exception 'EVENTS SHEETS MENUS TEST FAILED: T24 bar reader sees e7 % before / % after cancel (% versions)', n, v, sc_i; end if;
  select array_agg(gen_random_uuid()) into ids from generate_series(1, 51);
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  msg := null; st := null;
  begin perform public.ev_set_sheet_readers(org_a, e8, array[]::uuid[], ids);
  exception when others then msg := sqlerrm; st := sqlstate; end;
  if msg is distinct from 'Choose up to 20 departments and 50 people.' or st is distinct from 'P0001' then
    reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T24 51 people gave % / %', st, msg; end if;
  foreach txt in array array['abc', '1.5', '', ' 1', '1e2', '-1', '9999999'] loop
    msg := null; st := null;
    begin perform public.log_export(org_a, 'event_sheet', jsonb_build_object('event_id', e8, 'version', txt, 'via', 'pdf'));
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg is distinct from 'Choose an issued version of this sheet.' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T24 share version "%" gave % / %', txt, st, msg; end if;
  end loop;
  foreach rep in array array['{"section":"food","description":"Soup","quantity":"abc"}'::jsonb,
                             '{"section":"food","description":"Soup","quantity":"1e3"}'::jsonb,
                             '{"section":"food","description":"Soup","quantity":1.5}'::jsonb,
                             '{"section":"food","description":"Soup","quantity":9999999}'::jsonb] loop
    msg := null; st := null;
    begin perform public.ev_save_sheet(org_a, e8, jsonb_build_array(rep), '[]');
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg not like 'Line 1 is not valid%' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T24 quantity % gave % / %', rep -> 'quantity', st, msg; end if;
  end loop;
  perform set_config('request.jwt.claims', c_m, true);
  foreach rep in array array['{"section":"food","description":"Soup","unit_price_pence":"abc"}'::jsonb,
                             '{"section":"food","description":"Soup","unit_price_pence":123456789}'::jsonb] loop
    msg := null; st := null;
    begin perform public.ev_save_sheet(org_a, e8, jsonb_build_array(rep), '[]');
    exception when others then msg := sqlerrm; st := sqlstate; end;
    if msg not like 'Line 1 is not valid%' or st is distinct from 'P0001' then
      reset role; raise exception 'EVENTS SHEETS MENUS TEST FAILED: T24 price % gave % / %', rep -> 'unit_price_pence', st, msg; end if;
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
  if n = 0 or v <> 0 then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T25 owner A product % / other business sees % rows', n, v; end if;
  npass := npass + 1;

  -- T26 Issued sheets (with their dietary needs and extra details) of a reopened or cancelled
  -- event: only events managers and sheet writers (the Head Chef template is both) still see
  -- them. A role with events.menu but neither of those sees the event but its issued sheets only
  -- while it is confirmed or completed, like view-only members and readers.
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV reopened', 'party', 'provisional', d0 + interval '6 days', d0 + interval '6 days 4 hours', 40)
  returning id into e10;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org_a, loc, 'EV called off', 'party', 'provisional', d0 + interval '6 days', d0 + interval '6 days 4 hours', 40)
  returning id into e11;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  foreach mid in array array[e10, e11] loop
    perform public.ev_save_sheet(org_a, mid, '[{"section":"food","description":"Roast","quantity":40}]', '[{"guest_label":"Table 4","requirement":"Nut allergy"}]');
    perform public.ev_set_status(org_a, mid, 'confirmed', null);
    perform public.ev_issue_sheet(org_a, mid, null);
  end loop;
  perform public.ev_set_status(org_a, e10, 'provisional', null);
  perform public.ev_set_status(org_a, e11, 'cancelled', 'Client cancelled');
  reset role;
  -- expected issued sheets seen of e8 (confirmed, 2 versions), e10 (reopened), e11 (cancelled)
  foreach rep in array array[
      jsonb_build_object('who', 'menu only', 'c', c_mo, 'e8', 2, 'e10', 0, 'e11', 0),
      jsonb_build_object('who', 'head chef (template holds manage and sheets)', 'c', c_hc, 'e8', 2, 'e10', 1, 'e11', 1),
      jsonb_build_object('who', 'sheets only', 'c', c_so, 'e8', 2, 'e10', 1, 'e11', 1),
      jsonb_build_object('who', 'team member (sheets and menu)', 'c', c_s, 'e8', 2, 'e10', 1, 'e11', 1),
      jsonb_build_object('who', 'manager', 'c', c_m, 'e8', 2, 'e10', 1, 'e11', 1),
      jsonb_build_object('who', 'view only', 'c', c_vo, 'e8', 2, 'e10', 0, 'e11', 0),
      jsonb_build_object('who', 'named reader', 'c', c_po, 'e8', 2, 'e10', 0, 'e11', 0),
      jsonb_build_object('who', 'other business', 'c', c_b, 'e8', 0, 'e10', 0, 'e11', 0)] loop
    perform set_config('request.jwt.claims', rep ->> 'c', true);
    set local role authenticated;
    select count(*) filter (where event_id = e8), count(*) filter (where event_id = e10), count(*) filter (where event_id = e11)
    into n, v, sc_i from public.ev_sheet_versions where event_id in (e8, e10, e11);
    reset role;
    if n <> (rep ->> 'e8')::int or v <> (rep ->> 'e10')::int or sc_i <> (rep ->> 'e11')::int then
      raise exception 'EVENTS SHEETS MENUS TEST FAILED: T26 % sees issued sheets e8 % / reopened % / cancelled %', rep ->> 'who', n, v, sc_i; end if;
  end loop;
  -- the menu-only role still opens both events (only the issued sheets are held back)
  perform set_config('request.jwt.claims', c_mo, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id in (e10, e11);
  reset role;
  if n <> 2 then raise exception 'EVENTS SHEETS MENUS TEST FAILED: T26 menu-only opens % of the reopened and cancelled events', n; end if;
  npass := npass + 1;

  raise exception 'EVENTS SHEETS MENUS TESTS PASSED (%/9)', npass;
end
$t$;
