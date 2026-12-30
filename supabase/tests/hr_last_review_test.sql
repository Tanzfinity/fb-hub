-- Taventra Hub · Independent review of the HR connections, the HR plan and HR as one whole (migrations 20270117085010 on and 20270117075010 on).
-- t_… companies stand in for real ones here; none exists in the app.
-- Self-rolling-back. success → "HR LAST REVIEW TESTS PASSED (n/n)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); fails text[] := '{}'; npass int := 0; q text; q2 text; n int; j jsonb; j2 jsonb; k record; b uuid; b2 uuid; run uuid; run2 uuid;
  k0 uuid; k1 text; k2 text; uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  org uuid; orgz uuid; loc uuid; loc2 uuid; m1 uuid; m2 uuid; m3 uuid; mz uuid; run_h uuid; run_all uuid; run_z uuid; run_next uuid;
  c1 uuid; cpen uuid; cb uuid; ch uuid; cp uuid; cz uuid; pen uuid; health uuid; pos uuid; v1 uuid; v2 uuid; l1 uuid; l2 uuid; i1 uuid; sid uuid; word text;
  secrets text[] := '{PAY-ADA-771,PAY-BEN-772,AB123456C,1991-05-17,17 Secret Lane,Ada One,Ben Two,9871,15013,4417,s3cret-credential}';
