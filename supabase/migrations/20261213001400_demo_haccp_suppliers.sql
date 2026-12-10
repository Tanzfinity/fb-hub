-- Oakmere showcase demo: HACCP plan and supplier approval (plan 2026-12-10, Task 10).
--
-- A new step 30 gives the demo:
--   * six suppliers with checks recorded: four approved, one approved with conditions and one
--     suspended (the four the demo's deliveries already name, plus two more); the stock demo's
--     other suppliers are marked approved;
--   * an insurance document for Meadow Dairy Co that expires in 20 days (a record only: there is
--     no file behind it, so the screen lists it without a download link);
--   * one delivery to the Brasserie yesterday from the suspended supplier, with the reason given;
--   * a published HACCP plan v1 for Oakmere Brasserie and a draft v2 copied from it.
-- Every name and value is fictional. If the step fails it is skipped with a warning and the
-- rebuild carries on. Nothing here rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_haccp_suppliers(p_org uuid, p_users jsonb, p_brasserie uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := (p_users ->> 'login')::uuid;
  v_km uuid := coalesce((p_users ->> 'km')::uuid, v_owner);
  v_today date := private.org_today(p_org);
  v_sup uuid;
  v_plan uuid;
  v_v1 uuid;
  v_v2 uuid;
  v_fridges jsonb;
  v_draft jsonb;
  p record;
begin
  -- 1. Suppliers: link the demo's delivery names, add two more, then set each one's approval.
  perform private.fs_link_delivery_suppliers(p_org);
  for p in select * from (values
    ('Vale Fresh Produce', 'approved', null::text, null::text, '5', 'Fruit, vegetables, salad, herbs', 300),
    ('Meadow Dairy Co', 'approved', null, null, '5', 'Milk, cream, butter, eggs', 200),
    ('Coastline Fish Merchants', 'approved', null, null, '4', 'Fresh and smoked fish, shellfish', 150),
    ('Northern Catering Supplies', 'approved', null, null, 'pass', 'Dry goods, frozen chips and vegetables', 330),
    ('Hillside Butchers', 'conditional',
       'Approved for whole cuts only until their new mincing room is inspected.', null, '3', 'Beef, lamb, pork', 60),
    ('Harbour Ice & Seafood', 'suspended', null,
       'Two chilled deliveries above 8°C in November. Suspended until the supplier shows its vans are fixed.',
       'improvement_required', 'Frozen prawns, squid', -10))
    x(name, status, condition_text, reason, rating, products, review_days)
  loop
    select s.id into v_sup from public.suppliers s
    where s.organisation_id = p_org and lower(btrim(s.name)) = lower(p.name) and s.archived_at is null
    order by s.created_at limit 1;
    if v_sup is null then
      insert into public.suppliers (organisation_id, name, contact_name, phone)
      values (p_org, p.name, 'Accounts team', '01632 960' || lpad((floor(random() * 900) + 100)::int::text, 3, '0'))
      returning id into v_sup;
    end if;
    insert into public.fs_supplier_statuses (organisation_id, supplier_id, status, condition_text, reason,
      la_registered, hygiene_rating, rating_checked_on, has_food_safety_system, products, review_due_on, set_by, set_at)
    values (p_org, v_sup, p.status, p.condition_text, p.reason, true, p.rating, v_today - 40, true, p.products,
      v_today + p.review_days, v_owner, now() - interval '40 days');
    if p.name = 'Meadow Dairy Co' then
      insert into public.fs_supplier_documents (organisation_id, supplier_id, doc_type, title, path, expires_on,
        uploaded_by, uploaded_at)
      values (p_org, v_sup, 'insurance', 'Public and product liability insurance',
        p_org::text || '/' || v_sup::text || '/demo-insurance.pdf', v_today + 20, v_owner, now() - interval '40 days');
    end if;
    if p.status = 'suspended' then
      -- Yesterday's delivery from the suspended supplier, taken with a reason.
      perform set_config('request.jwt.claims', json_build_object('sub', v_km, 'role', 'authenticated')::text, true);
      insert into public.fs_deliveries (client_id, organisation_id, location_id, supplier_id, supplier_name, items,
        invoice_ref, chilled_temp_c, frozen_temp_c, packaging_ok, dates_ok, outcome, unapproved_reason, recorded_at)
      values (gen_random_uuid(), p_org, p_brasserie, v_sup, p.name, 'Frozen prawns', 'HIS-1182', null, -19.0,
        true, true, 'accepted',
        'Our usual supplier was out of prawns for the weekend menu. Head Chef agreed; delivery checked at -19°C.',
        ((v_today - 1) + time '07:40') at time zone 'Europe/London');
    end if;
  end loop;

  -- The stock demo's other suppliers are approved too, so only the cases above show as problems.
  insert into public.fs_supplier_statuses (organisation_id, supplier_id, status, la_registered, hygiene_rating,
    rating_checked_on, has_food_safety_system, review_due_on, set_by, set_at)
  select p_org, s.id, 'approved', true, '5', v_today - 40, true, v_today + 240, v_owner, now() - interval '40 days'
  from public.suppliers s
  where s.organisation_id = p_org and s.archived_at is null
    and not exists (select 1 from public.fs_supplier_statuses f where f.supplier_id = s.id);

  -- 2. HACCP plan for Oakmere Brasserie: v1 published 3 months ago, v2 a draft copied from it.
  select coalesce(jsonb_agg(jsonb_build_object('type', 'equipment', 'id', e.id) order by e.name), '[]'::jsonb)
  into v_fridges
  from public.fs_equipment e
  where e.organisation_id = p_org and e.location_id = p_brasserie and e.archived_at is null and e.kind = 'fridge';

  v_draft := jsonb_build_object(
    'scope', 'Hot and cold food prepared on site for the Brasserie restaurant and private dining, served the same day.',
    'guide', 'sfbb',
    'prerequisites', jsonb_build_object('cleaning', true, 'training', true, 'equipment', true,
      'pest_control', 'Monthly visits from a pest control contractor; reports kept in the office.'),
    'steps', jsonb_build_array(
      jsonb_build_object('name', 'Delivery', 'description', 'Goods are checked at the back door before they are put away.',
        'hazards', jsonb_build_array(
          jsonb_build_object('type', 'microbiological', 'description', 'Chilled or frozen food arriving too warm',
            'control', 'Probe one item from each chilled and frozen delivery')),
        'ccp', jsonb_build_object('critical_limit', 'Chilled food 8°C or below; frozen food -15°C or below',
          'limit_value', 8, 'limit_unit', '°C', 'monitoring', 'Probe check and delivery record',
          'frequency', 'Every delivery', 'responsible', 'Chef receiving the delivery',
          'corrective_action', 'Reject the delivery and tell the Head Chef', 'verification', 'Head Chef reviews delivery records weekly',
          'links', jsonb_build_array(jsonb_build_object('type', 'deliveries', 'id', null)))),
      jsonb_build_object('name', 'Chilled storage', 'description', 'Raw and ready-to-eat food kept apart in the fridges.',
        'hazards', jsonb_build_array(
          jsonb_build_object('type', 'microbiological', 'description', 'Bacteria growing if fridges run warm',
            'control', 'Fridges set to 1–5°C and checked twice a day'),
          jsonb_build_object('type', 'allergen', 'description', 'Allergen cross-contamination in storage',
            'control', 'Labelled, lidded containers; allergens on the bottom shelf')),
        'ccp', jsonb_build_object('critical_limit', 'Fridge at 8°C or below', 'limit_value', 8, 'limit_unit', '°C',
          'monitoring', 'Fridge temperature readings', 'frequency', 'Opening and closing',
          'responsible', 'Chef on shift', 'corrective_action', 'Move food to another fridge, check its temperature and call maintenance',
          'verification', 'Kitchen Manager checks the records daily', 'links', v_fridges)),
      jsonb_build_object('name', 'Preparation', 'description', 'Separate boards and utensils for raw and ready-to-eat food.',
        'hazards', jsonb_build_array(
          jsonb_build_object('type', 'physical', 'description', 'Foreign objects such as packaging or glass',
            'control', 'No glass in the kitchen; packaging removed in the delivery area')),
        'ccp', null),
      jsonb_build_object('name', 'Cooking', 'description', 'Meat, fish and egg dishes cooked to a safe core temperature.',
        'hazards', jsonb_build_array(
          jsonb_build_object('type', 'microbiological', 'description', 'Bacteria surviving undercooking',
            'control', 'Probe the thickest part of each batch')),
        'ccp', jsonb_build_object('critical_limit', 'Core temperature at least 75°C for 30 seconds', 'limit_value', 75,
          'limit_unit', '°C', 'monitoring', 'Probe thermometer', 'frequency', 'Every batch',
          'responsible', 'Chef cooking the dish', 'corrective_action', 'Keep cooking until the limit is reached; recheck',
          'verification', 'Probe calibrated monthly in iced and boiling water', 'links', '[]'::jsonb)),
      jsonb_build_object('name', 'Service', 'description', 'Food served straight from the pass.',
        'hazards', jsonb_build_array(
          jsonb_build_object('type', 'allergen', 'description', 'Wrong dish served to a customer with an allergy',
            'control', 'Allergen orders flagged on the ticket and checked by the Head Chef at the pass')),
        'ccp', null)));

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  insert into public.fs_haccp_plans (organisation_id, location_id, nation, created_by)
  values (p_org, p_brasserie, 'england', v_owner) returning id into v_plan;
  insert into public.fs_haccp_versions (organisation_id, location_id, plan_id, version_no, created_by)
  values (p_org, p_brasserie, v_plan, 1, v_owner) returning id into v_v1;
  perform private.fs_haccp_write_draft(v_v1, v_draft);
  update public.fs_haccp_versions set status = 'published', published_by = v_owner,
    published_at = now() - interval '90 days', review_due_on = v_today + 275
  where id = v_v1;
  insert into public.fs_haccp_versions (organisation_id, location_id, plan_id, version_no, created_by)
  values (p_org, p_brasserie, v_plan, 2, v_owner) returning id into v_v2;
  perform private.fs_haccp_write_draft(v_v2, jsonb_set(v_draft, '{scope}',
    to_jsonb('Hot and cold food prepared on site for the Brasserie restaurant, private dining and the new Sunday carvery.'::text)));
end;
$$;

revoke all on function private.demo_haccp_suppliers(uuid, jsonb, uuid) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo HACCP and suppliers step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: expected text not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 30. HACCP plan and supplier approval (10/12/2026).\n'
    || E'  begin\n'
    || E'    perform private.demo_haccp_suppliers(v_org, v_users, v_b);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo HACCP and suppliers step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
