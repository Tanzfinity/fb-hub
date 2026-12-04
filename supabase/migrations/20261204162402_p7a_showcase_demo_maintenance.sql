-- Showcase demo: equipment and maintenance (Phase 7A, 04/12/2026).
-- Fictional data only (contractor names are invented; phone numbers are from
-- Ofcom's range reserved for drama, 01632 960000–960999; emails use example.co.uk).
-- Recorded through the same functions the app uses:
--   * the register: food-safety fridges copied in, plus ovens, warewashers,
--     extraction, a boiler, an ice machine and cellar cooling, with service
--     intervals so some services are due soon or overdue and one warranty ends soon;
--   * repair jobs at every stage: urgent and unassigned, assigned to a contractor,
--     waiting for a part, overdue, one raised from a reported issue, fixed with a
--     cost, a planned service booked and a service completed.

create or replace function private.demo_maintenance(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login text := p_users ->> 'login';
  v_chef text := coalesce(p_users ->> 'chef', p_users ->> 'login');
  v_bsup text := coalesce(p_users ->> 'bsup', p_users ->> 'login');
  v_gm uuid := coalesce(p_users ->> 'gm', p_users ->> 'login')::uuid;
  v_oven uuid; v_dish uuid; v_canopy uuid; v_boiler uuid; v_fryer uuid;
  v_ice uuid; v_glass uuid; v_cellar uuid;
  v_job uuid; v_issue uuid;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'maintenance') on conflict do nothing;

  -- The register (as the owner).
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.mt_import_fs_equipment(p_org);

  insert into public.mt_assets (organisation_id, location_id, name, category, make, model, serial_number,
    location_detail, purchased_on, warranty_until, service_interval_months, contractor_name, contractor_phone,
    contractor_email, notes)
  values
    (p_org, p_a, 'Combi oven', 'kitchen', 'Rational', 'iCombi Pro 10-1/1', 'RC-DEMO-4471', 'Main kitchen, hot line',
     p_today - 700, p_today + 20, 12, 'Northline Catering Engineers (fictional)', '01632 960114',
     'service@northline.example.co.uk', 'Descale weekly. Engineer has the door seal part number on file.'),
    (p_org, p_a, 'Pass-through dishwasher', 'kitchen', 'Winterhalter', 'PT-M', 'WH-DEMO-2208', 'Pot wash',
     p_today - 1100, null, 6, 'Clearwater Warewash Services (fictional)', '01632 960287',
     'jobs@clearwater.example.co.uk', null),
    (p_org, p_a, 'Extraction canopy', 'hvac', null, null, null, 'Above the hot line',
     p_today - 2000, null, 6, 'Airflow Ducting Ltd (fictional)', '01632 960350', null,
     'Filters cleaned weekly in house; ductwork deep clean by contractor.'),
    (p_org, p_a, 'Gas boiler', 'building', 'Ideal', 'Commercial 60', 'IB-DEMO-0912', 'Plant room',
     p_today - 1500, null, 12, 'Brightwater Heating (fictional)', '01632 960472', null,
     'Annual gas safety check by a Gas Safe registered engineer.'),
    (p_org, p_a, 'Twin-tank fryer', 'kitchen', 'Valentine', 'EVO 2200', 'VF-DEMO-3317', 'Main kitchen, hot line',
     p_today - 400, p_today + 330, null, 'Northline Catering Engineers (fictional)', '01632 960114', null, null),
    (p_org, p_b, 'Ice machine', 'bar', 'Hoshizaki', 'IM-45CNE', 'HZ-DEMO-7720', 'Back bar',
     p_today - 600, null, 6, 'Polar Bar Services (fictional)', '01632 960519', null,
     'Sanitise every six months; replace the water filter at each service.'),
    (p_org, p_b, 'Glasswasher', 'bar', 'Classeq', 'Hydro 500', 'CQ-DEMO-1184', 'Front bar',
     p_today - 300, p_today + 60, 12, 'Clearwater Warewash Services (fictional)', '01632 960287', null, null),
    (p_org, p_b, 'Cellar cooling unit', 'cellar', null, null, null, 'Cellar',
     p_today - 2400, null, 12, 'Polar Bar Services (fictional)', '01632 960519', null,
     'Keep the condenser clear of empty kegs.')
  on conflict do nothing;

  select id into v_oven from public.mt_assets where location_id = p_a and name = 'Combi oven';
  select id into v_dish from public.mt_assets where location_id = p_a and name = 'Pass-through dishwasher';
  select id into v_canopy from public.mt_assets where location_id = p_a and name = 'Extraction canopy';
  select id into v_boiler from public.mt_assets where location_id = p_a and name = 'Gas boiler';
  select id into v_fryer from public.mt_assets where location_id = p_a and name = 'Twin-tank fryer';
  select id into v_ice from public.mt_assets where location_id = p_b and name = 'Ice machine';
  select id into v_glass from public.mt_assets where location_id = p_b and name = 'Glasswasher';
  select id into v_cellar from public.mt_assets where location_id = p_b and name = 'Cellar cooling unit';

  -- 1. Urgent, assigned to a contractor, due tomorrow (reported by the head chef).
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, asset_id, title, details, priority)
  values (p_org, p_a, v_dish, 'Dishwasher not draining',
          'Water sitting in the tank after every cycle. Washing by hand in the meantime.', 'urgent')
  returning id into v_job;
  update public.mt_jobs set reported_at = now() - interval '5 hours' where id = v_job;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.mt_manage_job(v_job, 'urgent', null, 'Clearwater Warewash Services (fictional)', p_today + 1);
  insert into public.mt_job_notes (organisation_id, job_id, body)
  values (p_org, v_job, 'Engineer booked for 08:00 tomorrow. Drain pump suspected.');

  -- 2. Waiting for a part, with the head chef.
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, asset_id, title, details, priority)
  values (p_org, p_a, v_oven, 'Combi oven door seal split',
          'Steam escaping at the bottom left corner of the door.', 'normal')
  returning id into v_job;
  update public.mt_jobs set reported_at = now() - interval '3 days' where id = v_job;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.mt_manage_job(v_job, 'normal', v_chef::uuid, null, p_today + 6);
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  perform public.mt_set_job_status(v_job, 'waiting', 'Seal ordered from the manufacturer, due Thursday.');

  -- 3. High priority, not yet assigned (bar supervisor at the second property).
  perform set_config('request.jwt.claims', json_build_object('sub', v_bsup, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, asset_id, title, details, priority)
  values (p_org, p_b, v_ice, 'Ice machine leaking onto the floor',
          'Puddle behind the back bar each morning. Wet floor sign is out.', 'high')
  returning id into v_job;
  update public.mt_jobs set reported_at = now() - interval '2 hours' where id = v_job;

  -- 4. Overdue, with the general manager.
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, title, details, priority)
  values (p_org, p_a, 'Back door closer loose', 'The kitchen back door no longer closes by itself.', 'normal')
  returning id into v_job;
  update public.mt_jobs set reported_at = now() - interval '9 days' where id = v_job;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.mt_manage_job(v_job, 'normal', v_gm, null, p_today - 3);

  -- 5. Raised from the walk-in fridge issue already in the demo.
  select id into v_issue from public.incident_reports
  where organisation_id = p_org and kind = 'maintenance' and title like 'Walk-in fridge%'
  order by reported_at desc limit 1;
  if v_issue is not null then
    insert into public.mt_jobs (organisation_id, location_id, asset_id, title, details, priority, source_type, source_id)
    select p_org, i.location_id,
           (select a.id from public.mt_assets a where a.location_id = i.location_id and a.fs_equipment_id is not null
              and a.name ilike '%walk%' limit 1),
           'Walk-in fridge running warm', 'Raised from the reported issue. Check the door gasket and the condenser fan.',
           'high', 'incident', i.id
    from public.incident_reports i where i.id = v_issue
    returning id into v_job;
    perform public.mt_manage_job(v_job, 'high', null, 'Northline Catering Engineers (fictional)', p_today);
  end if;

  -- 6. Fixed three weeks ago, with a cost.
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, asset_id, title, details, priority)
  values (p_org, p_a, v_fryer, 'Fryer left tank not heating', 'Thermostat light on but oil stays cold.', 'high')
  returning id into v_job;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.mt_manage_job(v_job, 'high', null, 'Northline Catering Engineers (fictional)', null);
  perform public.mt_set_job_status(v_job, 'fixed', 'Thermostat replaced under warranty; call-out charge only.', 14500);
  update public.mt_jobs
    set reported_at = now() - interval '23 days', fixed_at = now() - interval '21 days'
    where id = v_job;
  update public.mt_job_notes set created_at = now() - interval '21 days' where job_id = v_job;

  -- 7. A service completed (extraction deep clean), then a planned one booked.
  insert into public.mt_jobs (organisation_id, location_id, asset_id, kind, title, priority, due_on)
  values (p_org, p_a, v_canopy, 'service', 'Six-monthly ductwork deep clean', 'normal', p_today - 80)
  returning id into v_job;
  perform public.mt_manage_job(v_job, 'normal', null, 'Airflow Ducting Ltd (fictional)', p_today - 80);
  perform public.mt_set_job_status(v_job, 'fixed', 'Ductwork and fans cleaned; certificate filed in the office.', 38000);
  update public.mt_jobs
    set reported_at = now() - interval '95 days', fixed_at = now() - interval '80 days'
    where id = v_job;
  update public.mt_job_notes set created_at = now() - interval '80 days' where job_id = v_job;

  insert into public.mt_jobs (organisation_id, location_id, asset_id, kind, title, priority, due_on)
  values (p_org, p_b, v_cellar, 'service', 'Annual cellar cooling service', 'normal', p_today + 5)
  returning id into v_job;
  perform public.mt_manage_job(v_job, 'normal', null, 'Polar Bar Services (fictional)', p_today + 5);

  -- Service dates: the dishwasher and ice machine are overdue, the oven and boiler
  -- are due within two weeks, the oven warranty ends in 20 days.
  update public.mt_assets set last_serviced_on = p_today - 200 where id = v_dish;
  update public.mt_assets set last_serviced_on = p_today - 80 where id = v_canopy;
  update public.mt_assets set last_serviced_on = p_today - 356 where id = v_oven;
  update public.mt_assets set last_serviced_on = p_today - 358 where id = v_boiler;
  update public.mt_assets set last_serviced_on = p_today - 190 where id = v_ice;
  update public.mt_assets set last_serviced_on = p_today - 120 where id = v_glass;
  update public.mt_assets set last_serviced_on = p_today - 360 where id = v_cellar;
end;
$$;

revoke all on function private.demo_maintenance(uuid, uuid, uuid, jsonb, date)
  from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  if position('private.demo_maintenance' in v_def) > 0 then
    return;
  end if;
  if position('perform private.demo_people_dates(v_org, v_a, v_b, v_users, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  execute replace(v_def,
    'perform private.demo_people_dates(v_org, v_a, v_b, v_users, v_today);',
    'perform private.demo_people_dates(v_org, v_a, v_b, v_users, v_today);

  -- 18. Equipment and maintenance (Phase 7A, 04/12/2026).
  perform private.demo_maintenance(v_org, v_a, v_b, v_users, v_today);');
end;
$$;
