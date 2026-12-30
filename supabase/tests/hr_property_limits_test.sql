-- Taventra Hub · HR and pay follow property limits (owner approved 29/12/2026). Migrations
-- 20270115200080 to 20270115200100. Someone limited to certain properties, with an HR or pay permission
-- and two-step sign-in, reaches only the people who work there. Every public hr_, pay_ and payroll
-- function is in the list below; L1 fails when a new one is missing, so that the rule is not forgotten.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "HR PROPERTY LIMITS TESTS PASSED (25/25)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; v text; q text; npass int := 0; fails text[] := '{}'; who record; f record; r_hr uuid;
  -- Owner; HR for the hotel; HR role with no property; people: hotel, inn, both, none, lent to the hotel
  -- from the inn; owner of another business.
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u12 uuid := gen_random_uuid(); u0 uuid := gen_random_uuid();
  ul uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  m1 uuid; m2 uuid; m12 uuid; m0 uuid; ml uuid; mh uuid; mn uuid; m uuid;
  d date := (now() at time zone 'Europe/London')::date;
  -- Functions about one person or one document: the call, and whether it leaves things as they were.
  calls jsonb := jsonb_build_object(
    'hr_get_personal', 'public.hr_get_personal(%1$L)',
    'hr_reveal_ni', 'public.hr_reveal_ni(%1$L)',
    'hr_save_personal', 'public.hr_save_personal(%1$L, ''{"town": "Leeds"}'', null)',
    'hr_documents_list', 'public.hr_documents_list(%1$L)',
    'hr_add_document', 'public.hr_add_document(%1$L, ''contract'', ''A contract'', ''%3$s/%1$s/'' || gen_random_uuid() || ''.pdf'', null)',
    'hr_open_document', 'public.hr_open_document(%2$L)',
    'hr_remove_document', 'public.hr_remove_document(%2$L)',
    'pay_history', '(select count(*) from public.pay_history(%1$L))',
    'pay_rate_minimum', '(select count(*) from public.pay_rate_minimum(%1$L, 1300, current_date))',
    'pay_set_rate', 'public.pay_set_rate(%1$L, ''hourly'', 1400, current_date + 1)',
    -- HR papers (20270117): %4 a draft letter of the person, %5 a sent one, %6 a hold, %7 the code of the draft
    'hr_hold_records', 'public.hr_hold_records(%1$L, ''A claim is open'')',
    'hr_release_hold', '(select ''x'' from public.hr_release_hold(%6$L))',
    'hr_save_letter', 'public.hr_save_letter(null, %1$L, ''contract'', ''{"title": "Contract", "employer": "Hotel A"}'', null)',
    'hr_delete_draft', '(select ''x'' from public.hr_delete_draft(%4$L))',
    'hr_letter', 'public.hr_letter(%4$L)',
    'hr_send_letter', 'public.hr_send_letter(%4$L, %7$L)',
    'hr_take_back_letter', '(select ''x'' from public.hr_take_back_letter(%5$L))',
    'hr_letter_say', '(select ''x'' from public.hr_letter_say(%5$L, ''An answer''))',
    'hr_give_statement', 'public.hr_give_statement(%3$L, array[%1$L]::uuid[], ''paper'', current_date)',
    -- Goals and reviews (20270117): %8 a goal, %9 a planned one-to-one, %10 a step of the person, %12 a successor row; %11 a position, %13 the hotel
    'hr_growing', 'public.hr_growing(%1$L)',
    'hr_add_goal', 'public.hr_add_goal(%3$L, ''person'', %1$L, null, null, ''A goal'', null)',
    'hr_update_goal', '(select ''x'' from public.hr_update_goal(%8$L, ''done'', null, null))',
    'hr_plan_meeting', 'public.hr_plan_meeting(%1$L, ''one_to_one'', now() + interval ''1 day'')',
    'hr_move_meeting', '(select ''x'' from public.hr_move_meeting(%9$L, null))',
    'hr_write_up', 'public.hr_write_up(%1$L, %9$L, null, current_date - 1, ''Some words'')',
    'hr_start_improvement', 'public.hr_start_improvement(%1$L, ''Some words'', array[''A goal''], ''Some help'', current_date + 30)',
    'hr_change_improvement', '(select ''x'' from public.hr_change_improvement(public.hr_start_improvement(%1$L, ''Some words'', array[''A goal''], ''Some help'', current_date + 30), current_date + 20, ''Some words''))',
    'hr_meeting_say', '(select ''x'' from public.hr_meeting_say(%9$L, ''Some words''))',
    'hr_say_feedback', '(select ''x'' from public.hr_say_feedback(%1$L, ''Some words''))',
    'hr_take_back', '(select ''x'' from public.hr_take_back(''goal'', %8$L))',
    'hr_add_step', 'public.hr_add_step(%1$L, ''A step'', null, null)',
    'hr_change_step', '(select ''x'' from public.hr_change_step(%10$L, ''done''))',
    'hr_save_successor', 'public.hr_save_successor(%3$L, null, %11$L, %13$L, %1$L, null)',
    'hr_remove_successor', '(select ''x'' from public.hr_remove_successor(%12$L))',
  -- (A plan can only run once, so changing one is tried on a new one; hr_meetings_test G5 tries it on somebody else's.)
    -- Pay (20270117040300-0500): %14 a pay request that waits, %15 a request for the tips record, %16 a benefit
    'pay_ask', 'public.pay_ask(%1$L, ''bonus'', 5000, current_date, ''Summer season'')',
    'pay_change_request', '(select ''x'' from public.pay_change_request(%14$L, 1, 6000, current_date, ''Summer season''))',
    'pay_withdraw', '(select ''x'' from public.pay_withdraw(%14$L, 1))',
    'pay_answer_tip_request', 'public.pay_answer_tip_request(%15$L)',
    'hr_set_benefit_member', '(select ''x'' from public.hr_set_benefit_member(%16$L, %1$L, ''{"state": "joined", "on_date": "2027-01-05"}''))');
  -- Lists: only the people the caller covers.
  lists jsonb := jsonb_build_object(
    'pay_current', 'public.pay_current(%1$L)',
    'pay_rate_changes', 'public.pay_rate_changes(%1$L, current_date - 1, current_date + 1)',
    'payroll_export', 'public.payroll_export(%1$L, current_date - 20, current_date, null)',
    'hr_documents_overview', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_documents_overview(%1$L)) x)',
    'payroll_checks', 'public.payroll_checks(%1$L, current_date - 20, current_date, null)',
    'hr_access_log_list', '(select l.member_name as membership_id from public.hr_access_log_list(%1$L, 500) l where l.member_name <> '''')',
    'hr_letters_list', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_letters_list(%1$L)) x)',
    'hr_unsigned', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_unsigned(%1$L)) x)',
    'hr_holds_list', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_holds_list(%1$L)) x)',
    'hr_statement_list', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_statement_list(%1$L) -> ''people'') x)',
    'hr_growing_list', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_growing_list(%1$L) -> ''people'') x)',
    'hr_successors', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_successors(%1$L) -> ''rows'') x)',
    'pay_requests', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.pay_requests(%1$L)) x)',
    'pay_tips', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.pay_tips(%1$L) -> ''requests'') x)',
    'hr_benefits', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_path_query(public.hr_benefits(%1$L), ''$.benefits[*].members[*]'') x)');
  -- Only the person's own (L17): %1 the business, %2 a letter sent to somebody else, %3 somebody else.
  own jsonb := jsonb_build_object(
    'hr_my_letters', 'public.hr_my_letters(%1$L)', 'hr_my_statement', 'public.hr_my_statement(%1$L)', 'hr_my_letter', 'public.hr_my_letter(%2$L)',
    'hr_sign_letter', '(select ''x'' from public.hr_sign_letter(%2$L, ''x'', ''A Name''))', 'hr_refuse_letter', '(select ''x'' from public.hr_refuse_letter(%2$L))',
    'hr_save_wish', '(select ''x'' from public.hr_save_wish(%3$L, null))',
    'hr_my_benefits', 'public.hr_my_benefits(%1$L)', 'pay_my_tips', 'public.pay_my_tips(%1$L)', 'pay_my_bonuses', 'public.pay_my_bonuses(%1$L)');
  -- About the whole business, nobody's record (L18): saving needs every property; templates and choices are open to HR.
  whole jsonb := jsonb_build_object(
    'hr_save_setup', 'public.hr_save_setup(%1$L, 0, ''{"service_reminder": true}'')',
    'hr_save_union_details', 'public.hr_save_union_details(%1$L, 1, ''Hotel A Ltd'', ''[]'', ''[]'')',
    'hr_setup', 'public.hr_setup(%1$L)', 'hr_letter_templates', 'public.hr_letter_templates(%1$L)',
    'hr_save_letter_template', '(select ''x'' from public.hr_save_letter_template(%1$L, ''A template'', ''contract'', ''{"title": "Contract", "employer": "Hotel A"}''))',
    'hr_paths', 'public.hr_paths(%1$L)', 'hr_save_position', '(select ''x'' from public.hr_save_position(%1$L, (public.hr_paths(%1$L) -> ''positions'' -> 0 ->> ''id'')::uuid, ''{}'', ''{}''))',
    'pay_file_layout', 'public.pay_file_layout(%1$L)', 'pay_second_person', 'public.pay_second_person(%1$L)', 'pay_save_file_layout', '(select ''x'' from public.pay_save_file_layout(%1$L, null, ''[]''))',
    'pay_save_tip_policy', 'public.pay_save_tip_policy(%1$L, ''Tips'', null, current_date - 9, current_date - 5, ''Most people chose hours.'', current_date, current_date + 900)',
    'hr_save_benefit', 'public.hr_save_benefit(%1$L, null, null, ''{"kind": "meals", "name": "Meals on shift"}'')');
  p1 uuid; p2 uuid;
  -- Speak up, cases and accidents (20270117020100 to …0400). No list of people here: another rule decides.
  -- The stricter case rule (L19): only a named handler, at the case's property. Every function: hr_cases_test, hr_cases_silence_test.
  by_case text[] := '{hr_case,hr_case_add_file,hr_case_add_handler,hr_case_add_note,hr_case_add_person,hr_case_hold,hr_case_message,hr_case_open,
    hr_case_open_file,hr_case_remove_file,hr_case_remove_handler,hr_case_remove_person,hr_case_remove_step,hr_case_save_step,hr_case_update,hr_cases_list}';
  -- The writer's own report, by account or by code; any member may write (hr_speak_up_test).
  by_writer text[] := '{hr_my_pages,hr_my_reports,hr_report_by_code,hr_report_choose_reader,hr_report_reply,hr_speak_up,hr_speak_up_readers}';
  -- Where the accident happened, as guests have no property (L20). Any member may write one down (hr_accidents_test).
  by_place text[] := '{hr_accident,hr_accident_prompts,hr_accidents_list,hr_add_accident,hr_my_accidents,hr_report_accident,hr_save_accident}';
  -- Hiring (20270117050100 to …0500): the vacancy's property and department decide (L22), for every function in hr_vacancies_test,
  -- hr_apply_test and hr_applicants_test (H1 also: one answer for another business's and none). A new starter's papers: hr_hired_test N5.
  by_vacancy text[] := '{hr_add_applicant,hr_applicant,hr_applicant_works_here,hr_applicants_board,hr_ask_vacancy,hr_check_starter_paper,hr_decide_offer,hr_decide_vacancy,hr_delete_applicant,hr_give_scores,
    hr_hire,hr_hire_check,hr_hire_choices,hr_hire_finish,hr_hiring_results,hr_hold_applicant,hr_job_page,hr_make_offer,hr_move_applicant,hr_my_interview,hr_my_interviews,hr_my_starter,
    hr_note_applicant,hr_open_applicant_file,hr_open_starter_paper,hr_save_interview,hr_save_job_page,hr_starter,hr_starter_paper_sent,hr_starter_paper_start,hr_take_back_offer,
    hr_vacancies_list,hr_vacancy_switch}';
  -- Surveys, thank-yous, activities and questions to HR (20270117060100 to …0300): the property of the survey or activity, the
  -- person who asked, or the caller's own pages (L22, L23; every function: hr_surveys_test, hr_listening_test).
  by_listening text[] := '{hr_send_survey,hr_survey,hr_survey_answer,hr_surveys,hr_survey_results,hr_end_survey,hr_take_back_survey,hr_listening,hr_save_listening,
    hr_listening_mine,hr_send_thanks,hr_thanks,hr_change_thanks,hr_post_activity,hr_activities,hr_join_activity,hr_cancel_activity,hr_well_being,
    hr_ask,hr_my_questions,hr_questions,hr_question,hr_question_say,hr_delete_question}';
  -- The HR plan (20270117070100, …0200): the people of hr.view or pay.manage, or the property (hr_plan_test T1, S2, H1, B1).
  by_plan text[] := '{hr_plan,hr_plan_cost,hr_add_hr_goal,hr_headcount,hr_save_headcount,hr_headcount_to_budget}';
  -- A change that affects people (L19c): the case rule, by the plan's property. Every function: hr_changes_test X3.
  by_changes text[] := '{hr_changes,hr_changes_on,hr_changes_plan,hr_changes_open,hr_changes_save,hr_changes_state,hr_changes_save_step,hr_changes_remove_step,hr_changes_add_person,
    hr_changes_remove_person,hr_changes_add_handler,hr_changes_remove_handler,hr_changes_add_note,hr_changes_hold}';
  -- About a payroll file, a property's tips, a band or a decision: their limits are in pay_runs_test (W8), pay_tips_test (T5, T11, T13),
  -- pay_bands_test (C2, C5, C8) and pay_requests_test (B6). Switching off the second person: pay_second_off_test (D3, D5). HR connections: hr_partners_test (F4, F5) and hr_partner_send_test; the last three are the server's.
  elsewhere text[] := '{hr_ask_second_off,hr_answer_second_off,pay_make_run,pay_file_overlap,pay_runs,pay_run,pay_run_file,pay_take_back_run,pay_extras_waiting,pay_bands,pay_save_band,pay_remove_band,pay_save_market,pay_decide,pay_tips_start,pay_tips_period,pay_tips_save,pay_tips_reopen,pay_tips_drop,pay_tips_paid,pay_save_tip_points,pay_ask_tip_record,pay_write_tip_request,
    hr_partners,hr_partner_allow,hr_partner_sources,hr_partner_history,hr_partner_file,hr_partner_send,hr_partner_send_again,hr_partner_disconnect,hr_partner_inbox,hr_partner_decide,hr_partner_bring_in,
    hr_partner_batch,hr_partner_answers,hr_partner_come_in}';
  ben uuid; mz2 uuid;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ' ' || sqlerrm;
      end;
    end $b$ $f$;
  execute $f$
    create function pg_temp.try_as(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      begin
        r := pg_temp.as_user(p_uid, p_sql, p_aal);
        if r like 'ERR%' then return left(r, 9); end if;
        raise exception 'undo' using errcode = 'UU001';
      exception when sqlstate 'UU001' then return 'ok';
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hl-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uh, un, u1, u2, u12, u0, ul, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'HL A', 'hl-a-' || sfx))::uuid;
  perform pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'HL B', 'hl-b-' || sfx));
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o.id, 'module', x.key, 'manual' from public.modules x, public.organisations o
  where x.status = 'available' and o.slug in ('hl-a-' || sfx, 'hl-b-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key)
  select o.id, x.key from public.modules x, public.organisations o
  where x.status = 'available' and o.slug in ('hl-a-' || sfx, 'hl-b-' || sfx) on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'hl_hr', 'HR, some properties') returning id into r_hr;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_hr, k from unnest(array['hr.view', 'staff.reviews', 'pay.manage', 'people.view', 'audit.view', 'staff.view', 'rota.view', 'rota.manage', 'departments.access_all']) k;
  insert into public.job_positions (organisation_id, name) values (org, 'First post') returning id into p1;
  insert into public.job_positions (organisation_id, name) values (org, 'Second post') returning id into p2;
  for who in select * from (values (uh, 'hl_hr', array[loc]), (un, 'hl_hr', '{}'::uuid[]), (u1, 'team_member', array[loc]),
                                   (u2, 'team_member', array[loc2]), (u12, 'team_member', array[loc, loc2]),
                                   (u0, 'team_member', '{}'::uuid[]), (ul, 'team_member', array[loc2])) x(u, k, l)
  loop
    -- A first day from 01/01/2027: the union statement can be given on any day the suite runs.
    insert into public.memberships (organisation_id, user_id, role_id, starts_on)
    select org, who.u, r.id, date '2027-01-01' from public.roles r where r.organisation_id = org and r.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m, x from unnest(who.l) x;
    -- The access log gives names, not ids: here the name is the id.
    update public.profiles set full_name = m::text where id = who.u;
    perform pg_temp.as_user(uo, format('select public.pay_set_rate(%L, ''hourly'', 1300, %L)', m, d - 30));
    insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime)
    values (org, m, 'other', 'Contract', org || '/' || m || '/' || gen_random_uuid() || '.pdf', 'application/pdf');
    insert into storage.objects (bucket_id, name) select 'staff-docs', path from private.staff_documents where membership_id = m;
    insert into storage.objects (bucket_id, name) values ('staff-docs', org || '/' || m || '/' || gen_random_uuid() || '.pdf');
    insert into private.hr_letters (organisation_id, membership_id, kind, content) values (org, m, 'contract', '{"title": "Draft"}');
    insert into private.hr_letters (organisation_id, membership_id, kind, content, fingerprint, state, sent_at, signed_for_by) values (org, m, 'contract', '{"title": "Sent"}', 'x', 'sent', now(), 'HR');
    insert into private.hr_holds (organisation_id, membership_id, reason, released_at) values (org, m, 'Ended', now());
    -- a goal written by each of the two who may take it back, a planned one-to-one, a plan, a step and a successor row
    insert into private.hr_goals (organisation_id, level, membership_id, title, by_user, by_name) values (org, 'person', m, 'A goal', uh, 'HR'), (org, 'person', m, 'A goal', uo, 'Owner');
    -- shared, so that every manager of the person may try; hr_meetings_test M9 tests that a talk is private
    insert into private.hr_settings (organisation_id, share_one_to_ones) values (org, true) on conflict (organisation_id) do update set share_one_to_ones = true;
    insert into private.hr_meetings (organisation_id, membership_id, kind, planned_at, by_name) values (org, m, 'one_to_one', now() + interval '1 day', 'HR');
    insert into private.hr_development_steps (organisation_id, membership_id, title, from_person, by_name) values (org, m, 'A step', false, 'HR');
    insert into private.hr_successors (organisation_id, position_id, position_name, location_id, membership_id, by_name) values (org, p1, 'First', loc, m, 'HR');
    insert into private.pay_requests (organisation_id, membership_id, kind, pence, from_on, reason) values (org, m, 'bonus', 4000, d, 'Summer season');
    insert into private.tip_requests (organisation_id, membership_id, from_month, to_month, asked_on) values (org, m, date_trunc('month', d), date_trunc('month', d), d);
    insert into private.hr_benefits (organisation_id, kind, name) select org, 'meals', 'Meals' where ben is null returning id into q;
    ben := coalesce(ben, q::uuid);
    insert into private.hr_benefit_members (organisation_id, benefit_id, membership_id, kind, state, on_date) values (org, ben, m, 'meals', 'offered', d);
  end loop;
  perform pg_temp.as_user(uo, format('select public.hr_save_union_details(%L, 0, ''Hotel A'', ''[]'', ''[]'')', org));
  select id into mh from public.memberships where organisation_id = org and user_id = uh;
  select id into mn from public.memberships where organisation_id = org and user_id = un;
  select id into m1 from public.memberships where organisation_id = org and user_id = u1;
  select id into m2 from public.memberships where organisation_id = org and user_id = u2;
  select id into m12 from public.memberships where organisation_id = org and user_id = u12;
  select id into m0 from public.memberships where organisation_id = org and user_id = u0;
  select id into ml from public.memberships where organisation_id = org and user_id = ul;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, added_from_elsewhere) values (org, ml, loc, true);
  -- One day of approved time and one waiting for everybody: a row in the export and one in the checks.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, case when x.id in (m2, ml) then loc2 else loc end, x.id, (d - 3) + time '09:00', (d - 3) + time '14:00', 'manager', 'approved', 0
  from public.memberships x where x.organisation_id = org;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, case when x.id in (m2, ml) then loc2 else loc end, x.id, (d - 4) + time '09:00', (d - 4) + time '14:00', 'manager', 'completed', 0
  from public.memberships x where x.organisation_id = org;

  -- L1 Every hr_, pay_ and payroll function is checked below.
  select string_agg(distinct p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname ~ '^(hr|pay|payroll)_' and not calls || lists || own || whole ? p.proname
    and p.proname <> all (by_case || by_writer || by_place || by_vacancy || by_listening || by_plan || by_changes || elsewhere);
  if v is null then npass := npass + 1; else fails := fails || ('L1 not in this suite: ' || v); end if;

  -- L2-L7 One person's record, function by function.
  for who in select * from (values
      ('L2 their own property', uh, array[m1, m12], 'ok', 'aal2'),
      ('L3 another property, no property, only lent', uh, array[m2, m0, ml], 'ERR:42501', 'aal2'),
      ('L4 every property', uo, array[m1, m2, m12, m0, ml], 'ok', 'aal2'),
      ('L5 no property of their own', un, array[m1, m2, m0], 'ERR:42501', 'aal2'),
      ('L6 one-step sign-in', uh, array[m1], 'ERR:42501', 'aal1'),
      ('L7 another business', uz, array[m1, m2], 'ERR:42501', 'aal2')) x(what, u, people, expected, aal)
  loop
    v := '';
    for f in select c.key, c.value from jsonb_each_text(calls) c loop
      foreach m in array who.people loop
        q := pg_temp.try_as(who.u, 'select (' || format(f.value, m, (select id from private.staff_documents where membership_id = m), org,
          (select id from private.hr_letters where membership_id = m and state = 'draft'), (select id from private.hr_letters where membership_id = m and state = 'sent'),
          (select id from private.hr_holds where membership_id = m), (select private.hr_letter_print(l) from private.hr_letters l where l.membership_id = m and l.state = 'draft'),
          (select id from private.hr_goals where membership_id = m order by by_user = who.u desc limit 1), (select id from private.hr_meetings where membership_id = m and kind = 'one_to_one'),
          (select id from private.hr_development_steps where membership_id = m), p2,
          (select id from private.hr_successors where membership_id = m),  loc,
          (select id from private.pay_requests where membership_id = m), (select id from private.tip_requests where membership_id = m), ben) || ')::text', who.aal);
        -- The staff document functions, and goals and reviews, tell another business the same as for nobody (same_answer_test).
        if q <> (case when who.what like 'L7%' and f.key in ('hr_documents_list', 'hr_add_document', 'hr_open_document', 'hr_remove_document',
                       'hr_growing', 'hr_add_goal', 'hr_update_goal', 'hr_plan_meeting', 'hr_move_meeting', 'hr_write_up', 'hr_start_improvement', 'hr_change_improvement',
                       'hr_meeting_say', 'hr_say_feedback', 'hr_take_back', 'hr_add_step', 'hr_change_step', 'hr_remove_successor',
                       'pay_ask', 'pay_change_request', 'pay_withdraw', 'pay_answer_tip_request', 'hr_set_benefit_member')
                     then 'ERR:P0002' else who.expected end) then v := v || ' ' || f.key || '=' || q; end if;
      end loop;
    end loop;
    if v = '' then npass := npass + 1; else fails := fails || (who.what || ':' || v); end if;
  end loop;

  -- L8 Your own record is as before, with one-step sign-in and whatever your role.
  v := '';
  foreach q in array array['hr_get_personal', 'hr_reveal_ni', 'hr_save_personal', 'hr_documents_list', 'hr_open_document', 'pay_history'] loop
    v := v || pg_temp.try_as(u2, 'select (' || format(calls ->> q, m2, (select id from private.staff_documents where membership_id = m2), org) || ')::text', 'aal1');
  end loop;
  if v = repeat('ok', 6) then npass := npass + 1; else fails := fails || ('L8 own record ' || v); end if;

  insert into private.hr_holds (organisation_id, membership_id, reason) select org, x.id, 'A claim' from public.memberships x where x.organisation_id = org;
  -- L9-L11 The lists.
  v := '';
  for f in select c.key, c.value from jsonb_each_text(lists) c loop
    q := pg_temp.as_user(uh, 'select string_agg(distinct x.membership_id::text, '','') from ' || format(f.value, org) || ' x where x.membership_id is not null');
    if q = '' or q like 'ERR%' or not q like '%' || m1 || '%' or not q like '%' || m12 || '%'
       or q like '%' || m2 || '%' or q like '%' || m0 || '%' or q like '%' || ml || '%' then v := v || ' ' || f.key || '=' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L9 limited lists:' || v); end if;
  v := '';
  for f in select c.key, c.value from jsonb_each_text(lists) c loop
    q := pg_temp.as_user(uo, 'select string_agg(distinct x.membership_id::text, '','') from ' || format(f.value, org) || ' x where x.membership_id is not null');
    if not (q like '%' || m1 || '%' and q like '%' || m2 || '%' and q like '%' || m0 || '%' and q like '%' || ml || '%') then v := v || ' ' || f.key || '=' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L10 whole lists:' || v); end if;
  -- One property at a time: their own only.
  q := '';
  foreach v in array array['payroll_export', 'payroll_checks'] loop
    q := q || pg_temp.try_as(uh, format('select count(*) from public.%I(%L, current_date - 20, current_date, %L)', v, org, loc))
           || pg_temp.try_as(uh, format('select count(*) from public.%I(%L, current_date - 20, current_date, %L)', v, org, loc2))
           || pg_temp.try_as(uo, format('select count(*) from public.%I(%L, current_date - 20, current_date, %L)', v, org, loc2));
  end loop;
  if q = 'okERR:42501okokERR:42501ok' then npass := npass + 1; else fails := fails || ('L11 one property ' || q); end if;

  -- L12-L13 The stored files follow the list of documents.
  q := pg_temp.as_user(uh, format('select string_agg(distinct split_part(name, ''/'', 2), '','') from storage.objects where bucket_id = ''staff-docs'' and name like %L', org || '/%'));
  if q like '%' || m1 || '%' and q like '%' || m12 || '%' and not q like '%' || m2 || '%' and not q like '%' || m0 || '%' and not q like '%' || ml || '%' then npass := npass + 1;
  else fails := fails || ('L12 files ' || q); end if;
  q := pg_temp.try_as(uh, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', org || '/' || m1 || '/' || gen_random_uuid() || '.pdf'))
    || pg_temp.try_as(uh, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', org || '/' || m2 || '/' || gen_random_uuid() || '.pdf'))
    || pg_temp.try_as(uo, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', org || '/' || m2 || '/' || gen_random_uuid() || '.pdf'));
  if q = 'okERR:42501ok' then npass := npass + 1; else fails := fails || ('L13 uploads ' || q); end if;

  -- L14 The access log also keeps showing what they did themselves, about anyone.
  insert into private.hr_access_log (organisation_id, actor_id, membership_id, action) values (org, uh, m2, 'set_pay');
  q := pg_temp.as_user(uh, format('select count(*) from public.hr_access_log_list(%L, 500) l where l.member_name = %L', org, m2));
  if q = '1' then npass := npass + 1; else fails := fails || ('L14 log ' || q); end if;

  -- L15 The training report prices a training shift only for people they cover.
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, is_training)
  values (org, loc, m1, (d - 5) + time '09:00', (d - 5) + time '12:00', true), (org, loc, ml, (d - 5) + time '09:00', (d - 5) + time '12:00', true);
  q := pg_temp.as_user(uh, format('select string_agg(case x.membership_id when %L then ''own'' else ''lent'' end || (x.cost_pence is not null), '','' order by x.membership_id = %L) from public.training_report(%L, current_date - 20, current_date) x', m1, m1, org))
    || '|' || pg_temp.as_user(uo, format('select count(x.cost_pence) from public.training_report(%L, current_date - 20, current_date) x', org));
  if q = 'lentfalse,owntrue|2' then npass := npass + 1; else fails := fails || ('L15 training ' || q); end if;

  -- L16 The helpers are not for clients, except the set that the file policies need.
  if not has_function_privilege('authenticated', 'private.covers_person(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'private.hr_can_person(uuid, text)', 'execute')
     and not has_function_privilege('anon', 'private.rls_hr_people(text)', 'execute') then npass := npass + 1;
  else fails := fails || 'L16 helper grants'::text; end if;

  -- L17 A person's own pages never open somebody else's letter, not even for HR of their property or an owner.
  v := '';
  for f in select c.key, c.value from jsonb_each_text(own) c loop
    foreach m in array array[m1, m2] loop
      q := (case when f.value ~ '%[23][$]L' then 'ERR:42501' else 'ok' end);
      if pg_temp.try_as(uh, 'select (' || format(f.value, org, (select id from private.hr_letters where membership_id = m and state = 'sent'), m) || ')::text') <> q
         or pg_temp.try_as(uo, 'select (' || format(f.value, org, (select id from private.hr_letters where membership_id = m and state = 'sent'), m) || ')::text') <> q then v := v || ' ' || f.key; end if;
    end loop;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L17 own only:' || v); end if;

  -- L18 Choices for the whole business are saved only by somebody with every property. HR set-up names nobody to the others.
  v := '';
  for f in select c.key, c.value from jsonb_each_text(whole) c loop
    q := pg_temp.try_as(uh, 'select (' || format(f.value, org) || ')::text') || pg_temp.try_as(uo, 'select (' || format(f.value, org) || ')::text')
      || pg_temp.try_as(uz, 'select (' || format(f.value, org) || ')::text');
    if q <> (case when f.key in ('hr_save_setup', 'hr_save_union_details', 'hr_save_position', 'pay_save_file_layout', 'pay_save_tip_policy', 'hr_save_benefit') then 'ERR:42501' else 'ok' end) || 'okERR:42501' then v := v || ' ' || f.key || '=' || q; end if;
  end loop;
  q := pg_temp.as_user(uh, format('select (s -> ''people'')::text || (s -> ''readers'')::text from public.hr_setup(%L) s', org));
  if v = '' and q = '[][]' then npass := npass + 1; else fails := fails || ('L18 whole business:' || v || ' ' || q); end if;

  -- L19 Cases: HR of the hotel, named as a handler of three cases. The case's property counts, not where the people in it work.
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_hr, 'hr.cases');
  v := '';
  for who in select * from (values (loc, m1, true, 'ok'), (loc, m2, true, 'ok'), (loc2, m1, true, 'ERR:P0002'), (null, m1, true, 'ERR:P0002'), (loc, m1, false, 'ERR:P0002')) x(l, about, named, expected) loop
    insert into private.hr_cases (organisation_id, location_id, kind, origin, opened_on) values (org, who.l, 'grievance', 'handler', d) returning id into m;
    insert into private.hr_case_people (case_id, organisation_id, role, user_id, name) select m, org, 'about', x.user_id, 'A person' from public.memberships x where x.id = who.about;
    if who.named then insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from) values (m, org, uh, 'HR', 'handles', d, d); end if;
    q := pg_temp.try_as(uh, format('select public.hr_case(%L)', m)) || pg_temp.try_as(uo, format('select public.hr_case(%L)', m));
    if q <> who.expected || 'ERR:P0002' then v := v || ' ' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L19 cases:' || v); end if;

  -- L19c Plans for changes: the same people, the same rule.
  v := '';
  for who in select * from (values (loc, m1, true, 'ok'), (loc, m2, true, 'ok'), (loc2, m1, true, 'ERR:P0002'), (null, m1, true, 'ERR:P0002'), (loc, m1, false, 'ERR:P0002')) x(l, about, named, expected) loop
    insert into private.hr_changes (organisation_id, location_id, kind, opened_on) values (org, who.l, 'redundancy', d) returning id into m;
    insert into private.hr_changes_people (change_id, organisation_id, user_id, name) select m, org, x.user_id, 'A person' from public.memberships x where x.id = who.about;
    if who.named then insert into private.hr_changes_handlers (change_id, organisation_id, user_id, name, added_on) values (m, org, uh, 'HR', d); end if;
    q := pg_temp.try_as(uh, format('select public.hr_changes_plan(%L)', m)) || pg_temp.try_as(uo, format('select public.hr_changes_plan(%L)', m));
    if q <> who.expected || 'ERR:P0002' or (pg_temp.as_user(uh, format('select public.hr_changes(%L)', org)) like '%' || m || '%') <> (who.expected = 'ok') then v := v || ' ' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L19c changes:' || v); end if;

  -- L20 Accidents: those at the hotel, whoever was hurt; none at the inn.
  v := '';
  for who in select * from (values (loc, u2, 'okok'), (loc2, u1, 'ERR:P0002ok')) x(l, hurt, expected) loop
    insert into private.hr_accidents (organisation_id, location_id, happened_on, happened_at, place, at_work, person_user, person_name, person_job, what_happened, injury, entered_on)
    values (org, who.l, d - 1, '10:00', 'Cellar', true, who.hurt, 'A person', 'Porter', 'A slip', 'A bruise', d) returning id into m;
    q := pg_temp.try_as(uh, format('select public.hr_accident(%L)', m)) || pg_temp.try_as(uo, format('select public.hr_accident(%L)', m));
    if q <> who.expected or (pg_temp.as_user(uh, format('select public.hr_accidents_list(%L)', org)) like '%' || m || '%') <> (who.l = loc) then v := v || ' ' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L20 accidents:' || v); end if;

  -- L21 Another business: its case, accident and people answer word for word as ones that don't exist.
  insert into private.hr_cases (organisation_id, location_id, kind, origin, opened_on) values (org, loc, 'grievance', 'handler', d) returning id into m;
  select id into mh from private.hr_accidents where organisation_id = org limit 1;
  v := '';
  foreach q in array array['hr_case(%1$L)', 'hr_case_add_note(%1$L, ''A note'')', 'hr_case_add_handler(%1$L, %3$L, ''helps'')', 'hr_case_add_person(%1$L, ''{"role": "witness", "name": "A person"}'')',
      'hr_case_message(%1$L, ''Hello'')', 'hr_case_hold(%1$L, ''A claim'')', 'hr_case_update(%1$L, ''{"state": "closed"}'')', 'hr_case_save_step(%1$L, null, ''{"title": "A step"}'')',
      'hr_case_add_file(%1$L, ''A file'', ''x'')', 'hr_case_remove_handler(%1$L, %3$L)', 'hr_accident(%2$L)', 'hr_save_accident(%2$L, 1, ''{"place": "Cellar"}'')'] loop
    if pg_temp.as_user(uz, 'select public.' || format(q, m, mh, uh) || '::text') is distinct from
       pg_temp.as_user(uz, 'select public.' || format(q, gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) || '::text')
       or pg_temp.as_user(uz, 'select public.' || format(q, m, mh, uh) || '::text') not like 'ERR:P0002%' then
      v := v || ' ' || q || '=' || pg_temp.as_user(uz, 'select public.' || format(q, m, mh, uh) || '::text');
    end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L21 same answer:' || v); end if;

  -- L22 Listening: a survey, an activity and a question of the hotel, of the inn, and of the whole business.
  v := '';
  insert into private.hr_listening (organisation_id, parts_on) values (org, '{thanks,activities,well_being,ask_hr}') on conflict (organisation_id) do update set parts_on = excluded.parts_on;
  for who in select * from (values (loc, m1, 'okokokok'), (loc2, m2, 'ERR:P0002ERR:P0002ERR:P0002ERR:P0002'), (null, m0, 'ERR:P0002ERR:P0002ERR:P0002ERR:P0002')) x(l, asks, expected) loop
    m := gen_random_uuid();
    insert into private.hr_surveys (id, organisation_id, title, questions, location_id, whole, sent_on, ends_on, min_answers, asked) values (m, org, 'A survey', '[{"text": "All well?", "kind": "choice"}]', who.l, who.l is null, d, d + 5, 5, 5);
    insert into private.hr_activities (id, organisation_id, location_id, whole, title, happens_on) values (m, org, who.l, who.l is null, 'A walk', d + 1);
    insert into private.hr_questions (id, organisation_id, membership_id) values (m, org, who.asks);
    q := pg_temp.try_as(uh, format('select public.hr_end_survey(%L)', m)) || pg_temp.try_as(uh, format('select public.hr_take_back_survey(%L)', m)) || pg_temp.try_as(uh, format('select public.hr_cancel_activity(%L)', m)) || pg_temp.try_as(uh, format('select public.hr_question(%L)', m));
    if q <> who.expected or (pg_temp.as_user(uh, format('select public.hr_surveys(%1$L)::text || public.hr_questions(%1$L)::text', org)) like '%' || m || '%') <> (who.expected like 'ok%')
       or pg_temp.as_user(uo, format('select public.hr_surveys(%1$L)::text || public.hr_questions(%1$L)::text', org)) not like '%' || m || '%' then v := v || ' ' || q; end if;
  end loop;
  -- the places a survey can go to are their own too
  q := pg_temp.as_user(uh, format('select string_agg(distinct x ->> ''location_id'', '','') from jsonb_array_elements(public.hr_surveys(%L) -> ''places'') x', org));
  if v = '' and q = loc::text then npass := npass + 1; else fails := fails || ('L22 listening:' || v || ' ' || q); end if;

  -- L23 Another business: word for word as something that doesn't exist (m is a survey, an activity and a question of the whole business).
  insert into private.hr_thanks (id, organisation_id, from_name, membership_id, words, sent_on, team) values (m, org, 'A person', m1, 'Thank you', d, false);
  v := '';
  foreach q in array array['hr_survey(%1$L)', 'hr_survey_answer(%1$L, ''[1]'')', 'hr_survey_results(%1$L)', 'hr_end_survey(%1$L)', 'hr_take_back_survey(%1$L)', 'hr_change_thanks(%1$L, ''delete'')',
      'hr_join_activity(%1$L, true)', 'hr_cancel_activity(%1$L)', 'hr_question(%1$L)', 'hr_question_say(%1$L, ''Hello'')', 'hr_delete_question(%1$L)', 'hr_send_thanks(%2$L, %3$L, ''Hello'', gen_random_uuid())'] loop
    if pg_temp.as_user(uz, 'select public.' || format(q, m, org, m1) || '::text') <> 'ERR:P0002 This was not found.'
       or pg_temp.as_user(uz, 'select public.' || format(q, gen_random_uuid(), gen_random_uuid(), gen_random_uuid()) || '::text') <> 'ERR:P0002 This was not found.' then
      v := v || ' ' || q || '=' || pg_temp.as_user(uz, 'select public.' || format(q, m, org, m1) || '::text');
    end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L23 same answer:' || v); end if;

  -- L24 Hiring: with hr.hire, vacancies and applicants of the hotel but not of the inn; a new starter's papers follow the person.
  insert into private.hr_settings as h (organisation_id, parts_on, dpia) values (org, '{applicants}', jsonb_build_object('applicants', jsonb_build_object('on', d)))
  on conflict (organisation_id) do update set parts_on = array_append(h.parts_on, 'applicants'), dpia = h.dpia || excluded.dpia;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_hr, 'hr.hire') on conflict do nothing;
  v := '';
  for who in select * from (values (loc, 'okokok'), (loc2, 'ERR:P0002ERR:P0002ok')) x(l, expected) loop
    insert into private.hr_vacancies (organisation_id, position_id, location_id, places, why, state, opened_on)
    select org, j.id, who.l, 1, 'new', 'open', d from public.job_positions j where j.organisation_id = org order by j.id limit 1 returning id into m;
    insert into private.hr_applicants (organisation_id, vacancy_id, name, phone, source, applied_on, keep_months, moved_on) values (org, m, 'A person', '01632 960100', 'other', d, 7, d) returning id into mz2;
    q := pg_temp.try_as(uh, format('select public.hr_applicant(%L)', mz2)) || pg_temp.try_as(uh, format('select public.hr_vacancy_switch(%L, 1, ''hide'')', m)) || pg_temp.try_as(uo, format('select public.hr_applicant(%L)', mz2));
    if q <> who.expected or (pg_temp.as_user(uh, format('select public.hr_applicants_board(%L)', org)) like '%' || mz2 || '%') <> (who.l = loc)
       or (pg_temp.as_user(uh, format('select public.hr_vacancies_list(%L)', org)) like '%' || m || '%') <> (who.l = loc) then v := v || ' ' || q; end if;
  end loop;
  q := pg_temp.try_as(uh, format('select public.hr_starter(%L)', m1)) || pg_temp.try_as(uh, format('select public.hr_starter(%L)', m2)) || pg_temp.try_as(uz, format('select public.hr_starter(%L)', m1));
  if v = '' and q = 'okERR:P0002ERR:P0002' then npass := npass + 1; else fails := fails || ('L24 hiring:' || v || ' ' || q); end if;

  if cardinality(fails) > 0 then
    raise exception 'HR PROPERTY LIMITS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || ');
  end if;
  raise exception 'HR PROPERTY LIMITS TESTS PASSED (%/25)', npass;
end
$t$;