begin
  execute $f$create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
      perform set_config('role', 'authenticated', true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  execute $f$create function pg_temp.srv(p_sql text) returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
      perform set_config('role', 'service_role', true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pc-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uh, ul, ui, up, u1, u2, u3, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.r(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'PC A', 'pc-a-' || sfx))::uuid;
  orgz := pg_temp.r(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel Z'')', 'PC Z', 'pc-z-' || sfx))::uuid;
  update public.profiles p set full_name = y.n, preferred_name = null from (values (uo, 'Olga Owner'), (uh, 'Hana Payroll'), (ul, 'Lena Limited'), (ui, 'Ivan Links'), (up, 'Pat Payonly'), (u1, 'Ada One'), (u2, 'Ben Two'), (u3, 'Cy Three'), (uz, 'Zed Other')) y(u, n) where p.id = y.u;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', x.key, 'manual' from public.modules x, unnest(array[org, orgz]) o where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select o, x.key from public.modules x, unnest(array[org, orgz]) o where x.status = 'available' on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  -- full: everything, everywhere. part: the same at the hotel only. links: connections alone. pay: pay and connections, no HR details.
  insert into public.roles (organisation_id, key, name) values (org, 'pc_full', 'Full'), (org, 'pc_part', 'Part'), (org, 'pc_links', 'Links'), (org, 'pc_pay', 'Pay');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r2.id, z.k from (values ('pc_full', '{integrations.manage,hr.view,pay.manage,hr.hire,locations.access_all,departments.access_all}'::text[]), ('pc_part', '{integrations.manage,hr.view,pay.manage,hr.hire,departments.access_all}'),
    ('pc_links', '{integrations.manage,locations.access_all}'), ('pc_pay', '{integrations.manage,pay.manage,locations.access_all}')) y(role, ks)
  cross join lateral unnest(y.ks) z(k) join public.roles r2 on r2.organisation_id = org and r2.key = y.role on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id, starts_on)
  select org, y.u, r2.id, date '2024-02-01' from (values (uh, 'pc_full'), (ul, 'pc_part'), (ui, 'pc_links'), (up, 'pc_pay'), (u1, 'team_member'), (u2, 'team_member'), (u3, 'team_member')) y(u, k)
  join public.roles r2 on r2.organisation_id = org and r2.key = y.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, case when m.user_id = u3 then loc2 else loc end from public.memberships m where m.organisation_id = org and m.user_id in (ul, u1, u2, u3);
  select id into m1 from public.memberships where organisation_id = org and user_id = u1; select id into m2 from public.memberships where organisation_id = org and user_id = u2;
  select id into m3 from public.memberships where organisation_id = org and user_id = u3; select id into mz from public.memberships where organisation_id = orgz and user_id = uz;
  perform pg_temp.r(uh, format('select public.hr_save_personal(%L, %L, %L)', x.m, jsonb_build_object('payroll_id', x.p, 'date_of_birth', x.d, 'address_line1', x.a, 'town', 'Leeds', 'postcode', 'LS1 1AA'), x.ni))
  from (values (m1, 'PAY-ADA-771', '1991-05-17', '17 Secret Lane', 'AB123456C'), (m2, 'PAY-BEN-772', '1992-06-18', '18 Hidden Road', 'AB654321D'), (m3, 'PAY-CY-773', '1993-07-19', '19 Quiet Way', 'AB112233A')) x(m, p, d, a, ni);
  -- a payroll file of the hotel, one of the whole business
  j := (select jsonb_agg(jsonb_build_object('membership_id', x.m, 'full_name', x.n, 'payroll_id', 'old', 'pay_type', 'hourly', 'paid_minutes', x.w, 'leave_minutes', 480, 'gross_pence', x.g, 'leave_pence', 9312, 'holiday_rate_pence', null,
      'holiday_pence', 0, 'rolled_up_pence', 0, 'sick_days', x.s, 'bonus_pence', x.b, 'tips_pence', 4417, 'salary_period_pence', 0))
    from (values (m1, 'Ada One', 9871, 230317, 3, 15013), (m2, 'Ben Two', 9872, 230341, 0, 0), (m3, 'Cy Three', 9873, 230363, 0, 0)) x(m, n, w, g, s, b));
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members) values (org, date '2026-11-01', date '2026-11-30', loc, 'loc:' || loc, j - 2, array[m1, m2]) returning id into run_h;
  insert into private.pay_runs (organisation_id, from_on, to_on, scope, rows, members) values (org, date '2026-10-01', date '2026-10-31', 'all', j, array[m1, m2, m3]) returning id into run_all;
  insert into private.pay_runs (organisation_id, from_on, to_on, scope, rows, members) values (orgz, date '2026-10-01', date '2026-10-31', 'all', '[]', array[mz]) returning id into run_z;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = excluded.value;
  update private.integration_providers set enabled = true where private.hr_partner_kind_ok(kind);
  -- made-up companies that count as real ones: they stand in for a company that signed one day
  insert into private.integration_providers (key, kind, is_mock, supports_sending, enabled)
  values ('t_payroll', 'payroll', false, true, true), ('t_pension', 'pension', false, true, true), ('t_board', 'job_board', false, true, true), ('t_health', 'health_scheme', false, true, true), ('t_off', 'payroll', false, true, false);
  execute $f$create function pg_temp.claimed(p_batch uuid) returns uuid language plpgsql as $b$
    declare i uuid;
    begin
      select id into i from public.integration_sync_runs where hr_batch_id = p_batch and status = 'queued' order by attempt desc limit 1;
      perform pg_temp.srv(format('select 1 from public.integration_claim_run(%L)', i));
      return i;
    end $b$ $f$;
  for k in select * from (values ('t_payroll'), ('t_pension'), ('t_board'), ('t_health'), ('mock_payroll')) y(p) loop
    q := pg_temp.r(uh, format('select public.integration_save_connection(%L, null, %L, ''{}'')', org, k.p));
    perform pg_temp.r(uh, format('select public.integration_set_status(%L, ''active'')', q));
    perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, %L, %L, null, null, true)', org, (select kind from private.integration_providers where key = k.p), q));
  end loop;
  select id into c1 from public.integration_connections where organisation_id = org and provider = 't_payroll'; select id into cpen from public.integration_connections where organisation_id = org and provider = 't_pension';
  select id into cb from public.integration_connections where organisation_id = org and provider = 't_board'; select id into ch from public.integration_connections where organisation_id = org and provider = 't_health';
  select id into cp from public.integration_connections where organisation_id = org and provider = 'mock_payroll';
  perform pg_temp.r(uh, format('select public.integration_set_credential(%L, ''s3cret-credential'')', c1));
  select credential_secret_id into sid from public.integration_connections where id = c1;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''out'', %L, true)', org, c1, f)) from unnest('{worked_minutes,ni_number,birth_on,home_address,bonus_pence,tips_pence}'::text[]) f;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''in'', ''pay_slip_on'', true)', org, c1));


  -- C1 A line that left without an answer still counts as given when its payroll file is replaced: the new one asks for the tick.
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_h))::uuid; run := pg_temp.claimed(b);
  perform pg_temp.srv(format('select public.hr_partner_batch(%L)', run));
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''failed'', 0, 0, 0, 0, ''timeout'', null)', run));
  update private.pay_runs set state = 'replaced', closed_at = now() where id = run_h;
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members, replaces_id) select org, from_on, to_on, loc, scope, rows, members, id from private.pay_runs where id = run_h returning id into run_next;
  run2 := pg_temp.srv(format('select public.integration_retry_run(%L, 0)', run))::uuid;
  perform pg_temp.srv(format('select 1 from public.integration_claim_run(%L)', run2));
  j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run2))::jsonb;
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''succeeded'', 0, 0, 0, 0, null, null)', run2));
  q := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_next));
  if j -> 'lines' = '[]' and q like 'ERR P0001 These people%' and (select string_agg(distinct state, ',') from private.hr_partner_outbox where batch_id = b) = 'no_answer' then npass := npass + 1;
  else fails := fails || ('C1 ' || q || ' ' || (select string_agg(state, ',') from private.hr_partner_outbox where batch_id = b)); end if;

  -- C2 The same when "Send again" was pressed and the company is then disconnected.
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members) select org, date '2026-09-01', date '2026-09-30', loc, scope, rows, members from private.pay_runs where id = run_h returning id into run_all;
  update public.integration_connections set status = 'active' where id = c1;
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_all))::uuid; run := pg_temp.claimed(b);
  perform pg_temp.srv(format('select public.hr_partner_batch(%L)', run));
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''failed'', 0, 0, 0, 0, ''timeout'', null)', run));
  q2 := pg_temp.r(uh, format('select public.hr_partner_send_again(%L)', b));
  perform pg_temp.r(uh, format('select public.hr_partner_disconnect(%L)', c1));
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, null, null, true)', org));
  q := pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L)', org, run_all));
  if q2 = '2' and q like 'ERR P0001 These people%' and (select string_agg(distinct state, ',') from private.hr_partner_outbox where batch_id = b) = 'no_answer' then npass := npass + 1;
  else fails := fails || ('C2 ' || q2 || left(q, 80) || ' ' || (select string_agg(state, ',') from private.hr_partner_outbox where batch_id = b)); end if;

  -- C3 A file that says two things about one person: the first one counts, the second is named as repeated and changes nothing.
  j := pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L, true)', org, run_all))::jsonb;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, ''in'', ''pay_slip_on'', true)', org));
  q := pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, %L, %L)', org, org, j ->> 'batch', jsonb_build_array(
    jsonb_build_object('person_ref', m1, 'result', 'refused', 'reason', 'unknown_person'), jsonb_build_object('person_ref', m1, 'result', 'received'),
    jsonb_build_object('person_ref', m1, 'result', 'received', 'pay_slip_on', '2026-10-05'), jsonb_build_object('person_ref', m2, 'result', 'received', 'pay_slip_on', '31/31/2026'))));
  if (select state from private.hr_partner_outbox where batch_id = (j ->> 'batch')::uuid and membership_id = m1) = 'refused'
     and (select state from private.hr_partner_outbox where batch_id = (j ->> 'batch')::uuid and membership_id = m2) = 'sent' and q::jsonb ->> 'answered' = '1' then npass := npass + 1;
  else fails := fails || ('C3 ' || q); end if;

  -- C4 When the lines are deleted after 12 months, somebody limited to another property still doesn't see that there was a batch.
  update public.employee_assignments set location_id = loc2 where membership_id = (select id from public.memberships where organisation_id = org and user_id = ul);
  q := pg_temp.r(ul, format('select public.hr_partner_history(%L)', org));
  update private.hr_partner_batches set made_at = now() - interval '13 months' where organisation_id = org;
  perform private.integration_purge();
  q2 := pg_temp.r(ul, format('select public.hr_partner_history(%L)', org));
  if q = '[]' and q2 = '[]' and jsonb_array_length(pg_temp.r(uh, format('select public.hr_partner_history(%L)', org))::jsonb) >= 3 then npass := npass + 1; else fails := fails || ('C4 ' || q || left(q2, 200)); end if;


  insert into private.hr_settings as h (organisation_id, parts_on, dpia) values (org, '{changes}', jsonb_build_object('changes', jsonb_build_object('on', current_date)))
  on conflict (organisation_id) do update set parts_on = array_append(h.parts_on, 'changes'), dpia = h.dpia || excluded.dpia;

  -- W2 A case and a change about the same person. The change shuts out the case's handler who is affected too, and the case says nothing of it;
  -- somebody whose name was typed before they were hired can't be let in afterwards.
  k0 := pg_temp.r(uo, format('select public.hr_changes_open(%L, ''{"kind": "redundancy"}'')', org))::uuid;
  insert into private.hr_cases (id, organisation_id, kind, origin, opened_on) values (k0, org, 'other', 'handler', current_date);
  insert into private.hr_case_people (case_id, organisation_id, role, user_id, name) values (k0, org, 'about', u2, 'Ben Two');
  insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from) values (k0, org, uh, 'Hana Payroll', 'handles', current_date, current_date);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, role_id, 'hr.cases' from public.memberships where organisation_id = org and user_id = uh on conflict do nothing;
  q := pg_temp.r(uh, format('select public.hr_case(%L)', k0));
  k1 := pg_temp.r(uh, format('select md5(public.hr_changes(%L)::text)', org));
  perform pg_temp.r(uo, format('select public.hr_changes_add_person(%L, %L)', k0, jsonb_build_object('user_id', u2)));
  perform pg_temp.r(uo, format('select public.hr_changes_add_person(%L, %L)', k0, jsonb_build_object('user_id', uh)));
  perform pg_temp.r(uo, format('select public.hr_changes_add_person(%L, ''{"name": "Zed New"}'')', k0));
  q2 := pg_temp.r(uh, format('select public.hr_changes_plan(%L)', k0));
  k2 := pg_temp.r(uh, format('select public.hr_case(%L)', k0));
  update public.profiles set full_name = 'Zed New' where id = u3;
  update public.memberships set role_id = (select role_id from public.memberships where organisation_id = org and user_id = uh) where id = (select id from public.memberships where organisation_id = org and user_id = u3);
  if q like '{%' and (q::jsonb - 'log') = (k2::jsonb - 'log') and q2 like 'ERR P0002%' and k1 = pg_temp.r(uh, format('select md5(public.hr_changes(%L)::text)', org))
     and pg_temp.r(uo, format('select public.hr_changes_add_handler(%L, %L)', k0, u3)) like 'ERR P0001 A name in this plan can mean%' and pg_temp.r(uo, format('select public.hr_changes_plan(%L)', k0)) like '{%'
  then npass := npass + 1; else fails := fails || concat_ws(' | ', 'W2', left(q, 150), left(q2, 80), k1, left(pg_temp.r(uo, format('select public.hr_changes_add_handler(%L, %L)', k0, u3)), 100), left(pg_temp.r(uo, format('select public.hr_changes_plan(%L)', k0)), 60)); end if;

  -- P1 Put on a plan and then named in it before they looked: the unread notice goes, or it would tell them that there was one. With another plan it stays.
  delete from public.notifications where recipient_id = uh;
  k0 := pg_temp.r(uo, format('select public.hr_changes_open(%L, ''{"kind": "redundancy"}'')', org))::uuid;
  perform pg_temp.r(uo, format('select public.hr_changes_add_handler(%L, %L)', k0, uh));
  q := (select string_agg(link, ',') from public.notifications where recipient_id = uh);
  perform pg_temp.r(uo, format('select public.hr_changes_add_person(%L, %L)', k0, jsonb_build_object('user_id', uh)));
  q2 := (select string_agg(link, ',') from public.notifications where recipient_id = uh);
  k0 := pg_temp.r(uo, format('select public.hr_changes_open(%L, ''{"kind": "other"}'')', org))::uuid;
  perform pg_temp.r(uo, format('select public.hr_changes_add_handler(%L, %L)', k0, uh));
  k0 := pg_temp.r(uo, format('select public.hr_changes_open(%L, ''{"kind": "other"}'')', org))::uuid;
  perform pg_temp.r(uo, format('select public.hr_changes_add_handler(%L, %L)', k0, uh));
  perform pg_temp.r(uo, format('select public.hr_changes_remove_handler(%L, %L)', k0, uh));
  if q like '%/staff/hr-plan/changes' and q2 is null and (select count(*) from public.notifications where recipient_id = uh) = 2 then npass := npass + 1;
  else fails := fails || ('P1 ' || coalesce(q, '-') || ' ' || coalesce(q2, '-')); end if;

  -- W1 Somebody who is in every part of HR is erased after ten years like anybody else: nothing stops it.
  q := ''; pos := gen_random_uuid(); v1 := gen_random_uuid(); l1 := gen_random_uuid(); l2 := gen_random_uuid(); i1 := gen_random_uuid(); b := gen_random_uuid(); b2 := gen_random_uuid(); pen := gen_random_uuid(); health := gen_random_uuid();
  insert into public.job_positions (id, organisation_id, name) values (pos, org, 'Zither player');
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, created_by) values (org, m1, 'hourly', 1300, '2024-02-01', u1);
  insert into private.leaving_reasons (membership_id, organisation_id, reason, recorded_by) select m1, org, 'other', u1;
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime, uploaded_by) values (org, m1, 'contract', 'Contract', org || '/' || m1 || '/a.pdf', 'application/pdf', u1);
  insert into private.hr_letters (organisation_id, membership_id, kind, content, state, fingerprint, created_by, sent_by, signed_for_by, sent_at, signed_name, signed_at, closed_at) values (org, m1, 'contract', '{}', 'signed', repeat('a', 64), u1, u1, 'PC A', now(), 'Ada One', now(), now());
  insert into private.hr_goals (id, organisation_id, level, membership_id, title, by_user, by_name) values (l1, org, 'person', m1, 'A goal', u1, 'Ada One');
  insert into private.hr_goals (id, organisation_id, level, area, title, by_user, by_name) values (l2, org, 'business', 'people', 'A goal of HR', u1, 'Ada One');
  insert into private.hr_goal_updates (goal_id, from_person, by_user, by_name, state) values (l1, true, u1, 'Ada One', 'done'), (l2, false, u1, 'Ada One', 'done');
  insert into private.hr_meetings (id, organisation_id, membership_id, kind, planned_at, by_user, by_name) values (i1, org, m1, 'one_to_one', now(), u1, 'Ada One');
  insert into private.hr_meeting_notes (meeting_id, from_person, by_user, by_name, body) values (i1, true, u1, 'Ada One', 'A note');
  insert into private.hr_feedback (organisation_id, membership_id, from_person, by_user, by_name, body) values (org, m1, true, u1, 'Ada One', 'Words'), (org, m2, false, u1, 'Ada One', 'Words');
  insert into private.hr_development (membership_id, organisation_id, wants_position, wants_name) values (m1, org, pos, 'Waiter');
  insert into private.hr_development_steps (organisation_id, membership_id, title, from_person, by_user, by_name) values (org, m1, 'Step', true, u1, 'Ada One');
  insert into private.hr_successors (organisation_id, position_id, position_name, location_id, membership_id, by_user, by_name) values (org, pos, 'Waiter', loc, m1, u1, 'Ada One');
  insert into private.hr_thanks (id, organisation_id, from_membership_id, from_name, membership_id, words, sent_on, team) values (gen_random_uuid(), org, m1, 'Ada One', m2, 'Thank you', current_date, false), (gen_random_uuid(), org, m2, 'Ben Two', m1, 'Thank you', current_date, false);
  insert into private.hr_questions (id, organisation_id, membership_id) values (b, org, m1);
  insert into private.hr_question_notes (question_id, from_person, by_name, words) values (b, true, 'Ada One', 'When?');
  insert into private.hr_benefits (id, organisation_id, kind, name, updated_by) values (pen, org, 'pension', 'Pension', u1);
  insert into private.hr_benefit_members (benefit_id, membership_id, organisation_id, kind, state, on_date, joined_on, updated_by) values (pen, m1, org, 'pension', 'joined', current_date, current_date, u1);
  insert into private.pay_requests (organisation_id, membership_id, kind, pay_type, pence, from_on, reason, asked_by) values (org, m1, 'rate', 'hourly', 1400, current_date, 'Good work', u1), (org, m2, 'rate', 'hourly', 1400, current_date, 'Good work', u1);
  insert into private.hr_vacancies (id, organisation_id, position_id, location_id, places, why, replaces_id, state, authors, decided_by, decided_at, opened_on) values (v1, org, pos, loc, 1, 'replaces', m1, 'open', array[u1], u1, now(), current_date);
  insert into private.hr_applicants (id, organisation_id, vacancy_id, name, phone, source, applied_on, keep_months, moved_on, works_here) values (b2, org, v1, 'Ada One', '01632 960001', 'other', current_date, 7, current_date, m1);
  insert into private.hr_interviews (id, organisation_id, applicant_id, on_date, at_time) values (health, org, b2, current_date, '10:00');
  insert into private.hr_scores (interview_id, membership_id, organisation_id) values (health, m1, org);
  insert into private.hr_holds (organisation_id, kind, record_id, reason, held_by) values (org, 'pay_runs', gen_random_uuid(), 'A claim', u1);
  insert into private.hr_accidents (organisation_id, location_id, happened_on, happened_at, place, what_happened, at_work, person_user, person_name, person_job, injury, entered_by, entered_on, report_choice)
  values (org, loc, current_date, '10:00', 'Kitchen', 'A cut', true, u1, 'Ada One', 'Waiter', 'A cut', u1, current_date, 'open');

  insert into private.hr_partner_inbox (organisation_id, kind, what, membership_id, on_date, fingerprint, state, decided_by, decided_at) values (org, 'payroll', 'pay_slip', m1, current_date, repeat('a', 64), 'waiting', null, null), (org, 'payroll', 'pay_slip', m2, current_date, repeat('b', 64), 'accepted', u1, now());
  -- Ada also sent things, chose a field, planned a change and is on another one
  perform pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_h));
  update private.hr_partner_batches set made_by = u1 where organisation_id = org;
  insert into private.hr_partner_choices (organisation_id, kind, for_files, dir, key, class, allowed, by_id) values (org, 'pension', true, 'out', 'name', 'needed', true, u1);
  insert into private.hr_changes (id, organisation_id, kind, opened_on) values (l1, org, 'other', current_date), (l2, org, 'other', current_date);
  insert into private.hr_changes_handlers (change_id, organisation_id, user_id, name, added_on) values (l1, org, u1, 'Ada One', current_date), (l1, org, uh, 'Hana Payroll', current_date), (l2, org, uh, 'Hana Payroll', current_date);
  insert into private.hr_changes_people (change_id, organisation_id, user_id, name) values (l2, org, u1, 'Ada One');
  insert into private.hr_headcount (organisation_id, location_id, position_id, from_month, places, hours_week, pay_type) values (org, loc, pos, '2026-12-01', 1, 30, 'hourly');

  -- and Ada, a manager then, decided somebody else's leave, gave a statement, looked after a case and is in another
  insert into public.leave_types (id, organisation_id, name) values (gen_random_uuid(), org, 'Holiday W1') returning id into k0;
  alter table public.leave_requests disable trigger user;
  insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, status, decided_by) values (org, m2, k0, current_date + 30, current_date + 31, 'declined', u1), (org, m1, k0, current_date + 30, current_date + 31, 'pending', null);
  alter table public.leave_requests enable trigger user;
  insert into public.leave_request_events (organisation_id, membership_id, request_kind, request_id, actor_membership_id, event) select org, m2, 'leave', r.id, m1, 'declined' from public.leave_requests r where r.membership_id = m2 limit 1;
  insert into private.hr_statement_editions (id, organisation_id, number, version, employer, unions, access_unions, content, changed_on, give_again, confirmed_by) select k0, org, 1, s.version, 'Oak', '[]', '[]', '{}', current_date, false, u1 from private.hr_statements s limit 1;
  insert into private.hr_statement_given (organisation_id, membership_id, edition_id, how, given_on, recorded_by) values (org, m1, k0, 'app', current_date, u1), (org, m2, k0, 'app', current_date, u1);
  insert into private.hr_starter_papers (organisation_id, membership_id, path) values (org, m1, org || '/' || m1 || '/p.pdf');
  insert into private.hr_surveys (id, organisation_id, title, questions, whole, sent_on, ends_on, min_answers, asked) values (k0, org, 'How is it', '["a"]', true, current_date, current_date, 5, 5);
  insert into private.hr_survey_done (survey_id, membership_id, organisation_id, grp) values (k0, m1, org, 'x');
  insert into private.pay_request_steps (request_id, what, pence, by_id) select r.id, 'asked', 100, u1 from private.pay_requests r where r.organisation_id = org;
  insert into private.hr_applicant_steps (organisation_id, applicant_id, kind, by_id) values (org, b2, 'added', u1);
  insert into private.hr_cases (id, organisation_id, kind, origin, opened_on) values (k0, org, 'other', 'handler', current_date), (l1, org, 'other', 'handler', current_date);
  insert into private.hr_case_people (case_id, organisation_id, role, user_id, name) values (k0, org, 'about', u1, 'Ada One');
  insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from) values (k0, org, uh, 'Hana Payroll', 'handles', current_date, current_date), (l1, org, u1, 'Ada One', 'handles', current_date, current_date);
  insert into private.hr_case_notes (case_id, organisation_id, body, by_user, by_name) values (l1, org, 'A note', u1, 'Ada One');
  insert into private.hr_case_files (case_id, organisation_id, title, path, mime, by_user, by_name, added_on) values (l1, org, 'File', org || '/c/x.pdf', 'application/pdf', u1, 'Ada One', current_date);
  perform pg_temp.r(uo, format('select public.delete_member(%L, ''Left'')', m1));
  update public.deleted_members set retain_until = current_date - 1 where membership_id = m1;
  begin n := private.purge_deleted_members(); q := n::text; exception when others then q := sqlstate || ' ' || sqlerrm; end;
  if q = '1' and not exists (select 1 from auth.users where id = u1) and not exists (select 1 from public.memberships where id = m1) then npass := npass + 1; else fails := fails || ('W1 ' || q); end if;

  if cardinality(fails) > 0 then raise exception 'HR LAST REVIEW TESTS FAILED: % passed; %', npass, array_to_string(fails, E'\n'); end if;
  raise exception 'HR LAST REVIEW TESTS PASSED (%/7)', npass;
end;
$t$;
