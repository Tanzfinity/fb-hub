-- Taventra Hub · Department limits for Events and Housekeeping (22/12/2026).
-- A department manager of an unrelated department no longer reads organiser contacts, money or
-- lost-property owners, and no longer runs events or rooms (D1–D9: events; H1–H9: housekeeping).
-- Plan: docs/superpowers/plans/2026-12-22-department-home.md, task 3.
-- Self-rolling-back. success → "DEPARTMENT EVENTS HK TESTS PASSED (18/18)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; who record;
  -- People: owner, general manager, duty manager, events manager, housekeeping manager, reception
  -- manager, restaurant manager, restaurant supervisor, head chef, supervisor covering the whole
  -- property, room attendant, waiter, restaurant manager at the second property (no events or
  -- housekeeping department there), owner of another business, manager with no department.
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  ue uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ur uuid := gen_random_uuid();
  um uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  uw uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  d_ev uuid; d_hk uuid; d_rc uuid; d_rs uuid; d_kt uuid; d_r2 uuid; d_all uuid;
  sp uuid; sp2 uuid; ev uuid; ev_q uuid; ev2 uuid; tsk uuid; tpl uuid; fld uuid; mnu uuid;
  rt uuid; rt2 uuid; r1 uuid; r2 uuid; r3 uuid; r4 uuid; rx uuid; item uuid; item2 uuid; m_ua uuid;
  t0 timestamptz := date_trunc('hour', now()) + interval '10 days';
  v text; npass int := 0; x record;
  k_ev constant text := 'DEPARTMENT EVENTS HK TEST FAILED: ';
