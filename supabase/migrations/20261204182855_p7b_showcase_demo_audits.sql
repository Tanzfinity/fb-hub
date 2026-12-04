-- Showcase demo: audits and inspections (Phase 7B, 04/12/2026).
-- Fictional data only, recorded through the same functions the app uses:
--   * the three example templates (practice food hygiene inspection, front-of-house
--     walk-round, bar and cellar check), with the questions the app offers;
--   * about eight weeks of submitted and approved audits at both properties, with
--     scores that improve over time so the trend in Reports has a shape;
--   * the corrective actions those audits raised, most closed (a few late), one
--     still open and overdue;
--   * one audit waiting for approval and one in progress today.
-- Failed points that need a photo are never failed here (there are no demo photos).

create or replace function private.demo_audit_run(
  p_org uuid, p_tpl uuid, p_loc uuid, p_auditor uuid, p_approver uuid, p_days_ago integer,
  p_fail_rate numeric, p_submit boolean, p_approve boolean, p_leave_open integer default 0,
  p_answer_limit integer default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid;
  v_version uuid;
  v_ts timestamptz := now() - make_interval(days => p_days_ago) - interval '2 hours';
  q record;
  a record;
  v_r numeric;
  v_res text;
  v_n integer := 0;
  v_note text;
  v_open integer := 0;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_auditor, 'role', 'authenticated')::text, true);
  v_run := public.au_start_run(p_tpl, p_loc, gen_random_uuid());
  select version_id into v_version from public.au_runs where id = v_run;

  for q in select * from public.au_questions where version_id = v_version order by position loop
    exit when p_answer_limit is not null and v_n >= p_answer_limit;
    v_n := v_n + 1;
    v_r := (abs(hashtext(v_run::text || q.id::text)) % 1000) / 1000.0;
    v_res := case
      when v_r < (case when q.critical then p_fail_rate / 3 else p_fail_rate end) and not q.photo_on_fail then 'fail'
      when v_r > 0.96 and not q.critical then 'na'
      else 'pass' end;
    v_note := case when v_res = 'fail' then
      (array['Not met at the time of the check. Spoke to the team on shift.',
             'Found on the walk-round and shown to the supervisor.',
             'Not done today. Needs checking again next week.'])[1 + (abs(hashtext(q.id::text)) % 3)]
    end;
    perform public.au_record_answer(v_run, q.id, v_res, v_note, null, null, null, gen_random_uuid(), null);
  end loop;

  if p_submit then
    perform public.au_submit_run(v_run,
      case when p_fail_rate > 0.2 then 'Several points need attention. Actions agreed with the team.'
           else 'Good standards overall. A few small points to follow up.' end);
  end if;
  if p_approve then
    perform set_config('request.jwt.claims', json_build_object('sub', p_approver, 'role', 'authenticated')::text, true);
    perform public.au_approve_run(v_run, null);
  end if;

  -- Move the audit back to the day it was done.
  update public.au_runs set
    started_at = v_ts - interval '50 minutes',
    submitted_at = case when submitted_at is not null then v_ts end,
    approved_at = case when approved_at is not null then least(v_ts + interval '1 day', now()) end
  where id = v_run;
  update public.au_answers set answered_at = v_ts - interval '40 minutes', received_at = v_ts - interval '40 minutes'
  where run_id = v_run;
  update public.au_actions set
    created_at = v_ts, updated_at = v_ts,
    due_on = (v_ts at time zone 'Europe/London')::date + case when critical then 1 else 7 end
  where run_id = v_run;

  -- Older actions are closed by their owner, most on time.
  if p_submit and p_days_ago >= 10 then
    for a in select * from public.au_actions where run_id = v_run order by id loop
      if v_open < p_leave_open then
        v_open := v_open + 1;
        continue;
      end if;
      perform set_config('request.jwt.claims', json_build_object('sub', a.assigned_to, 'role', 'authenticated')::text, true);
      perform public.au_set_action_status(a.id, 'done',
        (array['Sorted the same day and checked by the supervisor.',
               'Done. Added to the opening checklist so it is not missed again.',
               'Fixed and talked through at the team briefing.'])[1 + (abs(hashtext(a.id::text)) % 3)], null);
      update public.au_actions set closed_at = v_ts + make_interval(days =>
          case when abs(hashtext(a.id::text)) % 5 = 0 then (case when a.critical then 3 else 9 end)
               else (case when a.critical then 1 else 4 end) end),
        updated_at = now()
      where id = a.id;
    end loop;
  end if;
  return v_run;
