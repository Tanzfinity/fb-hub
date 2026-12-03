-- F&B Hub · Showcase demo: food safety records (Phase 5b, approved 03/12/2026).
-- Adds private.demo_food_safety(), called by private.build_showcase_demo() before it
-- finishes. Nothing is rebuilt here: the owner decides when the demo is rebuilt.
--
-- Records are added the normal way (as the person, through the triggers), then the
-- platform back-dates them so the demo has two weeks of history. Past problems get a
-- corrective action that is already resolved at a realistic time. All data is fictional.

create or replace function private.demo_food_safety(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_dept jsonb, p_login uuid, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_tz constant text := 'Europe/London';
  v_eq jsonb := '{}';
  v_task jsonb := '{}';
  v_id uuid;
  v_ca uuid;
  v_at timestamptz;
  v_reading numeric;
  v_who text;
  v_idx int;
  v_period date;
  v_end date;
  v_late boolean;
  e record;
  t record;
  p record;
begin
  -- 1. Equipment, set up by each kitchen's manager.
  for e in select * from (values
    ('A', 'chef', 'Walk-in fridge', 'fridge', null::numeric, 5::numeric),
    ('A', 'chef', 'Walk-in freezer', 'freezer', null, -18),
    ('A', 'chef', 'Pastry fridge', 'fridge', null, 5),
    ('A', 'chef', 'Hot cupboard', 'hot_hold', 63, null),
    ('B', 'km', 'Prep fridge', 'fridge', null, 5),
    ('B', 'km', 'Dessert display fridge', 'display', null, 8),
    ('B', 'km', 'Under-counter freezer', 'freezer', null, -18),
    ('B', 'km', 'Bain-marie', 'hot_hold', 63, null)) x(site, who, name, kind, min_c, max_c)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', p_users ->> e.who, 'role', 'authenticated')::text, true);
    insert into public.fs_equipment (organisation_id, location_id, name, kind, min_c, max_c)
    values (p_org, case when e.site = 'A' then p_a else p_b end, e.name, e.kind, e.min_c, e.max_c)
    returning id into v_id;
    v_eq := v_eq || jsonb_build_object(e.name, v_id);
  end loop;

  -- 2. Two readings a day for the last 13 days and this morning. The pastry fridge has
  --    no reading today, so "No temperature logged today" shows after midday.
  for d in reverse 13..0 loop
    v_idx := 0;
    for e in select f.id, f.name, f.kind, f.location_id from public.fs_equipment f
             where f.organisation_id = p_org order by f.location_id = p_b, f.name loop
      v_idx := v_idx + 1;
      for slot in 0..1 loop
        continue when d = 0 and (slot = 1 or e.name = 'Pastry fridge');
        v_at := ((p_today - d) + case when slot = 0 then time '08:05' else time '16:35' end) at time zone c_tz
                + make_interval(mins => v_idx * 2);
        continue when v_at > now() - interval '5 minutes';
        v_reading := case e.kind
          when 'fridge' then 2.5 + ((d * 7 + v_idx * 3 + slot * 5) % 18) / 10.0
          when 'display' then 4.0 + ((d * 5 + slot * 3) % 25) / 10.0
          when 'freezer' then -21.0 + ((d + v_idx + slot) % 3)
          else 66.0 + ((d * 3 + slot) % 8) end;
        v_who := case when e.location_id = p_b then case when slot = 0 then 'km' else 'bsup' end
                      when slot = 0 then case when d % 2 = 0 then 'chef' else 'sous2' end else 'sous1' end;
        -- Three problems: two in the past (resolved), one this morning (still open).
        if d = 5 and slot = 0 and e.name = 'Walk-in fridge' then v_reading := 8.2;
        elsif d = 2 and slot = 1 and e.name = 'Bain-marie' then v_reading := 58;
        elsif d = 0 and e.name = 'Dessert display fridge' then v_reading := 9.1;
        end if;
        perform set_config('request.jwt.claims', json_build_object('sub', p_users ->> v_who, 'role', 'authenticated')::text, true);
        insert into public.fs_temperature_logs (client_id, organisation_id, location_id, equipment_id, reading_c, action_taken)
        values (gen_random_uuid(), p_org, e.location_id, e.id, v_reading,
                case e.name
                  when 'Walk-in fridge' then 'Door left open during a delivery. Closed it and moved the most sensitive stock to the pastry fridge.'
                  when 'Bain-marie' then 'Reheated the sauces to 75°C and turned the bain-marie up.'
                  when 'Dessert display fridge' then 'Moved the desserts to the prep fridge and called the engineer.'
                end)
        returning id, corrective_action_id into v_id, v_ca;
        update public.fs_temperature_logs set recorded_at = v_at,
          action_taken = case when in_range then null else action_taken end
        where id = v_id;
        if v_ca is not null then
          update public.corrective_actions set created_at = v_at where id = v_ca;
          if d > 0 then
            perform private.demo_resolve_action(v_ca, v_id, 'temperature',
              p_users ->> case when e.location_id = p_b then 'km' else 'chef' end,
              v_at + interval '40 minutes',
              case e.name when 'Walk-in fridge' then 'Rechecked after 30 minutes at 3.6°C. Delivery procedure reminded at briefing.'
                          else 'Rechecked at 68°C. Bain-marie thermostat checked by maintenance.' end);
          end if;
        end if;
      end loop;
    end loop;
  end loop;

  -- 3. Deliveries (goods-in checks). One rejected and one accepted with an issue.
  for p in select * from (values
    (13, 'A', 'sous2', 'Vale Fresh Produce', 'Vegetables, herbs, fruit', 'VF-20417', 4.1::numeric, null::numeric, true, true, 'accepted', null),
    (12, 'A', 'chef', 'Meadow Dairy Co', 'Milk, cream, butter, eggs', 'MD-8812', 3.6, null, true, true, 'accepted', null),
    (11, 'B', 'km', 'Northern Catering Supplies', 'Dry goods, frozen chips', 'NCS-55120', null, -19.5, true, true, 'accepted', null),
    (10, 'A', 'sous2', 'Coastline Fish Merchants', 'Haddock, salmon, mussels', 'CF-3307', 1.8, null, true, true, 'accepted', null),
    (8, 'B', 'km', 'Vale Fresh Produce', 'Salad, vegetables', 'VF-20488', 4.5, null, true, true, 'accepted', null),
    (6, 'A', 'sous2', 'Coastline Fish Merchants', 'Haddock, cod', 'CF-3341', 9.5, null, true, true, 'rejected',
       'Fish arrived at 9.5°C. Rejected and returned with the driver.'),
    (5, 'A', 'chef', 'Meadow Dairy Co', 'Milk, cream, crème fraîche', 'MD-8890', 3.2, null, true, true, 'accepted', null),
    (3, 'B', 'km', 'Northern Catering Supplies', 'Tinned tomatoes, flour, frozen peas', 'NCS-55301', null, -18.6, false, true,
       'accepted_with_issue', 'Two cases of tinned tomatoes dented. Accepted, kept apart and credit requested.'),
    (2, 'A', 'sous2', 'Vale Fresh Produce', 'Vegetables, herbs', 'VF-20590', 3.9, null, true, true, 'accepted', null),
    (1, 'B', 'km', 'Meadow Dairy Co', 'Milk, butter, eggs', 'MD-8931', 4.4, null, true, true, 'accepted', null),
    (0, 'A', 'chef', 'Coastline Fish Merchants', 'Salmon, mussels', 'CF-3388', 2.2, null, true, true, 'accepted', null))
    x(d, site, who, supplier, items, invoice, chilled, frozen, packaging_ok, dates_ok, outcome, issue)
  loop
    v_at := ((p_today - p.d) + time '07:20') at time zone c_tz;
    continue when v_at > now() - interval '5 minutes';
    perform set_config('request.jwt.claims', json_build_object('sub', p_users ->> p.who, 'role', 'authenticated')::text, true);
    insert into public.fs_deliveries (client_id, organisation_id, location_id, supplier_name, items, invoice_ref,
      chilled_temp_c, frozen_temp_c, packaging_ok, dates_ok, outcome, issue)
    values (gen_random_uuid(), p_org, case when p.site = 'A' then p_a else p_b end, p.supplier, p.items, p.invoice,
      p.chilled, p.frozen, p.packaging_ok, p.dates_ok, p.outcome, p.issue)
    returning id, corrective_action_id into v_id, v_ca;
    update public.fs_deliveries set recorded_at = v_at where id = v_id;
    if v_ca is not null then
      update public.corrective_actions set created_at = v_at where id = v_ca;
      if p.outcome = 'rejected' then
        perform private.demo_resolve_action(v_ca, v_id, 'delivery', p_users ->> 'chef', v_at + interval '1 day 2 hours',
          'Supplier credited the order and redelivered the next morning at 2.1°C.');
      end if;
    end if;
  end loop;

  -- 4. Cleaning schedules, started a week ago.
  for t in select * from (values
    ('A', 'chef', 'Clean and sanitise food preparation surfaces', 'Main kitchen', 'daily',
     'Clear and scrape, wash with hot soapy water, apply sanitiser and leave for the contact time on the label, rinse food-contact surfaces, air dry.',
     'Sanitiser D10 (1:40)'),
    ('A', 'chef', 'Deep clean the fryers', 'Main kitchen: fryers', 'weekly',
     'Switch off and let the oil cool, drain and filter, boil out with fryer cleaner, rinse twice, dry fully before refilling.',
     'Fryer boil-out cleaner'),
    ('A', 'chef', 'Clean and sanitise the walk-in fridge', 'Walk-in fridge', 'weekly',
     'Move stock to the pastry fridge, wash shelves and walls, sanitise, check door seals, return stock in date order.',
     'Sanitiser D10 (1:40)'),
    ('A', 'chef', 'Clean the extraction canopy filters', 'Main kitchen: canopy', 'monthly',
     'Remove the filters, soak in degreaser, rinse, dry and refit. Wipe the canopy inside and out.',
     'Heavy-duty degreaser'),
    ('B', 'km', 'Clean and sanitise prep surfaces', 'Brasserie kitchen', 'daily',
     'Clear and scrape, wash with hot soapy water, apply sanitiser for the contact time, rinse, air dry.',
     'Sanitiser D10 (1:40)'),
    ('B', 'bmgr', 'Descale the coffee machine', 'Brasserie bar', 'weekly',
     'Run the descaling programme, flush the group heads, clean the steam wands and drip tray.',
     'Descaler (as the machine maker says)'),
    ('B', 'km', 'Clean the dessert display fridge', 'Brasserie: display fridge', 'weekly',
     'Move desserts to the prep fridge, wash and sanitise shelves and glass, check the thermometer.',
     'Sanitiser D10 (1:40)')) x(site, who, title, area, frequency, method, chemicals)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', p_users ->> t.who, 'role', 'authenticated')::text, true);
    insert into public.fs_cleaning_tasks (organisation_id, location_id, title, area, frequency, method, chemicals, starts_on)
    values (p_org, case when t.site = 'A' then p_a else p_b end, t.title, t.area, t.frequency, t.method, t.chemicals, p_today - 7)
    returning id into v_id;
    v_task := v_task || jsonb_build_object(t.title, v_id);

    -- Sign-offs for each period since then. Left undone on purpose: the brasserie's
    -- prep surfaces yesterday (shows as missed) and anything due later today or this week.
    for v_period in select distinct private.fs_period_start(t.frequency, g::date)
                    from generate_series(p_today - 7, p_today, interval '1 day') g order by 1 loop
      v_end := private.fs_period_end(t.frequency, v_period);
      continue when v_end < p_today - 7;
      continue when t.site = 'B' and t.frequency = 'daily' and v_period >= p_today - 1;
      continue when t.frequency <> 'daily' and v_end >= p_today and t.title not like 'Deep clean%';
      if t.frequency = 'daily' then
        v_at := (v_period + case when t.site = 'A' then time '22:15' else time '22:40' end) at time zone c_tz;
      else
        v_at := (greatest(v_period, p_today - 7, least(v_end - 1, p_today - 1)) + time '15:00') at time zone c_tz;
      end if;
      v_late := t.frequency = 'daily' and t.site = 'A' and v_period = p_today - 3;
      if v_late then v_at := v_at + interval '9 hours 25 minutes'; end if;   -- first thing next morning
      if v_period = p_today and t.frequency = 'daily' then
        v_at := least(now() - interval '10 minutes', (p_today + time '10:30') at time zone c_tz);
      end if;
      continue when v_at > now() - interval '5 minutes' or v_at < (v_period at time zone c_tz);
      perform set_config('request.jwt.claims', json_build_object('sub', p_users ->> case
        when t.site = 'A' and t.frequency = 'daily' then 'sous1'
        when t.site = 'A' then 'sous2'
        when t.title like 'Descale%' then 'bsup'
        else 'km' end, 'role', 'authenticated')::text, true);
      insert into public.fs_cleaning_signoffs (client_id, organisation_id, location_id, task_id, period_start, note)
      values (gen_random_uuid(), p_org, case when t.site = 'A' then p_a else p_b end, v_id, v_period,
              case when v_late then 'Missed at close after a late function. Done first thing before breakfast service.'
                   else 'Demo history' end)
      returning id into v_ca;
      update public.fs_cleaning_signoffs
      set signed_at = v_at, late = v_late, note = case when v_late then note end
      where id = v_ca;
    end loop;
  end loop;

  -- 5. Food safety issues from Report an issue.
  perform set_config('request.jwt.claims', json_build_object('sub', p_users ->> 'sous2', 'role', 'authenticated')::text, true);
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, food_category, severity, title, description)
  values (p_org, p_a, (p_dept ->> 'AK')::uuid, 'food_safety', 'pest', 'high', 'Mouse droppings behind the dry store shelving',
          'Found during the weekly clean. Area cleared and food checked; nothing open was affected.')
  returning id into v_id;
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated')::text, true);
  update public.incident_reports set status = 'resolved',
    resolution_notes = 'Pest control visited the same day, sealed a gap behind the shelving and set monitoring points. Area deep cleaned.'
  where id = v_id;
  perform set_config('request.jwt.claims', json_build_object('sub', p_users ->> 'bsup', 'role', 'authenticated')::text, true);
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, food_category, severity, title, description)
  values (p_org, p_b, (p_dept ->> 'BF')::uuid, 'food_safety', 'foreign_body', 'medium', 'Guest found a small piece of plastic in a salad',
          'Plate and plastic kept for the kitchen manager. Guest offered a replacement dish and did not want anything else.');
