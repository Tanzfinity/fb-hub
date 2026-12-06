-- Oakmere showcase demo: function sheet extras (step 23 of the builder, owner request 06/12/2026).
-- Four extra fields with answers on several events, three templates (priced and unpriced lines,
-- answers), a corporate away day built from a template by a sheet writer, lines added by sheet
-- writers (a Duty Manager, a Sous Chef and the Brasserie Supervisor) with the priced lines left
-- as they were, readers (departments and a named person), newly issued versions that carry
-- "Extra details", and email / PDF share records. Everything goes through the same ev_* and
-- log_export functions the app uses, acting as the fictional people, so permission checks and
-- audit triggers behave as in real use. Fictional data only; no health details in the answers.
-- Menus are not added here (a file cannot be stored from SQL): after a rebuild, upload the
-- fictional menu through the app and issue the wedding sheet again (docs/PROGRESS.md §4).

-- A sheet writer's (or manager's) save: the stored lines as they are (prices are sent back as
-- stored, and are ignored for a writer), quantities changed by description where asked, the new
-- lines added at the end, and the dietary needs sent back unchanged.
create or replace function private.demo_ev_sheet_write(p_org uuid, p_event uuid, p_add jsonb, p_qty jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lines jsonb;
  v_dietary jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'section', l.section, 'at_time', to_char(l.at_time, 'HH24:MI'),
           'description', l.description,
           'quantity', coalesce((p_qty ->> l.description)::integer, l.quantity),
           'unit_price_pence', l.unit_price_pence, 'notes', l.notes) order by l.position), '[]'::jsonb)
  into v_lines
  from public.ev_sheet_lines l where l.event_id = p_event;
  select coalesce(jsonb_agg(jsonb_build_object(
           'guest_label', d.guest_label, 'guests', d.guests, 'requirement', d.requirement,
           'allergens', to_jsonb(d.allergens)) order by d.position), '[]'::jsonb)
  into v_dietary
  from public.ev_dietary d where d.event_id = p_event;
  perform public.ev_save_sheet(p_org, p_event, v_lines || coalesce(p_add, '[]'::jsonb), v_dietary);
