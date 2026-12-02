-- F&B Hub · Clearer corrective-action titles; demo seed fixes (02/12/2026)
-- Titles now read "Walk-in fridge: 8°C (safe range 0 to 5°C)", which stays readable
-- for negative ranges. The demo seed recorded its readings one item too late
-- (item positions start at 0) and its two properties shared a creation time.

create or replace function private.checklist_response_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.checklist_items;
  v_run public.checklist_runs;
  v_template_name text;
  v_title text;
  v_action uuid;
  v_user uuid;
begin
  if not new.is_out_of_range then
    return new;
  end if;
  select * into v_item from public.checklist_items where id = new.item_id;
  select * into v_run from public.checklist_runs where id = new.run_id;
  select name into v_template_name from public.checklist_templates where id = v_run.template_id;

  v_title := left(format('%s: %s%s (safe range %s to %s%s)', v_item.label, new.value_number,
    coalesce(v_item.unit, ''), coalesce(v_item.min_value::text, '…'), coalesce(v_item.max_value::text, '…'),
    coalesce(v_item.unit, '')), 200);

  insert into public.corrective_actions (organisation_id, location_id, source_type, source_id, title, details, created_by)
  values (new.organisation_id, v_run.location_id, 'checklist', new.id, v_title,
          left(format('Recorded during "%s". %s', v_template_name, coalesce(new.comment, '')), 2000), new.responded_by)
  returning id into v_action;

  for v_user in select * from private.members_with_permission(new.organisation_id, 'actions.resolve', v_run.location_id) loop
    perform private.notify(new.organisation_id, v_user, 'corrective_action.created',
      'Out-of-range reading', v_title, '/actions');
  end loop;
  return new;
end;
$$;

