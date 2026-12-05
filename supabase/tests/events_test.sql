-- Taventra Hub · Phase 7D tests: events and banqueting. Module gating, rooms, bookings with
-- organiser details hidden from the team, the status flow and room clashes, function
-- sheets (drafts for managers, issued versions for the team, no prices), event tasks,
-- property scoping, the Action Centre, the report and isolation between organisations.
-- Self-rolling-back. success → "EVENTS TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; uv: supervisor at site 1; us: team member at
  -- site 1; us2: team member at site 2 only; ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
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
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ev-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uv, us, us2, ub]) as x;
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (uv, 'supervisor'), (us, 'team_member'), (us2, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ms2 from public.memberships where organisation_id = org_a and user_id = us2;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, mv, loc), (org_a, ms, loc), (org_a, ms2, loc2);
  delete from public.organisation_modules where organisation_id in (org_a, org_b) and module_key = 'events';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'reporting' from unnest(array[org_a, org_b]) o on conflict do nothing;

  -- E1 With the module off nobody can set up rooms
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.ev_save_space(org_a, null, loc, 'Great Hall', 120, 200, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E1 room saved with the module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'events' from unnest(array[org_a, org_b]) o on conflict do nothing;
  npass := npass + 1;

  -- E2 Managers set up rooms; names are unique per property; supervisors cannot
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  hall := public.ev_save_space(org_a, null, loc, 'Great Hall', 120, 200, 'Dance floor');
  garden := public.ev_save_space(org_a, null, loc, 'Garden Room', 40, 60, null);
  far := public.ev_save_space(org_a, null, loc2, 'Private Dining', 14, null, null);
  ok := false;
  begin perform public.ev_save_space(org_a, null, loc, 'Great Hall', 10, 10, null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E2 duplicate room name accepted'; end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := false;
  begin perform public.ev_save_space(org_a, null, loc, 'Snug', 8, 10, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E2 supervisor set up a room'; end if;
  npass := npass + 1;

  -- E3 Bookings: managers take an enquiry with organiser details; times are checked; a
  -- coordinator must work at the property; nobody writes the tables directly
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ev1 := public.ev_save_event(org_a, null, loc, hall, 'Smith wedding', 'wedding', d0, d0 + interval '6 hours',
    100, (d0 - interval '4 days')::date, 'banquet', 'Arrive by 2pm', uv,
    jsonb_build_object('contact_name', 'Jo Smith', 'phone', '07700 900000', 'quoted_total_pence', 1250000));
  select count(*) into n from public.ev_event_details where event_id = ev1 and quoted_total_pence = 1250000;
  if n <> 1 or (select status from public.ev_events where id = ev1) <> 'enquiry' then
    reset role; raise exception 'EVENTS TEST FAILED: E3 booking not saved';
  end if;
  ok := false;
  begin perform public.ev_save_event(org_a, null, loc, hall, 'Bad', 'party', d0, d0 - interval '1 hour', 10, null, null, null, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E3 end before start accepted'; end if;
  ok := false;
  begin perform public.ev_save_event(org_a, null, loc, hall, 'Bad', 'party', d0, d0 + interval '1 hour', 10, null, null, null, us2, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E3 coordinator from another property accepted'; end if;
  ok := false;
  begin perform public.ev_save_event(org_a, null, loc, far, 'Bad', 'party', d0, d0 + interval '1 hour', 10, null, null, null, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E3 room at another property accepted'; end if;
  ok := false;
  begin update public.ev_events set guests = 5 where id = ev1;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E3 direct update allowed'; end if;
  -- the team does not see enquiries at all
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id = ev1;
  reset role;
  if n <> 0 then raise exception 'EVENTS TEST FAILED: E3 team member sees an enquiry'; end if;
  npass := npass + 1;

  -- E4 Status flow and clashes: confirm; a second booking cannot overlap in the same room;
  -- moves are checked; cancelling needs a reason; completing needs the event to have started
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_status(org_a, ev1, 'confirmed', null);
  ev2 := public.ev_save_event(org_a, null, loc, hall, 'Jones party', 'party', d0 + interval '2 hours', d0 + interval '8 hours',
    40, null, 'reception', null, null, null);
  ok := false;
  begin perform public.ev_set_status(org_a, ev2, 'provisional', null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E4 room clash accepted'; end if;
  perform public.ev_save_event(org_a, ev2, null, garden, 'Jones party', 'party', d0 + interval '2 hours', d0 + interval '8 hours',
    40, null, 'reception', null, null, null);
  perform public.ev_set_status(org_a, ev2, 'provisional', null);
  ok := false;
  begin perform public.ev_set_status(org_a, ev2, 'completed', null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E4 provisional → completed accepted'; end if;
  ok := false;
  begin perform public.ev_set_status(org_a, ev1, 'completed', null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E4 future event completed'; end if;
  ok := false;
  begin perform public.ev_set_status(org_a, ev2, 'cancelled', ' ');
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E4 cancelled without a reason'; end if;
  select count(*) into n from public.notifications where recipient_id = uv and kind = 'events.confirmed';
  if n <> 1 then raise exception 'EVENTS TEST FAILED: E4 coordinator not told of the confirmation'; end if;
  npass := npass + 1;

  -- E5 Function sheets: managers keep a working draft; allergens are checked; only a
  -- confirmed event's sheet can be issued; a new version needs a note
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_sheet(org_a, ev1,
    '[{"section":"timings","at_time":"14:00","description":"Guests arrive, drinks reception"},
      {"section":"food","description":"Three-course wedding breakfast","quantity":100,"unit_price_pence":6500},
      {"section":"drinks","description":"Prosecco on arrival","quantity":100,"unit_price_pence":850}]',
    '[{"guest_label":"Table 3, seat 4","guests":1,"requirement":"Coeliac","allergens":["gluten"]}]');
  ok := false;
  begin perform public.ev_save_sheet(org_a, ev1, '[{"section":"food","description":"x"}]',
    '[{"guest_label":"Table 1","requirement":"Allergy","allergens":["unicorn"]}]');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E5 unknown allergen accepted'; end if;
  perform public.ev_save_sheet(org_a, ev2, '[{"section":"food","description":"Canapés"}]', '[]');
  ok := false;
  begin perform public.ev_issue_sheet(org_a, ev2, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E5 sheet issued for a provisional event'; end if;
  v := public.ev_issue_sheet(org_a, ev1, null);
  if v <> 1 then reset role; raise exception 'EVENTS TEST FAILED: E5 first version is %', v; end if;
  ok := false;
  begin perform public.ev_issue_sheet(org_a, ev1, '');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E5 new version without a note'; end if;
  perform public.ev_set_final_numbers(org_a, ev1, 96);
  if (select sheet_changed_at from public.ev_events where id = ev1) is null then
    reset role; raise exception 'EVENTS TEST FAILED: E5 change to final numbers not flagged';
  end if;
  v := public.ev_issue_sheet(org_a, ev1, 'Final numbers 96');
  reset role;
  if v <> 2 then raise exception 'EVENTS TEST FAILED: E5 second version is %', v; end if;
  npass := npass + 1;

  -- E6 The team sees issued versions (no prices) but not drafts, organiser details or
  -- money; issued versions cannot be changed by anyone
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id = ev1;
  if n <> 1 then reset role; raise exception 'EVENTS TEST FAILED: E6 team member cannot see a confirmed event'; end if;
  select count(*) into n from public.ev_events where id = ev2;
  if n <> 0 then reset role; raise exception 'EVENTS TEST FAILED: E6 team member sees a provisional event'; end if;
  select snapshot into snap from public.ev_sheet_versions where event_id = ev1 and version = 2;
  if snap is null or (snap ->> 'final_guests')::int <> 96 or snap::text like '%unit_price%'
     or (snap -> 'dietary' -> 0 ->> 'requirement') <> 'Coeliac' then
    reset role; raise exception 'EVENTS TEST FAILED: E6 issued sheet wrong: %', snap;
  end if;
  select count(*) into n from public.ev_sheet_lines where event_id = ev1;
  if n <> 0 then reset role; raise exception 'EVENTS TEST FAILED: E6 team member sees draft lines'; end if;
  select count(*) into n from public.ev_dietary where event_id = ev1;
  if n <> 0 then reset role; raise exception 'EVENTS TEST FAILED: E6 team member sees draft dietary needs'; end if;
  select count(*) into n from public.ev_event_details where event_id = ev1;
  reset role;
  if n <> 0 then raise exception 'EVENTS TEST FAILED: E6 team member sees organiser details'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin update public.ev_sheet_versions set change_note = 'x' where event_id = ev1;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E6 issued version changed'; end if;
  ok := false;
  begin delete from public.ev_sheet_versions where event_id = ev1;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E6 issued version deleted'; end if;
  npass := npass + 1;

  -- E7 Tasks: managers set them; the owner is told and marks them done; others cannot;
  -- team members see only their own; a finished task cannot be deleted
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  t1 := public.ev_save_task(org_a, null, ev1, 'Set up the top table', (d0 - interval '1 day')::date, us);
  t2 := public.ev_save_task(org_a, null, ev1, 'Order the flowers', (d0 - interval '3 days')::date, uv);
  ok := false;
  begin perform public.ev_save_task(org_a, null, ev1, 'Wrong site', current_date, us2);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E7 task given to someone at another property'; end if;
  select count(*) into n from public.notifications where recipient_id = us and kind = 'events.task_assigned';
  if n <> 1 then raise exception 'EVENTS TEST FAILED: E7 task owner not told'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ev_tasks where event_id = ev1;
  if n <> 1 then reset role; raise exception 'EVENTS TEST FAILED: E7 team member sees % tasks', n; end if;
  ok := false;
  begin perform public.ev_set_task_done(org_a, t2, true);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E7 team member finished someone else''s task'; end if;
  perform public.ev_set_task_done(org_a, t1, true);
  reset role;
  if (select done_by from public.ev_tasks where id = t1) <> us then
    raise exception 'EVENTS TEST FAILED: E7 task not marked done';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.ev_delete_task(org_a, t1);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E7 finished task deleted'; end if;
  npass := npass + 1;

  -- E8 Cancelling closes open tasks and hides the event from the team; a closed event
  -- cannot be edited until it is reopened
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ev3 := public.ev_save_event(org_a, null, loc, garden, 'Board lunch', 'meeting', d0 + interval '1 day', d0 + interval '1 day 3 hours',
    12, null, 'boardroom', null, null, null);
  perform public.ev_set_status(org_a, ev3, 'confirmed', null);
  perform public.ev_save_task(org_a, null, ev3, 'Print menus', (d0)::date, us);
  perform public.ev_set_status(org_a, ev3, 'cancelled', 'Client postponed');
  ok := false;
  begin perform public.ev_save_event(org_a, ev3, null, garden, 'Board lunch', 'meeting', d0 + interval '1 day', d0 + interval '1 day 3 hours',
    14, null, 'boardroom', null, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E8 cancelled event edited'; end if;
  select count(*) into n from public.ev_tasks where event_id = ev3 and done_at is null;
  if n <> 0 then raise exception 'EVENTS TEST FAILED: E8 open tasks left on a cancelled event'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where id = ev3;
  reset role;
  if n <> 0 then raise exception 'EVENTS TEST FAILED: E8 team member sees a cancelled event'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_status(org_a, ev3, 'enquiry', null);
  reset role;
  if (select cancelled_at from public.ev_events where id = ev3) is not null then
    raise exception 'EVENTS TEST FAILED: E8 reopened event still cancelled';
  end if;
  npass := npass + 1;

  -- E9 Property scoping: a team member at site 2 sees nothing at site 1, and nobody sees
  -- rooms at a property they do not work at
  perform set_config('request.jwt.claims', c_s2, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where location_id = loc;
  if n <> 0 then reset role; raise exception 'EVENTS TEST FAILED: E9 site 2 sees site 1 events'; end if;
  select count(*) into n from public.ev_sheet_versions where event_id = ev1;
  if n <> 0 then reset role; raise exception 'EVENTS TEST FAILED: E9 site 2 sees site 1 sheets'; end if;
  select count(*) into n from public.ev_spaces where location_id = loc;
  reset role;
  if n <> 0 then raise exception 'EVENTS TEST FAILED: E9 site 2 sees site 1 rooms'; end if;
  npass := npass + 1;

  -- E10 Action Centre: managers see numbers due and changed sheets; the owner of a task
  -- sees it; the team sees no manager items
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_set_status(org_a, ev2, 'confirmed', null);
  perform public.ev_save_event(org_a, ev2, null, garden, 'Jones party', 'party', d0 + interval '2 hours', d0 + interval '8 hours',
    40, current_date + 1, 'reception', null, null, null);
  select count(*) into n from public.action_items(org_a) where kind = 'event_numbers_due' and ref_id = ev2;
  if n <> 1 then reset role; raise exception 'EVENTS TEST FAILED: E10 no final numbers item'; end if;
  select count(*) into n from public.action_items(org_a) where kind = 'event_sheet_unissued' and ref_id = ev2 and detail = 'new';
  if n <> 1 then reset role; raise exception 'EVENTS TEST FAILED: E10 no unissued sheet item'; end if;
  perform public.ev_save_task(org_a, null, ev2, 'Call the DJ', current_date - 1, us);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'event_task_mine' and severity = 2;
  if n <> 1 then reset role; raise exception 'EVENTS TEST FAILED: E10 overdue task not shown to its owner'; end if;
  select count(*) into n from public.action_items(org_a) where kind in ('event_numbers_due', 'event_sheet_unissued');
  reset role;
  if n <> 0 then raise exception 'EVENTS TEST FAILED: E10 team member sees manager items'; end if;
  npass := npass + 1;

  -- E11 Report: confirmed and completed events, guests and quoted value for managers;
  -- nothing for the team
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  past := public.ev_save_event(org_a, null, loc, hall, 'Charity dinner', 'private_dining', now() - interval '2 days',
    now() - interval '2 days' + interval '4 hours', 50, null, 'banquet', null, null,
    jsonb_build_object('quoted_total_pence', 300000));
  perform public.ev_set_status(org_a, past, 'confirmed', null);
  perform public.ev_set_status(org_a, past, 'completed', null);
  rep := public.report_events(org_a, private.org_today(org_a) - 7, private.org_today(org_a) + 14, loc);
  reset role;
  -- confirmed: Smith wedding (96 final, £12,500), Jones party (40); completed: charity dinner (50, £3,000)
  if (rep -> 'properties' -> 0 ->> 'completed')::int <> 1 or (rep -> 'properties' -> 0 ->> 'confirmed')::int <> 2
     or (rep -> 'properties' -> 0 ->> 'guests')::int <> 186
     or (rep -> 'properties' -> 0 ->> 'quoted_pence')::bigint <> 1550000 then
    raise exception 'EVENTS TEST FAILED: E11 report %', rep;
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin rep := public.report_events(org_a, private.org_today(org_a) - 7, private.org_today(org_a) + 14, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok and jsonb_array_length(rep -> 'properties') <> 0 then
    raise exception 'EVENTS TEST FAILED: E11 team member got the events report';
  end if;
  npass := npass + 1;

  -- E12 Isolation: another organisation sees nothing and cannot write
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.ev_events where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'EVENTS TEST FAILED: E12 other organisation sees events'; end if;
  select count(*) into n from public.ev_spaces where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'EVENTS TEST FAILED: E12 other organisation sees rooms'; end if;
  ok := false;
  begin perform public.ev_set_status(org_a, ev1, 'cancelled', 'Not mine');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EVENTS TEST FAILED: E12 other organisation cancelled an event'; end if;
  ok := false;
  begin perform public.ev_save_task(org_b, null, ev1, 'Sneaky', current_date, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'EVENTS TEST FAILED: E12 cross-organisation task accepted'; end if;
  npass := npass + 1;

  raise exception 'EVENTS TESTS PASSED (%/12)', npass;
end;
$t$;