begin
  -- Runs one statement as a signed-in person and gives back its value, or 'ERR:<sqlstate>'.
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate;
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'dep-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ue, uh, ur, um, us, uc, uw, ua, ut, u2, ub, un]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  org_a := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'DEP A', 'dep-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'DEP B', 'dep-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org_a, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o, unnest(array['events', 'housekeeping', 'maintenance', 'reporting']) k
  on conflict do nothing;

  -- Names say nothing: only the kind counts.
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Banqueting', 'events') returning id into d_ev;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Rooms team', 'housekeeping') returning id into d_hk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Front desk', 'reception') returning id into d_rc;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Events restaurant', 'foh') returning id into d_rs;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into d_kt;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc2, 'Inn restaurant', 'foh') returning id into d_r2;

  for who in select * from (values
      (ug, 'general_manager', loc, null::uuid), (ud, 'duty_manager', loc, d_rs), (ue, 'department_manager', loc, d_ev),
      (uh, 'department_manager', loc, d_hk), (ur, 'department_manager', loc, d_rc), (um, 'department_manager', loc, d_rs),
      (us, 'supervisor', loc, d_rs), (uc, 'head_chef', loc, d_kt), (uw, 'supervisor', loc, null::uuid),
      (ua, 'team_member', loc, d_hk), (ut, 'team_member', loc, d_rs), (u2, 'department_manager', loc2, d_r2),
      (un, 'department_manager', null::uuid, null::uuid)) z(u, r, l, d) loop
    with m as (
      insert into public.memberships (organisation_id, user_id, role_id)
      select org_a, who.u, r.id from public.roles r where r.organisation_id = org_a and r.key = who.r returning id)
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select org_a, m.id, who.l, who.d from m where who.l is not null;
  end loop;
  select id into m_ua from public.memberships where organisation_id = org_a and user_id = ua;

  -- Set-up by the owner: a confirmed event with contacts, prices and a dietary need, issued to
  -- Kitchen; an enquiry; a third event at the Inn; rooms and a found item with its owner.
  sp := pg_temp.as_user(uo, format('select public.ev_save_space(%L, null, %L, ''Ballroom'', 100, 150, null)', org_a, loc))::uuid;
  sp2 := pg_temp.as_user(uo, format('select public.ev_save_space(%L, null, %L, ''Barn'', 40, 60, null)', org_a, loc2))::uuid;
  ev := pg_temp.as_user(uo, format('select public.ev_save_event(%L, null, %L, %L, ''Patel wedding'', ''wedding'', %L, %L, 80, null, null, null, null, %L)',
          org_a, loc, sp, t0, t0 + interval '6 hours', '{"contact_name":"Asha Patel","phone":"07700 900123","quoted_total_pence":"450000"}'))::uuid;
  ev_q := pg_temp.as_user(uo, format('select public.ev_save_event(%L, null, %L, null, ''Private enquiry'', ''other'', %L, %L, 20, null, null, null, null, ''{}'')',
          org_a, loc, t0 + interval '2 days', t0 + interval '50 hours'))::uuid;
  ev2 := pg_temp.as_user(uo, format('select public.ev_save_event(%L, null, %L, %L, ''Barn dinner'', ''other'', %L, %L, 30, null, null, null, null, ''{"contact_name":"Inn guest"}'')',
          org_a, loc2, sp2, t0, t0 + interval '3 hours'))::uuid;
  perform pg_temp.as_user(uo, format('select public.ev_set_status(%L, %L, ''confirmed'', null)', org_a, e)) from unnest(array[ev, ev2]) e;
  v := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, %L, %L)', org_a, ev,
          '[{"section":"food","description":"Three courses","quantity":80,"unit_price_pence":4500}]',
          '[{"guest_label":"Table 4","guests":1,"requirement":"No nuts","allergens":["tree_nuts"]}]'));
  if v like 'ERR%' then raise exception '%set-up sheet %', k_ev, v; end if;
  v := pg_temp.as_user(uo, format('select public.ev_set_sheet_readers(%L, %L, array[%L]::uuid[], ''{}''::uuid[])', org_a, ev, d_kt));
  if v like 'ERR%' then raise exception '%set-up readers %', k_ev, v; end if;
  v := pg_temp.as_user(uo, format('select public.ev_issue_sheet(%L, %L, null)', org_a, ev));
  if v <> '1' then raise exception '%set-up issue %', k_ev, v; end if;
  tsk := pg_temp.as_user(uo, format('select public.ev_save_task(%L, null, %L, ''Polish glasses'', current_date + 3, %L)', org_a, ev, um))::uuid;
  tpl := pg_temp.as_user(uo, format('select public.ev_save_template(%L, null, ''Wedding'', ''wedding'', ''{}'', ''[{"section":"food","description":"Buffet","unit_price_pence":2500}]'')', org_a))::uuid;
  fld := pg_temp.as_user(uo, format('select public.ev_save_field(%L, null, ''Parking'')', org_a))::uuid;
  rt := pg_temp.as_user(uo, format('select public.hk_save_room_type(%L, null, %L, ''Double'', null, null, 30)', org_a, loc))::uuid;
  rt2 := pg_temp.as_user(uo, format('select public.hk_save_room_type(%L, null, %L, ''Inn double'', null, null, 30)', org_a, loc2))::uuid;
  r1 := pg_temp.as_user(uo, format('select public.hk_save_room(%L, null, %L, %L, ''101'', null, null, null)', org_a, loc, rt))::uuid;
  r2 := pg_temp.as_user(uo, format('select public.hk_save_room(%L, null, %L, %L, ''102'', null, null, null)', org_a, loc, rt))::uuid;
  r3 := pg_temp.as_user(uo, format('select public.hk_save_room(%L, null, %L, %L, ''1'', null, null, null)', org_a, loc2, rt2))::uuid;
  r4 := pg_temp.as_user(uo, format('select public.hk_save_room(%L, null, %L, %L, ''201'', null, null, %L)', org_a, loc, rt, d_rs))::uuid;
  item := pg_temp.as_user(uo, format('select public.hk_log_lost_item(%L, %L, %L, ''Gold watch'', ''jewellery'', ''Safe'', null, null)', org_a, loc, r1))::uuid;
  item2 := pg_temp.as_user(uo, format('select public.hk_log_lost_item(%L, %L, null, ''Umbrella'', ''other'', null, null, null)', org_a, loc2))::uuid;
  perform pg_temp.as_user(uo, format('select public.hk_set_lost_owner(%L, %L, ''Jo Guest'', ''07700 900456'')', org_a, i)) from unnest(array[item, item2]) i;

  -- ===== Events =====
  -- D1 Contacts, money and working drafts: nobody outside events; all kept for those who run events
  for x in select * from (values ('restaurant manager', um, 0), ('restaurant supervisor', us, 0), ('head chef', uc, 0),
      ('waiter', ut, 0), ('reception manager', ur, 0), ('no department', un, 0), ('other business', ub, 0),
      ('events manager', ue, 1), ('general manager', ug, 1), ('owner', uo, 1)) z(who, u, n) loop
    v := pg_temp.as_user(x.u, format('select concat_ws(''/'', (select count(*) from public.ev_event_details where event_id = %1$L),
           (select count(*) from public.ev_sheet_lines where event_id = %1$L), (select count(*) from public.ev_dietary where event_id = %1$L),
           (select count(*) from public.ev_sheet_templates), (select count(*) from public.ev_sheet_readers where event_id = %1$L))', ev));
    if v <> concat_ws('/', x.n, x.n, x.n, x.n, x.n) then raise exception '%D1 % read %', k_ev, x.who, v; end if;
  end loop;
  -- A duty manager (all departments, sheets only) still sees drafts and dietary needs, never contacts
  v := pg_temp.as_user(ud, format('select concat_ws(''/'', (select count(*) from public.ev_event_details), (select count(*) from public.ev_dietary where event_id = %L))', ev));
  if v <> '0/1' then raise exception '%D1 duty manager read %', k_ev, v; end if;
  npass := npass + 1;

  -- D2 Every events write is refused outside events, at database level
  for x in
    select p.who, p.u, w.name, w.sql from (values ('restaurant manager', um), ('supervisor', us), ('head chef', uc),
        ('reception manager', ur), ('no department', un), ('other business', ub)) p(who, u),
      (values
        ('status', format('select public.ev_set_status(%L, %L, ''cancelled'', ''no'')', org_a, ev)),
        ('edit', format('select public.ev_save_event(%L, %L, %L, null, ''Taken'', ''other'', %L, %L, 1, null, null, null, null, ''{}'')', org_a, ev, loc, t0, t0 + interval '1 hour')),
        ('create', format('select public.ev_save_event(%L, null, %L, null, ''New'', ''other'', %L, %L, 1, null, null, null, null, ''{}'')', org_a, loc, t0, t0 + interval '1 hour')),
        ('numbers', format('select public.ev_set_final_numbers(%L, %L, 10)', org_a, ev)),
        ('sheet', format('select public.ev_save_sheet(%L, %L, ''[]'', ''[]'')', org_a, ev)),
        ('editor lines', format('select count(*) from public.ev_sheet_lines_for_editor(%L, %L)', org_a, ev)),
        ('issue', format('select public.ev_issue_sheet(%L, %L, ''x'')', org_a, ev)),
        ('readers', format('select public.ev_set_sheet_readers(%L, %L, ''{}'', ''{}'')', org_a, ev)),
        ('reader options', format('select public.ev_reader_options(%L, %L)', org_a, ev)),
        ('answers', format('select public.ev_save_field_values(%L, %L, ''{}'')', org_a, ev)),
        ('apply template', format('select public.ev_apply_template(%L, %L, %L)', org_a, ev, tpl)),
        ('task', format('select public.ev_save_task(%L, null, %L, ''Mine'', current_date, null)', org_a, ev)),
        ('delete task', format('select public.ev_delete_task(%L, %L)', org_a, tsk)),
        ('space', format('select public.ev_save_space(%L, %L, %L, ''Mine'', 1, 1, null)', org_a, sp, loc)),
        ('archive space', format('select public.ev_set_space_archived(%L, %L, true)', org_a, sp)),
        ('field', format('select public.ev_save_field(%L, %L, ''Mine'')', org_a, fld)),
        ('archive field', format('select public.ev_set_field_archived(%L, %L, true)', org_a, fld)),
        ('template', format('select public.ev_save_template(%L, %L, ''Mine'', null, ''{}'', ''[]'')', org_a, tpl)),
        ('template choices', format('select count(*) from public.ev_template_choices(%L)', org_a)),
        ('archive template', format('select public.ev_set_template_archived(%L, %L, true)', org_a, tpl)),
        ('share by email or PDF', format('select public.log_export(%L, ''event_sheet'', ''{"event_id":"%s","version":"1","via":"email"}'')', org_a, ev))
      ) w(name, sql) loop
    v := pg_temp.as_user(x.u, x.sql);
    if v <> 'ERR:42501' then raise exception '%D2 %: % gave %', k_ev, x.who, x.name, v; end if;
  end loop;
  if (select status || title from public.ev_events where id = ev) <> 'confirmedPatel wedding' then
    raise exception '%D2 the event changed', k_ev; end if;
  npass := npass + 1;

  -- D3 Others keep the basic listing and the issued sheet with its dietary needs (and no price);
  --    enquiries stay with those who run events and with menu holders
  for x in select * from (values ('restaurant manager', um, '1/0/1'), ('supervisor', us, '1/0/1'), ('waiter', ut, '1/0/1'),
      ('head chef', uc, '1/1/1'), ('events manager', ue, '1/1/1'), ('duty manager', ud, '1/1/1'),
      ('no department', un, '0/0/0'), ('other business', ub, '0/0/0')) z(who, u, want) loop
    v := pg_temp.as_user(x.u, format('select concat_ws(''/'', (select count(*) from public.ev_events where id = %L),
           (select count(*) from public.ev_events where id = %L),
           (select count(*) from public.ev_sheet_versions where event_id = %1$L and snapshot #>> ''{dietary,0,requirement}'' = ''No nuts''
              and snapshot::text not ilike ''%%price%%'' and snapshot::text not like ''%%Asha%%''))', ev, ev_q));
    if v <> x.want then raise exception '%D3 % saw %, wanted %', k_ev, x.who, v, x.want; end if;
  end loop;
  npass := npass + 1;

  -- D4 A person's own event task can still be seen and ticked; other people's cannot
  v := pg_temp.as_user(um, 'select count(*) from public.ev_tasks');
  if v <> '1' then raise exception '%D4 own task %', k_ev, v; end if;
  v := pg_temp.as_user(um, format('select public.ev_set_task_done(%L, %L, true)', org_a, tsk));
  if v like 'ERR%' then raise exception '%D4 tick own task %', k_ev, v; end if;
  v := pg_temp.as_user(us, 'select count(*) from public.ev_tasks');
  if v <> '0' then raise exception '%D4 supervisor read tasks %', k_ev, v; end if;
  v := pg_temp.as_user(us, format('select public.ev_set_task_done(%L, %L, false)', org_a, tsk));
  if v <> 'ERR:42501' then raise exception '%D4 supervisor unticked %', k_ev, v; end if;
  npass := npass + 1;

  -- D5 Money report: refused (not zero) outside events, right for those who run events
  for x in select * from (values ('restaurant manager', um), ('supervisor', us), ('head chef', uc), ('waiter', ut)) z(who, u) loop
    v := pg_temp.as_user(x.u, format('select public.report_events(%L, current_date, current_date + 30, null)::text', org_a));
    if v like '%450000%' or (x.u in (um, uc) and v <> 'ERR:42501') then raise exception '%D5 % read %', k_ev, x.who, v; end if;
  end loop;
  foreach v in array array[ue::text, ug::text, uo::text] loop
    if pg_temp.as_user(v::uuid, format('select public.report_events(%L, current_date, current_date + 30, %L) #>> ''{properties,0,quoted_pence}''', org_a, loc)) <> '450000' then
      raise exception '%D5 events people lost the report', k_ev; end if;
  end loop;
  npass := npass + 1;

  -- D6 Menus: the head chef still attaches one (events.menu); a restaurant manager cannot
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('event-menus', org_a || '/' || ev || '/' || uc || '/' || gen_random_uuid() || '.pdf', uc::text, '{"size":"1000","mimetype":"application/pdf"}')
  returning name into v;
  if pg_temp.as_user(um, format('select public.ev_add_menu(%L, %L, %L, ''menu.pdf'')', org_a, ev, v)) <> 'ERR:42501' then
    raise exception '%D6 restaurant manager attached a menu', k_ev; end if;
  v := pg_temp.as_user(uc, format('select public.ev_add_menu(%L, %L, %L, ''menu.pdf'')', org_a, ev, v));
  if v like 'ERR%' then raise exception '%D6 head chef menu %', k_ev, v; end if;
  select id into mnu from public.ev_menus where event_id = ev;
  if pg_temp.as_user(um, format('select public.ev_withdraw_menu(%L, %L)', org_a, mnu)) <> 'ERR:42501' then
    raise exception '%D6 restaurant manager withdrew a menu', k_ev; end if;
  npass := npass + 1;

  -- D7 Those who run events keep working: events manager and general manager in full; duty
  --    manager and a supervisor covering the whole property write sheets, not bookings
  foreach v in array array[ue::text, ug::text] loop
    if pg_temp.as_user(v::uuid, format('select public.ev_set_final_numbers(%L, %L, 82)', org_a, ev)) like 'ERR%'
       or pg_temp.as_user(v::uuid, format('select public.ev_save_field(%L, %L, ''Car parking'')', org_a, fld)) like 'ERR%'
       or pg_temp.as_user(v::uuid, format('select public.ev_save_space(%L, %L, %L, ''Ballroom'', 90, 150, null)', org_a, sp, loc)) like 'ERR%' then
      raise exception '%D7 an events manager was refused', k_ev; end if;
  end loop;
  foreach v in array array[ud::text, uw::text] loop
    if pg_temp.as_user(v::uuid, format('select count(*) from public.ev_sheet_lines_for_editor(%L, %L)', org_a, ev)) <> '1'
       or pg_temp.as_user(v::uuid, format('select public.ev_set_status(%L, %L, ''cancelled'', ''no'')', org_a, ev)) <> 'ERR:42501' then
      raise exception '%D7 sheet writers', k_ev; end if;
  end loop;
  npass := npass + 1;

  -- D8 Property with no events department: whoever holds the permission there keeps running
  --    events, there only; a business-wide or property events department ends that, an archived one does not
  if pg_temp.as_user(u2, format('select public.ev_set_final_numbers(%L, %L, 31)', org_a, ev2)) like 'ERR%'
     or pg_temp.as_user(u2, 'select string_agg(contact_name, '','') from public.ev_event_details') <> 'Inn guest'
     or pg_temp.as_user(u2, format('select public.ev_set_final_numbers(%L, %L, 31)', org_a, ev)) <> 'ERR:42501'
     or pg_temp.as_user(ue, format('select public.ev_set_final_numbers(%L, %L, 31)', org_a, ev2)) <> 'ERR:42501'
     or pg_temp.as_user(um, format('select public.ev_set_final_numbers(%L, %L, 31)', org_a, ev2)) <> 'ERR:42501' then
    raise exception '%D8 no events department', k_ev; end if;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, null, 'Group events', 'events') returning id into d_all;
  if pg_temp.as_user(u2, format('select public.ev_set_final_numbers(%L, %L, 32)', org_a, ev2)) <> 'ERR:42501'
     or pg_temp.as_user(u2, 'select count(*) from public.ev_event_details') <> '0' then
    raise exception '%D8 business-wide events department ignored', k_ev; end if;
  update public.employee_assignments set department_id = d_all where membership_id = (select id from public.memberships where user_id = u2);
  if pg_temp.as_user(u2, format('select public.ev_set_final_numbers(%L, %L, 33)', org_a, ev2)) like 'ERR%' then
    raise exception '%D8 member of the business-wide events department refused', k_ev; end if;
  update public.employee_assignments set department_id = d_r2 where membership_id = (select id from public.memberships where user_id = u2);
  update public.departments set archived_at = now() where id = d_all;
  if pg_temp.as_user(u2, format('select public.ev_set_final_numbers(%L, %L, 34)', org_a, ev2)) like 'ERR%' then
    raise exception '%D8 archived events department still counts', k_ev; end if;
  npass := npass + 1;

  -- D9 The screens' question ("where may I run events?") matches the rules, own business only
  for x in select * from (values ('restaurant manager', um, ''), ('events manager', ue, loc || ':false'),
      ('inn manager', u2, loc2 || ':true'), ('other business', ub, '')) z(who, u, want) loop
    v := pg_temp.as_user(x.u, format('select string_agg(location_id || '':'' || department_absent, '','') from public.my_department_kind_locations(%L, array[''events''])', org_a));
    if v <> x.want then raise exception '%D9 % got %', k_ev, x.who, v; end if;
  end loop;
  v := pg_temp.as_user(uo, format('select count(*) from public.my_department_kind_locations(%L, array[''events'', ''housekeeping''])', org_a));
  if v <> '4' then raise exception '%D9 owner %', k_ev, v; end if;
  npass := npass + 1;

  -- ===== Housekeeping =====
  -- H1 Lost-property owner details: housekeeping and whole-property people only. No fallback:
  --    at the Inn, with no housekeeping department, the restaurant manager is still refused
  for x in select * from (values ('restaurant manager', um, item), ('head chef', uc, item), ('reception manager', ur, item),
      ('events manager', ue, item), ('duty manager', ud, item), ('supervisor', us, item), ('no department', un, item),
      ('other business', ub, item), ('inn manager', u2, item2)) z(who, u, i) loop
    if pg_temp.as_user(x.u, format('select owner_name from public.hk_lost_owner(%L, %L)', org_a, x.i)) <> 'ERR:42501' then
      raise exception '%H1 % read the owner', k_ev, x.who; end if;
    if pg_temp.as_user(x.u, format('select public.hk_set_lost_owner(%L, %L, ''X'', null)', org_a, x.i)) <> 'ERR:42501' then
      raise exception '%H1 % changed the owner', k_ev, x.who; end if;
  end loop;
  foreach v in array array[uh::text, ug::text, uo::text] loop
    if pg_temp.as_user(v::uuid, format('select owner_name || owner_contact from public.hk_lost_owner(%L, %L)', org_a, item)) <> 'Jo Guest07700 900456' then
      raise exception '%H1 housekeeping lost the owner details', k_ev; end if;
  end loop;
  npass := npass + 1;

  -- H2 Set-up, inspection, assignment and lost-property handling are refused outside housekeeping
  for x in
    select p.who, p.u, w.name, w.sql from (values ('restaurant manager', um), ('head chef', uc), ('reception manager', ur),
        ('events manager', ue), ('supervisor', us), ('no department', un), ('other business', ub)) p(who, u),
      (values
        ('archive room', format('select public.hk_set_room_archived(%L, %L, true)', org_a, r1)),
        ('edit room', format('select public.hk_save_room(%L, %L, %L, %L, ''999'', null, null, null)', org_a, r1, loc, rt)),
        ('add room', format('select public.hk_save_room(%L, null, %L, %L, ''998'', null, null, null)', org_a, loc, rt)),
        ('add rooms', format('select public.hk_add_rooms(%L, %L, %L, array[''997''], null, null, null)', org_a, loc, rt)),
        ('add own-department room', format('select public.hk_save_room(%L, null, %L, %L, ''996'', null, null, %L)', org_a, loc, rt, d_rs)),
        ('room type', format('select public.hk_save_room_type(%L, %L, %L, ''Mine'', null, null, 1)', org_a, rt, loc)),
        ('archive type', format('select public.hk_set_room_type_archived(%L, %L, true)', org_a, rt)),
        ('settings', format('select public.hk_save_settings(%L, %L, false, true, ''12:00'', 5)', org_a, loc)),
        ('service', format('select public.hk_set_service(%L, %L, ''out_of_order'', ''mine'')', org_a, r1)),
        ('assign', format('select public.hk_assign(%L, array[%L]::uuid[], %L)', org_a, r1, m_ua)),
        ('priority', format('select public.hk_set_priority(%L, array[%L]::uuid[], 2)', org_a, r1)),
        ('inspect', format('select public.hk_inspect(%L, %L, false, ''no'', null)', org_a, r1)),
        ('start inspection', format('select public.hk_start_inspection(%L, %L, null)', org_a, r1)),
        ('return item', format('select public.hk_set_lost_status(%L, %L, ''returned'', null)', org_a, item)),
        ('dispose of item', format('select public.hk_set_lost_status(%L, %L, ''disposed'', ''binned'')', org_a, item))
      ) w(name, sql) loop
    v := pg_temp.as_user(x.u, x.sql);
    if v <> 'ERR:42501' then raise exception '%H2 %: % gave %', k_ev, x.who, x.name, v; end if;
  end loop;
  if pg_temp.as_user(um, format('select count(*) from public.hk_assignees(%L, %L)', org_a, loc)) <> '0' then
    raise exception '%H2 restaurant manager listed the cleaners', k_ev; end if;
  npass := npass + 1;

  -- H3 The front desk keeps the board, sets who is in a room, and reports a fault that takes it off sale
  if pg_temp.as_user(ur, format('select count(*) from public.hk_board(%L, %L)', org_a, loc)) <> '2' then
    raise exception '%H3 reception board', k_ev; end if;
  if pg_temp.as_user(ur, format('select public.hk_set_occupancy(%L, %L, ''departed'')', org_a, r2)) like 'ERR%'
     or pg_temp.as_user(ur, format('select public.hk_report_fault(%L, %L, ''Shower broken'', null, ''high'', true, null)', org_a, r2)) like 'ERR%' then
    raise exception '%H3 reception writes', k_ev; end if;
  if (select service from public.hk_room_status where room_id = r2) <> 'out_of_order' then
    raise exception '%H3 room still on sale', k_ev; end if;
  if pg_temp.as_user(ur, format('select public.hk_log_lost_item(%L, %L, null, ''Scarf handed in'', ''clothing'', null, null, null)', org_a, loc)) like 'ERR%' then
    raise exception '%H3 reception could not hand in an item', k_ev; end if;
  npass := npass + 1;

  -- H4 A restaurant manager cannot say who is in a room or take one off sale, but can still report
  --    the fault and hand in a found item
  if pg_temp.as_user(um, format('select public.hk_set_occupancy(%L, %L, ''departed'')', org_a, r1)) <> 'ERR:42501'
     or pg_temp.as_user(um, format('select public.hk_report_fault(%L, %L, ''Lamp broken'', null, ''low'', true, null)', org_a, r1)) <> 'ERR:42501'
     or pg_temp.as_user(ut, format('select public.hk_report_fault(%L, %L, ''Lamp broken'', null, ''low'', true, null)', org_a, r1)) <> 'ERR:42501' then
    raise exception '%H4 restaurant changed a room', k_ev; end if;
  if exists (select 1 from public.mt_jobs where organisation_id = org_a and title like '%Lamp broken%') then
    raise exception '%H4 a refused fault left a job', k_ev; end if;
  if pg_temp.as_user(ut, format('select public.hk_report_fault(%L, %L, ''Lamp broken'', null, ''low'', false, null)', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(ut, format('select public.hk_log_lost_item(%L, %L, null, ''Glove found'', ''clothing'', null, null, null)', org_a, loc)) like 'ERR%' then
    raise exception '%H4 fault or found item refused', k_ev; end if;
  npass := npass + 1;

  -- H5 Cleaning belongs to housekeeping, or to whoever housekeeping gave the room
  if pg_temp.as_user(ut, format('select public.hk_start_clean(%L, %L, null)', org_a, r1)) <> 'ERR:42501'
     or pg_temp.as_user(um, format('select public.hk_start_clean(%L, %L, null)', org_a, r1)) <> 'ERR:42501' then
    raise exception '%H5 restaurant started a clean', k_ev; end if;
  if pg_temp.as_user(uh, format('select public.hk_assign(%L, array[%L]::uuid[], (select id from public.memberships where user_id = %L))', org_a, r1, ut)) <> '1'
     or pg_temp.as_user(ut, format('select public.hk_start_clean(%L, %L, null)', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(um, format('select public.hk_finish_clean(%L, %L, null)', org_a, r1)) not like 'ERR%'
     or pg_temp.as_user(ut, format('select public.hk_finish_clean(%L, %L, null)', org_a, r1)) like 'ERR%' then
    raise exception '%H5 assigned helper', k_ev; end if;
  npass := npass + 1;

  -- H6 The housekeeping team's day still works from end to end
  if pg_temp.as_user(uh, format('select public.hk_inspect(%L, %L, false, ''Dust'', null)', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(uh, format('select public.hk_assign(%L, array[%L]::uuid[], %L)', org_a, r1, m_ua)) <> '1'
     or pg_temp.as_user(uh, format('select public.hk_set_priority(%L, array[%L]::uuid[], 2)', org_a, r1)) <> '1'
     or pg_temp.as_user(ua, format('select public.hk_start_clean(%L, %L, null)', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(ua, format('select public.hk_finish_clean(%L, %L, null)', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(ud, format('select public.hk_inspect(%L, %L, true, null, null)', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(uh, format('select public.hk_set_occupancy(%L, %L, ''arriving'')', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(uh, format('select public.hk_set_service(%L, %L, ''out_of_service'', ''Paint'')', org_a, r1)) like 'ERR%'
     or pg_temp.as_user(uh, format('select public.hk_set_lost_status(%L, %L, ''returned'', null)', org_a, item)) like 'ERR%'
     or pg_temp.as_user(uh, format('select public.hk_set_room_archived(%L, %L, true)', org_a, r2)) like 'ERR%'
     or pg_temp.as_user(ug, format('select public.hk_set_room_archived(%L, %L, false)', org_a, r2)) like 'ERR%' then
    raise exception '%H6 housekeeping was refused', k_ev; end if;
  npass := npass + 1;

  -- H7 A supervisor covering the whole property still assigns and inspects; one in the restaurant does not (H2)
  if pg_temp.as_user(uw, format('select public.hk_set_priority(%L, array[%L]::uuid[], 1)', org_a, r2)) <> '1' then
    raise exception '%H7 whole-property supervisor refused', k_ev; end if;
  npass := npass + 1;

  -- H8 Property with no housekeeping department: rooms and lost items are still handled there
  --    (owner details are not: H1); the same person gets nothing at the other property
  if pg_temp.as_user(u2, format('select public.hk_set_priority(%L, array[%L]::uuid[], 1)', org_a, r3)) <> '1'
     or pg_temp.as_user(u2, format('select public.hk_set_occupancy(%L, %L, ''arriving'')', org_a, r3)) like 'ERR%'
     or pg_temp.as_user(u2, format('select public.hk_start_clean(%L, %L, null)', org_a, r3)) like 'ERR%'
     or pg_temp.as_user(u2, format('select public.hk_set_lost_status(%L, %L, ''claimed'', null)', org_a, item2)) like 'ERR%'
     or pg_temp.as_user(u2, format('select public.hk_set_priority(%L, array[%L]::uuid[], 3)', org_a, r1)) <> 'ERR:42501' then
    raise exception '%H8 no housekeeping department', k_ev; end if;
  npass := npass + 1;

  -- H9 A room kept by another department: that department looks after it day to day, but does not
  --    set it up or archive it; "occupancy by anyone who sees the board" still works when chosen
  if pg_temp.as_user(um, format('select public.hk_set_priority(%L, array[%L]::uuid[], 1)', org_a, r4)) <> '1'
     or pg_temp.as_user(ut, format('select public.hk_start_clean(%L, %L, null)', org_a, r4)) like 'ERR%'
     or pg_temp.as_user(um, format('select public.hk_set_room_archived(%L, %L, true)', org_a, r4)) <> 'ERR:42501' then
    raise exception '%H9 own-department room', k_ev; end if;
  if pg_temp.as_user(uh, format('select public.hk_save_settings(%L, %L, true, true, ''15:00'', 90)', org_a, loc)) like 'ERR%'
     or pg_temp.as_user(ut, format('select public.hk_set_occupancy(%L, %L, ''vacant'')', org_a, r1)) like 'ERR%' then
    raise exception '%H9 occupancy by view', k_ev; end if;
  npass := npass + 1;

  raise exception 'DEPARTMENT EVENTS HK TESTS PASSED (%/18)', npass;
end $t$;