end;
$$;

-- Replaces the open action a back-dated problem opened with one already resolved at
-- the right time (resolving through the app always records "now").
create or replace function private.demo_resolve_action(
  p_action uuid, p_source uuid, p_source_type text, p_by text, p_at timestamptz, p_resolution text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.corrective_actions;
  v_new uuid;
begin
  select * into a from public.corrective_actions where id = p_action;
  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details,
    status, resolution, resolved_by, resolved_at, created_by, created_at)
  values (a.organisation_id, a.location_id, a.source_type, a.source_id, a.title, a.details,
    'resolved', p_resolution, p_by::uuid, p_at, a.created_by, a.created_at)
  returning id into v_new;
  if p_source_type = 'temperature' then
    update public.fs_temperature_logs set corrective_action_id = v_new where id = p_source;
  else
    update public.fs_deliveries set corrective_action_id = v_new where id = p_source;
  end if;
  delete from public.corrective_actions where id = p_action;
  update public.notifications set read_at = p_at, created_at = a.created_at
  where organisation_id = a.organisation_id and kind = 'corrective_action.created' and title = a.title;
end;
$$;

revoke all on function private.demo_food_safety(uuid, uuid, uuid, jsonb, jsonb, uuid, date) from public, anon, authenticated;
revoke all on function private.demo_resolve_action(uuid, uuid, text, text, timestamptz, text) from public, anon, authenticated;

-- The builder calls the food safety step just before it finishes.
do $patch$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform set_config(''request.jwt.claims'', '''', true);\n  update private.showcase_demo';
  v_new text := E'  -- 12. Food safety records (Phase 5b).\n'
             || E'  perform private.demo_food_safety(v_org, v_a, v_b, v_users, v_dept, v_login, v_today);\n\n'
             || v_old;
begin
  if position('private.demo_food_safety' in v_def) > 0 then
    return;   -- already patched
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  execute replace(v_def, v_old, v_new);
  revoke all on function private.build_showcase_demo() from public, anon, authenticated;
end;
$patch$;