end;
$$;
revoke all on function private.demo_ev_sheet_write(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;

create or replace function private.demo_event_sheets(p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login uuid := (p_users ->> 'login')::uuid;
  v_gm uuid := coalesce(p_users ->> 'gm', p_users ->> 'login')::uuid;
  v_dm uuid := coalesce(p_users ->> 'dm1', p_users ->> 'login')::uuid;
  v_sous uuid := coalesce(p_users ->> 'sous1', p_users ->> 'login')::uuid;
  v_rm uuid := coalesce(p_users ->> 'rm', p_users ->> 'login')::uuid;
  v_bmgr uuid := coalesce(p_users ->> 'bmgr', p_users ->> 'login')::uuid;
  v_bsup uuid := coalesce(p_users ->> 'bsup', p_users ->> 'login')::uuid;
  v_cake uuid; v_wine uuid; v_ent uuid; v_arrive uuid;
  v_t_wedding uuid; v_t_corp uuid; v_t_tea uuid;
  v_wedding uuid; v_xmas uuid; v_party uuid; v_patel uuid; v_away uuid;
  v_library uuid;
  v_kitchen_a uuid; v_bar_a uuid; v_rest_a uuid; v_kitchen_b uuid;
  v_ver integer;
begin
  select id into v_wedding from public.ev_events where organisation_id = p_org and title = 'Harper and Singh wedding';
  select id into v_xmas from public.ev_events where organisation_id = p_org and title = 'Oakmere Rotary Christmas lunch';
  select id into v_party from public.ev_events where organisation_id = p_org and title = 'Morgan 40th birthday';
  select id into v_patel from public.ev_events where organisation_id = p_org and title = 'Patel family celebration';
  select id into v_library from public.ev_spaces where organisation_id = p_org and location_id = p_a and name = 'The Library';
  select id into v_kitchen_a from public.departments where organisation_id = p_org and location_id = p_a and kind = 'kitchen';
  select id into v_bar_a from public.departments where organisation_id = p_org and location_id = p_a and kind = 'bar';
  select id into v_rest_a from public.departments where organisation_id = p_org and location_id = p_a and kind = 'foh';
  select id into v_kitchen_b from public.departments where organisation_id = p_org and location_id = p_b and kind = 'kitchen';
  if v_wedding is null or v_xmas is null or v_party is null or v_patel is null or v_library is null then
    raise exception 'demo builder: run the events step (21) before the function sheet step';
  end if;

  -- The House: the general manager sets up the extra fields and the templates.
  perform set_config('request.jwt.claims', json_build_object('sub', v_gm, 'role', 'authenticated')::text, true);
  v_cake := public.ev_save_field(p_org, null, 'Cake');
  v_wine := public.ev_save_field(p_org, null, 'Wine pairing');
  v_ent := public.ev_save_field(p_org, null, 'Entertainment');
  v_arrive := public.ev_save_field(p_org, null, 'Arrival and parking');

  v_t_wedding := public.ev_save_template(p_org, null, 'Wedding package', 'wedding',
    jsonb_build_object(v_cake::text, 'Couple to confirm the cake supplier and when it is cut.',
                       v_ent::text, 'Couple to confirm band or DJ set times.'),
    $j$[
      {"section":"timings","at_time":"13:00","description":"Guests arrive; welcome drinks"},
      {"section":"timings","at_time":"15:30","description":"Call to the wedding breakfast"},
      {"section":"food","description":"Three-course wedding breakfast","unit_price_pence":5800},
      {"section":"food","description":"Evening buffet","unit_price_pence":1200},
      {"section":"drinks","description":"Glass of prosecco on arrival","unit_price_pence":850},
      {"section":"drinks","description":"Half a bottle of house wine per guest","unit_price_pence":1400},
      {"section":"room","description":"Cabaret rounds of 10, top table and cake table"},
      {"section":"equipment","description":"PA and two radio microphones for speeches"},
      {"section":"staffing","description":"One server per 10 guests for the meal"}
    ]$j$::jsonb);
  v_t_corp := public.ev_save_template(p_org, null, 'Corporate day delegate', 'conference',
    jsonb_build_object(v_arrive::text, 'Delegates park in the main car park and sign in at reception.'),
    $j$[
      {"section":"timings","at_time":"08:45","description":"Registration, coffee and pastries"},
      {"section":"timings","at_time":"10:30","description":"Mid-morning break"},
      {"section":"timings","at_time":"12:30","description":"Buffet lunch"},
      {"section":"timings","at_time":"15:00","description":"Afternoon tea and biscuits"},
      {"section":"food","description":"Day delegate package (refreshments and lunch)","unit_price_pence":4200},
      {"section":"equipment","description":"Screen, projector, flip chart and Wi-Fi details on the tables"},
      {"section":"room","description":"Boardroom layout with water and notepads"}
    ]$j$::jsonb);
  v_t_tea := public.ev_save_template(p_org, null, 'Afternoon tea', 'other',
    jsonb_build_object(v_ent::text, 'None as standard.'),
    $j$[
      {"section":"timings","at_time":"15:00","description":"Afternoon tea served"},
      {"section":"food","description":"Afternoon tea: sandwiches, scones and cakes","unit_price_pence":2850},
      {"section":"drinks","description":"Glass of prosecco (optional upgrade)","unit_price_pence":750},
      {"section":"room","description":"Round tables of six with linen"}
    ]$j$::jsonb);

  -- Answers on the wedding, the Christmas lunch and the provisional party.
  perform public.ev_save_field_values(p_org, v_wedding, jsonb_build_array(
    jsonb_build_object('field_id', v_cake, 'value', 'Three-tier lemon and elderflower cake from Oakmere Bakery, delivered at 11:00. Cut after the speeches.'),
    jsonb_build_object('field_id', v_wine, 'value', 'House Rioja and Picpoul de Pinet with the meal; prosecco for the toast.'),
    jsonb_build_object('field_id', v_ent, 'value', 'String trio during the meal; DJ from 19:30 to 23:00.'),
    jsonb_build_object('field_id', v_arrive, 'value', 'Coach from St Mary''s Church at 13:00. 40 car park spaces kept for guests.')));
  perform public.ev_save_field_values(p_org, v_xmas, jsonb_build_array(
    jsonb_build_object('field_id', v_ent, 'value', 'Raffle after dessert, run by the Rotary secretary.'),
    jsonb_build_object('field_id', v_arrive, 'value', 'Minibus drop-off at the front door at 11:50.')));
  perform public.ev_save_field_values(p_org, v_party, jsonb_build_array(
    jsonb_build_object('field_id', v_cake, 'value', 'Family bring a cake; we plate it with sparklers at 21:30.'),
    jsonb_build_object('field_id', v_ent, 'value', 'Live band 20:00 to 22:00, then playlist.'),
    jsonb_build_object('field_id', v_arrive, 'value', 'Taxis booked for 00:15.')));

  -- Readers: the kitchen and the restaurant manager read the wedding sheet; the kitchen and the
  -- bar read the Christmas lunch sheet.
  perform public.ev_set_sheet_readers(p_org, v_wedding, array[v_kitchen_a], array[v_rm]);
  perform public.ev_set_sheet_readers(p_org, v_xmas, array[v_kitchen_a, v_bar_a], '{}'::uuid[]);

  -- A corporate away day in a fortnight, confirmed.
  v_away := public.ev_save_event(p_org, null, p_a, v_library, 'Calder Engineering away day', 'conference',
    ((p_today + 14) + time '08:45') at time zone 'Europe/London', ((p_today + 14) + time '16:30') at time zone 'Europe/London',
    16, p_today + 7, 'boardroom', 'Strategy day: keep the room clear at lunch, food served in the Orangery bar.', v_gm,
    jsonb_build_object('contact_name', 'Tom Reid', 'company', 'Calder Engineering Ltd', 'email', 'office@calder.example',
      'quoted_total_pence', 67200));
  perform public.ev_set_status(p_org, v_away, 'confirmed', null);

  -- The duty manager (a sheet writer) builds the away day from the template and adds lines to
  -- the wedding sheet; the priced lines stay as the manager set them.
  perform set_config('request.jwt.claims', json_build_object('sub', v_dm, 'role', 'authenticated')::text, true);
  perform public.ev_apply_template(p_org, v_away, v_t_corp);
  perform private.demo_ev_sheet_write(p_org, v_away, $j$[
    {"section":"other","description":"Delegate name badges printed at reception"}
  ]$j$::jsonb);
  perform private.demo_ev_sheet_write(p_org, v_wedding, $j$[
    {"section":"room","description":"Gift table by the entrance with a card box"},
    {"section":"food","description":"Supplier meals for the photographer and DJ at 18:30","quantity":3},
    {"section":"staffing","description":"Porter on the car park from 12:30 to 13:30"}
  ]$j$::jsonb);

  -- A sous chef (a sheet writer) adds kitchen notes to the Christmas lunch, which is not issued.
  perform set_config('request.jwt.claims', json_build_object('sub', v_sous, 'role', 'authenticated')::text, true);
  perform private.demo_ev_sheet_write(p_org, v_xmas, $j$[
    {"section":"food","description":"Vegetarian nut roast for table 1","quantity":3,"notes":"Plated separately, labelled at the pass"},
    {"section":"timings","at_time":"14:15","description":"Mince pies and coffee"}
  ]$j$::jsonb);

  -- The general manager sets the away day numbers, chooses its readers and issues both sheets.
  perform set_config('request.jwt.claims', json_build_object('sub', v_gm, 'role', 'authenticated')::text, true);
  perform private.demo_ev_sheet_write(p_org, v_away, '[]'::jsonb,
    jsonb_build_object('Day delegate package (refreshments and lunch)', 16));
  perform public.ev_set_sheet_readers(p_org, v_away, array[v_rest_a], '{}'::uuid[]);
  perform public.ev_issue_sheet(p_org, v_away, null);
  v_ver := public.ev_issue_sheet(p_org, v_wedding, 'Extra details, supplier meals, gift table and car park porter added.');

  -- The duty manager emails the wedding sheet and saves it as a PDF.
  perform set_config('request.jwt.claims', json_build_object('sub', v_dm, 'role', 'authenticated')::text, true);
  perform public.log_export(p_org, 'event_sheet', jsonb_build_object('event_id', v_wedding, 'version', v_ver, 'via', 'email'));
  perform public.log_export(p_org, 'event_sheet', jsonb_build_object('event_id', v_wedding, 'version', v_ver, 'via', 'pdf'));

  -- The Brasserie: the manager adds answers and the kitchen as readers, the supervisor adds a
  -- line, the manager issues version 2 and the supervisor prints it.
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);
  perform public.ev_save_field_values(p_org, v_patel, jsonb_build_array(
    jsonb_build_object('field_id', v_cake, 'value', 'Family bring the birthday cake at 21:30: plate it with candles.'),
    jsonb_build_object('field_id', v_wine, 'value', 'Champagne for the toast; Malbec and Albariño by the bottle.')));
  perform public.ev_set_sheet_readers(p_org, v_patel, array[v_kitchen_b], '{}'::uuid[]);
  perform set_config('request.jwt.claims', json_build_object('sub', v_bsup, 'role', 'authenticated')::text, true);
  perform private.demo_ev_sheet_write(p_org, v_patel, $j$[
    {"section":"room","description":"Birthday banner over the window and balloons on the chairs"}
  ]$j$::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);
  v_ver := public.ev_issue_sheet(p_org, v_patel, 'Extra details and the birthday banner added.');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bsup, 'role', 'authenticated')::text, true);
  perform public.log_export(p_org, 'event_sheet', jsonb_build_object('event_id', v_patel, 'version', v_ver, 'via', 'pdf'));

  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
end;
$$;
revoke all on function private.demo_event_sheets(uuid, uuid, uuid, jsonb, date) from public, anon, authenticated;

-- Step 23 of the builder, straight after the events step.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform private.demo_events(v_org, v_a, v_b, v_users, v_today);\n';
  v_new text := E'  perform private.demo_events(v_org, v_a, v_b, v_users, v_today);\n\n'
    || E'  -- 23. Function sheet fields, templates, writers, readers and sharing (06/12/2026).\n'
    || E'  perform private.demo_event_sheets(v_org, v_a, v_b, v_users, v_today);\n';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: events step not found';
  end if;
  if position('demo_event_sheets' in v_def) = 0 then
    execute replace(v_def, v_old, v_new);
  end if;
end;
$$;