end;
$$;

create or replace function private.demo_audits(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login uuid := (p_users ->> 'login')::uuid;
  v_gm uuid := coalesce(p_users ->> 'gm', p_users ->> 'login')::uuid;
  v_bmgr uuid := coalesce(p_users ->> 'bmgr', p_users ->> 'login')::uuid;
  v_chef uuid := coalesce(p_users ->> 'chef', p_users ->> 'login')::uuid;
  v_bsup uuid := coalesce(p_users ->> 'bsup', p_users ->> 'login')::uuid;
  v_fh uuid; v_foh uuid; v_bar uuid;
  v_run uuid;
  w integer;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'audits') on conflict do nothing;

  -- Templates (as the owner, for all properties; the bar check for the second property).
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  v_fh := public.au_save_template(p_org, null, null, 'Practice food hygiene inspection', 'A monthly walk-round grouped like the three areas a food hygiene inspector looks at. A practice score does not predict an official rating.',
    'food_hygiene', 80, 'monthly', $q$[{"section": "Handling food hygienically", "label": "Raw and ready-to-eat foods are stored apart", "weight": 3, "critical": true, "photo_on_fail": false, "guidance": null}, {"section": "Handling food hygienically", "label": "Fridges and chilled displays are at 8°C or below", "weight": 3, "critical": true, "photo_on_fail": false, "guidance": "Check the probe or display reading. 5°C or below is good practice."}, {"section": "Handling food hygienically", "label": "Hot food on display is held at 63°C or above", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Handling food hygienically", "label": "Food is labelled and nothing is past its use-by date", "weight": 3, "critical": true, "photo_on_fail": true, "guidance": null}, {"section": "Handling food hygienically", "label": "Staff wash their hands at the right times and wear clean clothing", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Handling food hygienically", "label": "Separate boards and utensils are used for raw and ready-to-eat food", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Condition of the premises", "label": "Hand-wash basins have hot water, soap and paper towels", "weight": 3, "critical": true, "photo_on_fail": true, "guidance": null}, {"section": "Condition of the premises", "label": "Floors, walls and work surfaces are clean and in good repair", "weight": 2, "critical": false, "photo_on_fail": true, "guidance": null}, {"section": "Condition of the premises", "label": "No signs of pests", "weight": 3, "critical": true, "photo_on_fail": true, "guidance": null}, {"section": "Condition of the premises", "label": "Bins are lidded and emptied", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Condition of the premises", "label": "Cleaning chemicals are stored away from food", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Managing food safety", "label": "Temperature and cleaning records are complete and up to date", "weight": 3, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Managing food safety", "label": "The food safety management system is in place and has been reviewed", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": "For example Safer Food, Better Business or your own HACCP plan."}, {"section": "Managing food safety", "label": "Staff training records are available", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Managing food safety", "label": "Allergen information for every dish is up to date and staff know where to find it", "weight": 3, "critical": true, "photo_on_fail": false, "guidance": null}, {"section": "Managing food safety", "label": "Deliveries are checked and recorded", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}]$q$::jsonb);
  v_foh := public.au_save_template(p_org, null, null, 'Front-of-house walk-round', 'A weekly check of how the business looks and feels to guests.',
    'brand_standards', 85, 'weekly', $q$[{"section": "Arrival", "label": "Entrance and outside area are clean and welcoming", "weight": 2, "critical": false, "photo_on_fail": true, "guidance": null}, {"section": "Arrival", "label": "Signs and menus are clean and up to date", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Arrival", "label": "Guests are greeted promptly", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Dining area", "label": "Tables are clean and laid correctly", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Dining area", "label": "Lighting, music and temperature are right for the time of day", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Dining area", "label": "Toilets are clean and stocked", "weight": 2, "critical": false, "photo_on_fail": true, "guidance": null}, {"section": "Service", "label": "Staff are in clean uniform", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Service", "label": "Staff know today's specials and how to answer an allergen question", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Service", "label": "The till and payment area is tidy", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}]$q$::jsonb);
  v_bar := public.au_save_template(p_org, null, p_b, 'Bar and cellar check', 'A monthly check of the bar and cellar.',
    'bar_cellar', 80, 'monthly', $q$[{"section": "Bar", "label": "Glass washer is clean and working", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Bar", "label": "Back bar is clean and stocked", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Bar", "label": "Ice machine and scoop are clean and the scoop is kept out of the ice", "weight": 3, "critical": true, "photo_on_fail": false, "guidance": null}, {"section": "Bar", "label": "Beer lines are cleaned on schedule and recorded", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Bar", "label": "The age-check policy (for example Challenge 25) is on display and refusals are recorded", "weight": 2, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Cellar", "label": "Cellar is clean, dry and tidy", "weight": 2, "critical": false, "photo_on_fail": true, "guidance": null}, {"section": "Cellar", "label": "Cellar temperature is recorded", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}, {"section": "Cellar", "label": "Gas cylinders are secured upright", "weight": 3, "critical": true, "photo_on_fail": true, "guidance": null}, {"section": "Cellar", "label": "Stock is rotated (first in, first out)", "weight": 1, "critical": false, "photo_on_fail": false, "guidance": null}]$q$::jsonb);
  update public.au_templates set created_at = now() - interval '70 days' where id in (v_fh, v_foh, v_bar);
  update public.au_template_versions set created_at = now() - interval '70 days' where template_id in (v_fh, v_foh, v_bar);

  -- Eight weeks of front-of-house walk-rounds at both properties, improving over time.
  for w in 1..8 loop
    perform private.demo_audit_run(p_org, v_foh, p_a, v_gm, v_login, w * 7 - 1, 0.06 + w * 0.03, true, true);
    perform private.demo_audit_run(p_org, v_foh, p_b, v_bsup, v_bmgr, w * 7, 0.08 + w * 0.025, true, true);
  end loop;
  -- Monthly practice inspections and bar checks.
  perform private.demo_audit_run(p_org, v_fh, p_a, v_chef, v_gm, 58, 0.30, true, true);
  perform private.demo_audit_run(p_org, v_fh, p_a, v_chef, v_gm, 30, 0.18, true, true);
  perform private.demo_audit_run(p_org, v_fh, p_b, v_bsup, v_bmgr, 55, 0.25, true, true);
  perform private.demo_audit_run(p_org, v_fh, p_b, v_bsup, v_bmgr, 27, 0.15, true, true);
  perform private.demo_audit_run(p_org, v_bar, p_b, v_bsup, v_bmgr, 50, 0.25, true, true);
  -- The latest bar check left one action open, now overdue.
  perform private.demo_audit_run(p_org, v_bar, p_b, v_bsup, v_bmgr, 21, 0.30, true, true, 1);

  -- Notifications from the back-dated audits would all look new; keep only today's.
  delete from public.notifications where organisation_id = p_org and kind like 'audit.%';

  -- Yesterday's practice inspection at the first property, waiting for approval.
  perform private.demo_audit_run(p_org, v_fh, p_a, v_chef, null, 1, 0.22, true, false);
  -- A walk-round under way at the second property.
  perform private.demo_audit_run(p_org, v_foh, p_b, v_bsup, null, 0, 0.15, false, false, 0, 5);
end;
$$;

revoke all on function private.demo_audit_run(uuid, uuid, uuid, uuid, uuid, integer, numeric, boolean, boolean, integer, integer)
  from public, anon, authenticated;
revoke all on function private.demo_audits(uuid, uuid, uuid, jsonb, date)
  from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  if position('private.demo_audits' in v_def) > 0 then
    return;
  end if;
  if position('perform private.demo_maintenance(v_org, v_a, v_b, v_users, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  execute replace(v_def,
    'perform private.demo_maintenance(v_org, v_a, v_b, v_users, v_today);',
    'perform private.demo_maintenance(v_org, v_a, v_b, v_users, v_today);

  -- 19. Audits and inspections (Phase 7B, 04/12/2026).
  perform private.demo_audits(v_org, v_a, v_b, v_users, v_today);');
end;
$$;