create or replace function private.seed_demo(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loc uuid;
  v_loc2 uuid;
  v_today date := private.org_today(p_org);
  v_tpl uuid;
  v_ver uuid;
  v_run uuid;
  v_item record;
  v_doc uuid;
  v_sop uuid;
  v_h uuid;
  v_mem uuid;
  v_skill uuid;
begin
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'tasks'), (p_org, 'staff'), (p_org, 'handovers'), (p_org, 'sop_library'), (p_org, 'daily_operations')
  on conflict do nothing;

  select id into v_loc from public.locations where organisation_id = p_org order by created_at limit 1;
  -- Created a moment later so the main hotel is the default property.
  insert into public.locations (organisation_id, name, created_at)
  values (p_org, 'Quayside Bistro', now() + interval '1 second') returning id into v_loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values
    (p_org, v_loc, 'Kitchen', 'kitchen'), (p_org, v_loc, 'Restaurant', 'foh'), (p_org, v_loc, 'Bar', 'bar'),
    (p_org, v_loc, 'Housekeeping', 'housekeeping'), (p_org, v_loc, 'Reception', 'reception'),
    (p_org, v_loc2, 'Kitchen', 'kitchen'), (p_org, v_loc2, 'Front of house', 'foh');

  -- Checklists, with today's opening checks under way and one fridge out of range.
  v_tpl := public.save_checklist_template(p_org, null, v_loc, 'Kitchen opening checks',
    'Before breakfast service.', 'food_safety', 'daily', '{1,2,3,4,5,6,7}', '08:00',
    '[{"kind":"check","label":"Hand-wash stations stocked with soap and paper towels"},
      {"kind":"temperature","label":"Walk-in fridge","min":"0","max":"5","unit":"°C","guidance":"Read the display, then check with the probe."},
      {"kind":"temperature","label":"Freezer","min":"-25","max":"-18","unit":"°C"},
      {"kind":"check","label":"Probe thermometer cleaned and checked"},
      {"kind":"text","label":"Anything the head chef should know?","required":false}]'::jsonb);
  perform public.save_checklist_template(p_org, null, v_loc, 'Bar closing checks', null, 'closing', 'daily',
    '{1,2,3,4,5,6,7}', '23:30',
    '[{"kind":"check","label":"Glasswasher drained and cleaned"},{"kind":"check","label":"Fridges restocked"},
      {"kind":"temperature","label":"Bottle fridge","min":"1","max":"8","unit":"°C"},{"kind":"check","label":"Till cashed up"}]'::jsonb);
  perform public.save_checklist_template(p_org, null, v_loc2, 'Bistro opening checks', null, 'opening', 'daily',
    '{1,2,3,4,5,6,7}', '11:00',
    '[{"kind":"check","label":"Tables laid"},{"kind":"temperature","label":"Display fridge","min":"0","max":"5","unit":"°C"}]'::jsonb);

  select current_version_id into v_ver from public.checklist_templates where id = v_tpl;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (p_org, v_loc, v_tpl, v_ver, v_today) returning id into v_run;
  for v_item in select id, kind, position from public.checklist_items where version_id = v_ver order by position loop
    if v_item.position = 0 then
      insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
      values (gen_random_uuid(), p_org, v_run, v_item.id, true, now() - interval '50 minutes');
    elsif v_item.position = 1 then
      insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number, responded_at)
      values (gen_random_uuid(), p_org, v_run, v_item.id, 8, now() - interval '45 minutes');
    end if;
  end loop;

  -- Tasks
  insert into public.tasks (organisation_id, location_id, title, description, priority, due_at, assignee_id, recurrence) values
    (p_org, v_loc, 'Replace the bulb in the lift lobby', 'Guest mentioned it at check-in.', 'high', now() - interval '3 hours', null, 'none'),
    (p_org, v_loc, 'Deep clean the fryer', null, 'normal', now() + interval '1 day', p_user, 'none'),
    (p_org, v_loc, 'Restock minibars, rooms 10–14', null, 'normal', now() + interval '4 hours', p_user, 'daily'),
    (p_org, v_loc2, 'Order more oat milk', 'We ran out at 11:00 yesterday.', 'urgent', now() + interval '2 hours', null, 'none');

  -- Procedures: one approved (to read), one waiting for approval.
  insert into public.sop_documents (organisation_id, title) values (p_org, 'Handwashing') returning id into v_doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, change_summary)
  values (p_org, v_doc, 1,
    E'# When\n- Before handling food\n- After breaks, bins and raw meat\n\n# How\n1. Wet hands with warm water\n2. Use soap and rub for **at least 20 seconds**\n3. Rinse and dry with a paper towel\n4. Turn the tap off with the towel',
    'First version') returning id into v_sop;
  perform public.sop_transition(v_sop, 'submit');
  perform public.sop_transition(v_sop, 'approve');
  insert into public.sop_documents (organisation_id, title) values (p_org, 'Allergen information for guests') returning id into v_doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, change_summary)
  values (p_org, v_doc, 1,
    E'# Purpose\nGive guests accurate allergen information every time.\n\n# Steps\n1. Ask every table about allergies when taking the order\n2. Check the allergen matrix, never guess\n3. Tell the kitchen and mark the order\n4. If unsure, say so and ask the head chef',
    'New procedure for review') returning id into v_sop;
  perform public.sop_transition(v_sop, 'submit');

  -- Last night's handover with open issues.
  insert into public.handovers (organisation_id, location_id, shift_label, notes)
  values (p_org, v_loc, 'Night', 'Quiet night. Two late arrivals checked in after midnight.') returning id into v_h;
  insert into public.handover_items (organisation_id, handover_id, kind, body, severity) values
    (p_org, v_h, 'maintenance', 'Dishwasher door seal is leaking', 'important'),
    (p_org, v_h, 'guest', 'Room 12 asked for a 13:00 late checkout', 'normal'),
    (p_org, v_h, 'stock', 'Running low on oat milk at the bar', 'normal');

  -- Team records for the demo manager.
  select id into v_mem from public.memberships where organisation_id = p_org and user_id = p_user;
  insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
  values (v_mem, p_org, 'General Manager', 'full_time', v_today - 400);
  insert into public.onboarding_steps (organisation_id, title, position) values
    (p_org, 'Contract signed', 1), (p_org, 'Uniform issued', 2), (p_org, 'Fire safety briefing', 3),
    (p_org, 'Key procedures read and acknowledged', 4);
  insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on)
  values (p_org, v_mem, 'Level 3 Food Safety and Hygiene', 'Training provider', v_today - 1075, v_today + 20);
  insert into public.skills (organisation_id, name) values (p_org, 'Barista') returning id into v_skill;
  insert into public.staff_skills (organisation_id, membership_id, skill_id, level) values (p_org, v_mem, v_skill, 'trainer');
  insert into public.skills (organisation_id, name) values (p_org, 'Grill'), (p_org, 'Cellar management');
end;
$$;
revoke all on function private.seed_demo(uuid, uuid) from public;
