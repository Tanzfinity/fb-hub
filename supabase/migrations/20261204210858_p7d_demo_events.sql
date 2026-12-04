-- Phase 7D: events in the Oakmere showcase demo (step 21 of the builder).
-- Rooms at both properties; a wedding with two issued function sheet versions, dietary
-- needs and tasks; a Christmas lunch whose final numbers are overdue and whose sheet is
-- not issued yet; a board meeting tomorrow; a provisional party, an open enquiry, a
-- completed dinner and a cancelled booking at the House; and a confirmed private dining
-- event at the Brasserie. All written through the same functions the app uses.

create or replace function private.demo_events(p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login uuid := (p_users ->> 'login')::uuid;
  v_gm uuid := coalesce(p_users ->> 'gm', p_users ->> 'login')::uuid;
  v_bmgr uuid := coalesce(p_users ->> 'bmgr', p_users ->> 'login')::uuid;
  v_chef uuid := coalesce(p_users ->> 'chef', p_users ->> 'login')::uuid;
  v_orangery uuid; v_library uuid; v_terrace uuid; v_pdr uuid;
  v_wedding uuid; v_xmas uuid; v_board uuid; v_party uuid; v_quiz uuid; v_anniv uuid; v_tech uuid; v_patel uuid;
  v_task uuid;
begin
  -- The House: the general manager runs events.
  perform set_config('request.jwt.claims', json_build_object('sub', v_gm, 'role', 'authenticated')::text, true);
  v_orangery := public.ev_save_space(p_org, null, p_a, 'The Orangery', 120, 180, 'Glass roof; dance floor on request. Step-free access from the car park.');
  v_library := public.ev_save_space(p_org, null, p_a, 'The Library', 24, 30, 'Screen and HDMI. Quiet room: no amplified music.');
  v_terrace := public.ev_save_space(p_org, null, p_a, 'Terrace Room', 70, 100, 'Opens onto the terrace. Heaters for outdoor drinks.');

  -- A wedding in nine days: confirmed, two issued versions of the sheet.
  v_wedding := public.ev_save_event(p_org, null, p_a, v_orangery, 'Harper and Singh wedding', 'wedding',
    ((p_today + 9) + time '13:00') at time zone 'Europe/London', ((p_today + 9) + time '23:30') at time zone 'Europe/London',
    110, p_today + 2, 'cabaret', 'Ceremony in the garden at 13:30 (Orangery if wet). Speeches before the main course. Taxi rank booked for 23:15.',
    v_gm, jsonb_build_object('contact_name', 'Priya Singh', 'phone', '07700 900123', 'email', 'priya.singh@example.com',
      'quoted_total_pence', 1485000, 'deposit_pence', 300000, 'deposit_due_on', p_today - 60, 'deposit_paid_on', p_today - 58,
      'sales_notes', 'Package B with upgraded wine. Balance due 14 days before. Asked about a late bar extension (licence check needed).'));
  perform public.ev_set_status(p_org, v_wedding, 'confirmed', null);
  perform public.ev_save_sheet(p_org, v_wedding, $j$[
    {"section":"timings","at_time":"13:00","description":"Guests arrive; welcome drinks on the lawn"},
    {"section":"timings","at_time":"13:30","description":"Ceremony in the garden"},
    {"section":"timings","at_time":"15:30","description":"Call to the Orangery for the wedding breakfast"},
    {"section":"timings","at_time":"19:30","description":"First dance; bar opens"},
    {"section":"timings","at_time":"21:00","description":"Evening food"},
    {"section":"food","description":"Three-course wedding breakfast (set menu B)","quantity":110,"unit_price_pence":6200},
    {"section":"food","description":"Evening bacon and sausage rolls","quantity":140,"unit_price_pence":650},
    {"section":"drinks","description":"Prosecco on arrival","quantity":110,"unit_price_pence":850},
    {"section":"drinks","description":"Half a bottle of wine per guest with the meal","quantity":55,"unit_price_pence":2800},
    {"section":"room","description":"Cabaret rounds of 10, top table for 8, cake table by the window"},
    {"section":"equipment","description":"PA and two radio microphones for speeches"},
    {"section":"staffing","description":"12 front of house, 6 kitchen, 2 bar from 19:00"}
  ]$j$::jsonb, $j$[
    {"guest_label":"Table 2, seat 5","guests":1,"requirement":"Coeliac","allergens":["gluten"]},
    {"guest_label":"Table 6, seat 1","guests":1,"requirement":"Peanut and tree nut allergy (carries an adrenaline pen)","allergens":["peanuts","tree_nuts"]},
    {"guest_label":"Table 8","guests":2,"requirement":"Vegan","allergens":["milk","eggs"]},
    {"guest_label":"Top table, seat 3","guests":1,"requirement":"Pescatarian"}
  ]$j$::jsonb);
  perform public.ev_issue_sheet(p_org, v_wedding, null);
  perform public.ev_save_event(p_org, v_wedding, null, v_orangery, 'Harper and Singh wedding', 'wedding',
    ((p_today + 9) + time '13:00') at time zone 'Europe/London', ((p_today + 9) + time '23:30') at time zone 'Europe/London',
    110, p_today + 2, 'cabaret', 'Ceremony in the garden at 13:30 (Orangery if wet). Speeches after the main course, not before. Taxi rank booked for 23:15.',
    v_gm, jsonb_build_object('contact_name', 'Priya Singh', 'phone', '07700 900123', 'email', 'priya.singh@example.com',
      'quoted_total_pence', 1485000, 'deposit_pence', 300000, 'deposit_due_on', p_today - 60, 'deposit_paid_on', p_today - 58,
      'sales_notes', 'Package B with upgraded wine. Balance due 14 days before. Asked about a late bar extension (licence check needed).'));
  perform public.ev_issue_sheet(p_org, v_wedding, 'Speeches moved to after the main course.');
  perform public.ev_save_task(p_org, null, v_wedding, 'Confirm the florist''s delivery time', p_today + 5, v_gm);
  perform public.ev_save_task(p_org, null, v_wedding, 'Print the table plan and place cards', p_today + 1, v_login);
  perform public.ev_save_task(p_org, null, v_wedding, 'Walk the kitchen through the dietary list', p_today + 7, v_chef);

  -- A Christmas lunch in three days: final numbers overdue, sheet not issued yet.
  v_xmas := public.ev_save_event(p_org, null, p_a, v_terrace, 'Oakmere Rotary Christmas lunch', 'christmas',
    ((p_today + 3) + time '12:00') at time zone 'Europe/London', ((p_today + 3) + time '16:00') at time zone 'Europe/London',
    64, p_today - 1, 'banquet', 'Raffle after dessert. Crackers on the tables.', v_gm,
    jsonb_build_object('contact_name', 'Geoff Barnes', 'company', 'Oakmere Rotary Club', 'phone', '01632 960441',
      'quoted_total_pence', 268800, 'deposit_pence', 50000, 'deposit_paid_on', p_today - 30));
  perform public.ev_set_status(p_org, v_xmas, 'confirmed', null);
  perform public.ev_save_sheet(p_org, v_xmas, $j$[
    {"section":"timings","at_time":"12:00","description":"Mulled wine on arrival"},
    {"section":"timings","at_time":"12:45","description":"Sit down for lunch"},
    {"section":"food","description":"Christmas lunch, three courses","quantity":64,"unit_price_pence":3800},
    {"section":"drinks","description":"Mulled wine","quantity":64,"unit_price_pence":450}
  ]$j$::jsonb, $j$[
    {"guest_label":"Table 1","guests":3,"requirement":"Vegetarian"},
    {"guest_label":"Table 4, seat 2","guests":1,"requirement":"Lactose intolerant","allergens":["milk"]}
  ]$j$::jsonb);
  perform public.ev_save_task(p_org, null, v_xmas, 'Chase final numbers from the Rotary secretary', p_today - 1, v_gm);

  -- A board meeting tomorrow, sheet issued.
  v_board := public.ev_save_event(p_org, null, p_a, v_library, 'Brennan Legal board meeting', 'meeting',
    ((p_today + 1) + time '09:30') at time zone 'Europe/London', ((p_today + 1) + time '15:00') at time zone 'Europe/London',
    12, null, 'boardroom', 'Confidential meeting: knock before entering.', v_gm,
    jsonb_build_object('contact_name', 'Hannah Okafor', 'company', 'Brennan Legal LLP', 'email', 'events@brennan.example',
      'quoted_total_pence', 84000));
  perform public.ev_set_status(p_org, v_board, 'confirmed', null);
  perform public.ev_set_final_numbers(p_org, v_board, 12);
  perform public.ev_save_sheet(p_org, v_board, $j$[
    {"section":"timings","at_time":"09:15","description":"Coffee, tea and pastries ready"},
    {"section":"timings","at_time":"12:30","description":"Working lunch served in the room"},
    {"section":"food","description":"Sandwich platters and fruit","quantity":12,"unit_price_pence":1450},
    {"section":"equipment","description":"Screen, HDMI and a flip chart"}
  ]$j$::jsonb, $j$[{"guest_label":"Seat by the window","guests":1,"requirement":"Halal"}]$j$::jsonb);
  perform public.ev_issue_sheet(p_org, v_board, null);
  v_task := public.ev_save_task(p_org, null, v_board, 'Order flip chart paper', p_today - 2, v_gm);
  perform public.ev_set_task_done(p_org, v_task, true);

  -- A provisional party, an open enquiry, a completed dinner and a cancelled booking.
  v_party := public.ev_save_event(p_org, null, p_a, v_terrace, 'Morgan 40th birthday', 'party',
    ((p_today + 20) + time '19:00') at time zone 'Europe/London', ((p_today + 21) + time '00:30') at time zone 'Europe/London',
    80, p_today + 13, 'reception', null, null,
    jsonb_build_object('contact_name', 'Ellie Morgan', 'phone', '07700 900456', 'quoted_total_pence', 320000,
      'deposit_pence', 50000, 'deposit_due_on', p_today + 5));
  perform public.ev_set_status(p_org, v_party, 'provisional', null);
  v_quiz := public.ev_save_event(p_org, null, p_a, null, 'Charity quiz night', 'other',
    ((p_today + 35) + time '19:00') at time zone 'Europe/London', ((p_today + 35) + time '22:30') at time zone 'Europe/London',
    50, null, null, null, null,
    jsonb_build_object('contact_name', 'Sam Hughes', 'company', 'Oakmere Primary PTA', 'sales_notes', 'Asked for a quote with a buffet. Call back on Friday.'));
  v_anniv := public.ev_save_event(p_org, null, p_a, v_library, 'Wilson ruby anniversary dinner', 'private_dining',
    ((p_today - 6) + time '19:00') at time zone 'Europe/London', ((p_today - 6) + time '23:00') at time zone 'Europe/London',
    22, null, 'banquet', null, v_gm, jsonb_build_object('contact_name', 'Margaret Wilson', 'quoted_total_pence', 198000));
  perform public.ev_set_status(p_org, v_anniv, 'confirmed', null);
  perform public.ev_set_final_numbers(p_org, v_anniv, 21);
  perform public.ev_set_status(p_org, v_anniv, 'completed', null);
  v_tech := public.ev_save_event(p_org, null, p_a, v_orangery, 'Oakmere tech meetup', 'conference',
    ((p_today + 12) + time '18:00') at time zone 'Europe/London', ((p_today + 12) + time '21:00') at time zone 'Europe/London',
    90, null, 'theatre', null, null, jsonb_build_object('company', 'Oakmere Digital', 'quoted_total_pence', 135000));
  perform public.ev_set_status(p_org, v_tech, 'provisional', null);
  perform public.ev_set_status(p_org, v_tech, 'cancelled', 'Organiser moved the meetup online.');

  -- The Brasserie: the manager runs a private dining booking.
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);
  v_pdr := public.ev_save_space(p_org, null, p_b, 'Private Dining Room', 16, 20, 'One long table. Own sound system.');
  v_patel := public.ev_save_event(p_org, null, p_b, v_pdr, 'Patel family celebration', 'private_dining',
    ((p_today + 5) + time '19:00') at time zone 'Europe/London', ((p_today + 5) + time '23:00') at time zone 'Europe/London',
    14, p_today + 3, 'banquet', 'Birthday cake brought in by the family at 21:30: plate it with candles.', v_bmgr,
    jsonb_build_object('contact_name', 'Ravi Patel', 'phone', '07700 900789', 'quoted_total_pence', 98000,
      'deposit_pence', 20000, 'deposit_paid_on', p_today - 10));
  perform public.ev_set_status(p_org, v_patel, 'confirmed', null);
  perform public.ev_save_sheet(p_org, v_patel, $j$[
    {"section":"timings","at_time":"19:00","description":"Arrival drinks"},
    {"section":"timings","at_time":"19:45","description":"Sharing starters to the table"},
    {"section":"timings","at_time":"21:30","description":"Birthday cake with candles"},
    {"section":"food","description":"Brasserie sharing menu","quantity":14,"unit_price_pence":5500},
    {"section":"drinks","description":"Champagne toast","quantity":14,"unit_price_pence":1200}
  ]$j$::jsonb, $j$[
    {"guest_label":"Seat 4","guests":1,"requirement":"Sesame allergy","allergens":["sesame"]},
    {"guest_label":"Seats 9 and 10","guests":2,"requirement":"Vegetarian, no egg","allergens":["eggs"]}
  ]$j$::jsonb);
  perform public.ev_issue_sheet(p_org, v_patel, null);
  perform public.ev_save_task(p_org, null, v_patel, 'Write the welcome board', p_today + 4, v_bmgr);
end;
$$;
revoke all on function private.demo_events(uuid, uuid, uuid, jsonb, date) from public, anon, authenticated;

-- Step 21 of the builder.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform private.demo_stock(v_org, v_a, v_b, v_users, v_today);\n';
  v_new text := E'  perform private.demo_stock(v_org, v_a, v_b, v_users, v_today);\n\n'
    || E'  -- 21. Events and banqueting (Phase 7D, 04/12/2026).\n'
    || E'  perform private.demo_events(v_org, v_a, v_b, v_users, v_today);\n';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: stock step not found';
  end if;
  if position('demo_events' in v_def) = 0 then
    execute replace(v_def, v_old, v_new);
  end if;
end;
$$;
