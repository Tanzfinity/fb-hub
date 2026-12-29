-- Taventra Hub · HR & Payroll in the example business (29/12/2026, HR plan Task 26).
-- A new last step of private.build_showcase_demo(): private.demo_hr() fills in what the HR parts need to be understood.
-- HR & Pay is on in Oakmere already: private.enable_demo_modules() switches on what the business type recommends when the demo sign-in joins. The step makes sure of it.
-- Everything and everybody is made up. Phone numbers are Ofcom's drama numbers, addresses end in .test or .example, nobody can sign in as the people added here.
--  * The data protection dates in HR set-up are EXAMPLES, not checks that were done. The page says so in a demo (hr-setup/page.tsx).
--  * What strangers must not reach through the shared sign-in stays closed as in any business: pay, letters and records of others need two-step sign-in,
--    and the one case is opened only by the two made-up HR people. The shared sign-in is not one of the people who receive reports.
--  * The public job page stays off. No connection to another company is made and no file is stored.
--  * If any part fails, the whole HR step is undone with a warning, and the rest of the demo is built.
-- Nothing changes until the demo is rebuilt. Nobody who signs in can run any of it.
-- Way back: docs/rollback/2027-01-17-hr-demo.sql. Tests: supabase/tests/showcase_demo_test.sql (S13 to S15)

create function private.demo_hr(p_org uuid, p_login uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o constant uuid := p_org;
  a uuid; b uuid; v_hr uuid; v_hr2 uuid; m_hr uuid; m_hr2 uuid; m_login uuid;
  -- name -> membership, name -> user, position -> id
  mem jsonb; usr jsonb; pos jsonb;
  v_today constant date := private.org_today(p_org);
  m1 constant date := date_trunc('month', v_today)::date;
  m0 constant date := (m1 - interval '1 month')::date;
  v uuid; w uuid; j jsonb; r record; n int; v_pence bigint; v_split bigint[]; v_ver int; v_wage int; v_contract jsonb; ans jsonb; v_dep uuid;
  hr_claims text; login_claims text;
begin
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  select l.id into strict a from public.locations l where l.organisation_id = o and l.name = 'Oakmere House';
  select l.id into strict b from public.locations l where l.organisation_id = o and l.name = 'Oakmere Brasserie';
  insert into public.organisation_modules (organisation_id, module_key) values (o, 'hr_pay') on conflict do nothing;

  -- 1. Two people in HR. Like the rest of the team they have no password.
  for r in select * from (values ('hr1', 'Harriet Cole', 'HR Manager', date '2023-03-06'), ('hr2', 'Marcus Bell', 'HR Assistant', date '2024-09-02')) x(code, name, title, since) loop
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', r.code || '@team.oakmere-demo.test', now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('full_name', r.name), now(), now()) returning id into v;
    insert into public.profiles (id, full_name) values (v, r.name) on conflict (id) do update set full_name = excluded.full_name;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select o, v, q.id, r.since from public.roles q where q.organisation_id = o and q.key = 'hr_payroll' returning id into w;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, job_title, is_primary) values (o, w, a, r.title, true);
    if r.code = 'hr1' then v_hr := v; m_hr := w; else v_hr2 := v; m_hr2 := w; end if;
  end loop;
  hr_claims := json_build_object('sub', v_hr, 'role', 'authenticated', 'aal', 'aal2')::text;
  login_claims := json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text;
  select jsonb_object_agg(p.full_name, m.id), jsonb_object_agg(p.full_name, m.user_id) into mem, usr
  from public.memberships m join public.profiles p on p.id = m.user_id where m.organisation_id = o and m.deleted_at is null;
  select m.id into strict m_login from public.memberships m where m.organisation_id = o and m.user_id = p_login;
  select jsonb_object_agg(q.name, q.id) into pos from public.job_positions q where q.organisation_id = o and q.archived_at is null;

  -- 2. HR set-up
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_setup(o, (public.hr_setup(o) ->> 'version')::int, jsonb_build_object(
    'report_readers', jsonb_build_array(m_hr, m_hr2), 'outside_name', 'Example adviser (made up)', 'outside_phone', '01632 960145',
    'dpia', jsonb_build_object('cases', v_today - 60, 'accidents', v_today - 60, 'surveys', v_today - 60, 'applicants', v_today - 60),
    'parts', '{"cases": true, "accidents": true, "surveys": true, "applicants": true}'::jsonb,
    'tips_by', 'we', 'tips_way', 'hours', 'one_to_one_every_weeks', 6,
    'help_lines', '[{"name": "Example staff helpline (made up)", "phone": "01632 960177", "web": ""}]'::jsonb,
    'key_figures', jsonb_build_object(pos ->> 'Waitress', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb, pos ->> 'Waiter', '["checks_on_time", "procedures_read", "certificates_in_date"]'::jsonb)));
  perform public.hr_save_listening(o, '{"thanks": true, "activities": true, "well_being": true, "ask_hr": true}');
  perform public.hr_save_union_details(o, 0, 'Oakmere House Hotel & Brasserie (example)', '[]', '[]');

  -- 3. Letters: two to sign (one for the shared sign-in, so that a visitor sees how it looks), one signed
  v_contract := jsonb_build_object('title', 'Contract of employment (example)', 'employer', 'Oakmere House Hotel & Brasserie (example)', 'employer_address', '1 Example Lane, Oakmere',
    'items', jsonb_build_array(
      jsonb_build_object('key', 'job', 'label', 'Job', 'value', 'Operations Director'), jsonb_build_object('key', 'first_day', 'label', 'First day', 'value', to_char(v_today - 1460, 'DD/MM/YYYY')),
      jsonb_build_object('key', 'earlier_job', 'label', 'Earlier job that counts', 'value', 'None'), jsonb_build_object('key', 'pay', 'label', 'Pay', 'value', '£52,000 a year, paid each month'),
      jsonb_build_object('key', 'hours', 'label', 'Hours and days', 'value', '40 hours a week, five days out of seven'), jsonb_build_object('key', 'holiday', 'label', 'Holiday', 'value', '28 days a year, public holidays included'),
      jsonb_build_object('key', 'place', 'label', 'Place of work', 'value', 'Oakmere House and Oakmere Brasserie'), jsonb_build_object('key', 'length', 'label', 'How long the job lasts', 'value', 'Permanent'),
      jsonb_build_object('key', 'probation', 'label', 'Probation', 'value', 'None'), jsonb_build_object('key', 'benefits', 'label', 'Benefits', 'value', 'Meals on shift')),
    'sections', '[{"heading": "About this letter", "text": "This is an example letter in a made-up business. Signing it means nothing."}]'::jsonb);
  v := public.hr_save_letter(null, m_login, 'contract', v_contract, null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'Zara Robinson')::uuid, 'change', jsonb_build_object('title', 'Change to your hours', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', jsonb_build_array(jsonb_build_object('heading', 'What changes', 'text', 'From ' || to_char(m1 + interval '2 months', 'DD/MM/YYYY') || ' you work 35 hours a week instead of 40, as you asked. Everything else stays the same.'))), null);
  perform public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  v := public.hr_save_letter(null, (mem ->> 'George Lewis')::uuid, 'other', jsonb_build_object('title', 'Your new locker and uniform', 'employer', 'Oakmere House Hotel & Brasserie (example)',
    'sections', '[{"heading": "", "text": "You have locker 14 and two sets of uniform. Please hand them back when you leave."}]'::jsonb), null);
  j := public.hr_send_letter(v, public.hr_letter(v) ->> 'fingerprint');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
  perform public.hr_sign_letter(v, public.hr_my_letter(v) ->> 'fingerprint', 'George Lewis');

  -- 4. Goals, a talk, feedback and what somebody would like to be
  perform set_config('request.jwt.claims', login_claims, true);
  w := public.hr_add_goal(o, 'business', null, null, null, 'Guests rate us 4.6 or better', (v_today + interval '6 months')::date);
  perform public.hr_update_goal(w, 'on_the_way', null, null);
  perform public.hr_add_goal(o, 'person', m_login, null, null, 'Visit both properties every week', v_today + 90);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Hannah Nowak', 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select d.id into strict v_dep from public.departments d where d.organisation_id = o and d.location_id = a and d.name = 'Restaurant';
  perform public.hr_add_goal(o, 'team', null, a, v_dep, 'Offer dessert at every table', v_today + 60, w);
  v := public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Run a section on a Saturday', v_today + 45, w);
  perform public.hr_update_goal(v, 'on_the_way', null, 'Two good Fridays already.');
  perform public.hr_add_goal(o, 'person', (mem ->> 'Zara Robinson')::uuid, null, null, 'Learn the new wine list', v_today + 30);
  w := public.hr_write_up((mem ->> 'Zara Robinson')::uuid, null, 'one_to_one', v_today - 20, 'We talked about running a section alone. Next step: one Friday with Ryan beside you.');
  perform public.hr_say_feedback((mem ->> 'Zara Robinson')::uuid, 'Table 12 asked for you by name. Well done.');
  perform public.hr_plan_meeting((mem ->> 'Zara Robinson')::uuid, 'one_to_one', (v_today + 8 + time '15:00') at time zone 'Europe/London');
  perform public.hr_add_step((mem ->> 'Zara Robinson')::uuid, 'Two shifts beside the Assistant Restaurant Manager', v_today + 40, null);
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  perform public.hr_meeting_say(w, 'I would like to learn the wine list too.');
  perform public.hr_save_wish((mem ->> 'Zara Robinson')::uuid, (pos ->> 'Assistant Restaurant Manager')::uuid);

  -- 5. A career path, and who could take over
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.hr_save_position(o, (pos ->> 'Waitress')::uuid, '{}', array[(pos ->> 'Assistant Restaurant Manager')::uuid]);
  perform public.hr_save_position(o, (pos ->> 'Assistant Restaurant Manager')::uuid, '{}', array[(pos ->> 'Restaurant Manager')::uuid]);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_save_successor(o, null, (pos ->> 'Restaurant Manager')::uuid, a, (mem ->> 'Ryan Murphy')::uuid, 'Ready in about a year. Has covered two weeks already.');

  -- 6. Pay: rates, bands, payroll numbers and bonuses. Amounts sit above the adult minimum wage of the day.
  select x.adult_pence into strict v_wage from private.minimum_wage_on(null, false, null, v_today + 120) x;
  n := 0;
  for r in select m.id, s.job_title, s.employment_type, m.user_id from public.memberships m join public.staff_profiles s on s.membership_id = m.id
           where m.organisation_id = o and m.status in ('active', 'suspended') and m.deleted_at is null and m.id not in (m_hr, m_login) order by m.status = 'suspended', m.starts_on, m.id loop
    n := n + 1;
    perform public.hr_save_personal(r.id, jsonb_build_object('payroll_id', 'OAK' || lpad(n::text, 3, '0')), null);
    if r.job_title ~ '(Manager|Head Chef|Head Housekeeper)$' and r.job_title !~ '^Assistant' then perform public.pay_set_rate(r.id, 'salary', 3200000 + (n % 5) * 50000, m0, null);
    else perform public.pay_set_rate(r.id, 'hourly', v_wage + 15 + (n % 6) * 12 + case when r.job_title ~ '(Sous|Partie|Supervisor|Head|Assistant)' then 150 else 0 end, m0, null); end if;
  end loop;
  perform public.pay_save_band(o, (pos ->> x.name)::uuid, null, 'hourly', v_wage + x.lo, v_wage + x.hi, m0) from (values ('Room Attendant', 10, 90), ('Waiter', 10, 90), ('Waitress', 10, 90), ('Chef de Partie', 120, 260)) x(name, lo, hi);
  v := public.pay_ask((mem ->> 'Kieran Turner')::uuid, 'bonus', 15000, v_today, 'Covered two nights on reception at short notice');
  perform public.pay_ask((mem ->> 'Grace Thompson')::uuid, 'bonus', 20000, v_today, 'Trained two new chefs');
  perform public.pay_ask((mem ->> 'Adam Baker')::uuid, 'bonus', 25000, v_today, 'Ran the linen count for a month');
  perform set_config('request.jwt.claims', login_claims, true);
  perform public.pay_decide(v, (select q.version from private.pay_requests q where q.id = v), 'approve', null);

  -- 7. Last month's tips of the Brasserie: the same total as its daily closes in Finance
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.pay_save_tip_policy(o, 'How we share tips (example)', null, v_today - 120, v_today - 100, 'Most people wanted the hours to decide. Kitchen and front of house share together.', v_today - 90, v_today + 900);
  select coalesce(nullif(sum(q.pence), 0), 328000) into v_pence from private.fin_day_other q where q.organisation_id = o and q.location_id = b and q.kind = 'tips' and q.day >= m0 and q.day < m1;
  v := public.pay_tips_start(o, b, m0, v_pence);
  select jsonb_agg(jsonb_build_object('membership_id', x.id, 'minutes', x.minutes, 'pence', 0) order by x.id), private.tip_split(v_pence, array_agg(x.minutes::bigint order by x.id)) into strict j, v_split
  from (select m.id, case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60 as minutes
        from public.memberships m join public.employee_assignments e on e.membership_id = m.id and e.location_id = b left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and m.status = 'active' and q.key <> 'general_manager' and m.id not in (select t.membership_id from private.tip_people(o, b, m0) t)) x;
  select jsonb_agg(x.e || jsonb_build_object('pence', v_split[x.i::int]) order by x.i) into strict j from jsonb_array_elements(j) with ordinality x(e, i);
  perform public.pay_tips_save(v, (select t.version from private.tip_periods t where t.id = v), jsonb_build_object('pence', v_pence::text, 'paid_how', 'payroll', 'reason', 'Example hours, typed in from the paper rota',
    'basis', (select private.tip_basis(t) from private.tip_periods t where t.id = v), 'shares', j), true);

  -- 8. Benefits
  for r in select * from (values ('pension', 'Workplace pension', 'Example Pensions (made up)', 'The pension provider and payroll decide who must join.', 'Everybody'),
      ('meals', 'Meals on shift', null, 'One hot meal on every shift of six hours or more.', 'Everybody'), ('discount', 'Half price at the Brasserie', null, 'For you and one guest, Monday to Thursday.', 'After three months')) x(kind, name, provider, about, who) loop
    v := public.hr_save_benefit(o, null, null, jsonb_build_object('kind', r.kind, 'name', r.name, 'provider', r.provider, 'about', r.about, 'who_for', r.who));
    for w in select q.id from public.memberships q where q.id in (m_login, (mem ->> 'Zara Robinson')::uuid, (mem ->> 'George Lewis')::uuid, (mem ->> 'Adam Baker')::uuid, (mem ->> 'Kieran Turner')::uuid) loop
      perform public.hr_set_benefit_member(v, w, jsonb_build_object('state', case when r.kind = 'discount' and w <> m_login then 'offered' else 'joined' end, 'on_date', v_today - 200));
    end loop;
  end loop;

  -- 9. Surveys: one that is finished, with 12 answers, and one that is open
  v := gen_random_uuid();
  perform public.hr_send_survey(o, jsonb_build_object('title', 'How is work going?', 'ends_on', v_today + 14, 'questions',
    '[{"text": "I know what is expected of me", "kind": "choice"}, {"text": "My rota comes early enough", "kind": "choice"}, {"text": "I can speak to my manager", "kind": "choice"}]'::jsonb), v);
  n := 0;
  for r in select m.user_id from private.hr_survey_people(o, null, null) p join public.memberships m on m.id = p.membership_id order by m.id limit 12 loop
    n := n + 1;
    ans := jsonb_build_array(3 + n % 2, 2 + n % 3, 4 - n % 2);
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated')::text, true);
    perform public.hr_survey_answer(v, ans);
  end loop;
  update private.hr_surveys s set sent_on = v_today - 44, ends_on = v_today - 30 where s.id = v;
  perform private.hr_survey_finish(v);
  delete from public.notifications q where q.organisation_id = o and q.kind = 'hr.survey';
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_send_survey(o, jsonb_build_object('title', 'Staff meals', 'location_id', a, 'ends_on', v_today + 14, 'questions',
    '[{"text": "I like the staff meals", "kind": "choice"}, {"text": "There is enough time to eat", "kind": "choice"}]'::jsonb), gen_random_uuid());

  -- 10. Thank-yous, activities and Ask HR
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Staff quiz night', 'on', v_today + 12, 'at', '20:00', 'place', 'Oakmere House bar', 'details', 'Teams of four. Friends welcome.', 'location_id', null), gen_random_uuid());
  perform public.hr_post_activity(o, jsonb_build_object('title', 'Walk by the river', 'on', v_today + 25, 'at', '10:30', 'place', 'Meet at the staff door', 'details', 'About two hours, easy path.', 'location_id', null), gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ryan Murphy', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, (mem ->> 'Zara Robinson')::uuid, 'Thank you for staying late on Saturday.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Amelia Roberts', 'role', 'authenticated')::text, true);
  perform public.hr_send_thanks(o, m_login, 'Thank you for your help with the Christmas menus.', gen_random_uuid());
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Zara Robinson', 'role', 'authenticated')::text, true);
  v := gen_random_uuid();
  perform public.hr_ask(o, 'How many days of holiday can I take over into next year?', v);
  perform set_config('request.jwt.claims', hr_claims, true);
  perform public.hr_question_say(v, 'It is in your contract, under Holiday. Shall we look at it together on Thursday?');
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'George Lewis', 'role', 'authenticated')::text, true);
  perform public.hr_ask(o, 'Where do I send my new address?', gen_random_uuid());

  -- 11. An accident, and one case. The case is about somebody who is not on the team, and only the two people in HR can open it.
  perform set_config('request.jwt.claims', json_build_object('sub', usr ->> 'Ruby Bennett', 'role', 'authenticated')::text, true);
  v := public.hr_report_accident(o, jsonb_build_object('location_id', a, 'severity', 'medium', 'make_safe', 'The floor by the linen lift was wet. It is dry and a sign is up.'),
    jsonb_build_object('happened_on', v_today - 9, 'happened_at', '10:15', 'place', 'Second floor, by the linen lift', 'what_happened', 'Slipped on a wet floor (example).', 'at_work', true,
      'person', jsonb_build_object('user_id', usr ->> 'Adam Baker'), 'person_job', 'Room Attendant', 'injury', 'Bruised wrist', 'injury_kinds', '[]'::jsonb, 'to_hospital', false, 'first_aid', 'Cold pack'));
  perform set_config('request.jwt.claims', hr_claims, true);
  v := public.hr_case_open(o, jsonb_build_object('kind', 'grievance', 'location_id', a, 'about', '[{"name": "Jonah Pike"}]'::jsonb, 'raised_by', '{"name": "Mina Croft"}'::jsonb));
  perform public.hr_case_add_handler(v, v_hr2, 'helps');
  perform public.hr_case_add_note(v, 'Example case with made-up people. Mina says the late shifts were not shared fairly in the summer.');

  -- 12. Hiring: three vacancies (one waits for approval) and 14 applicants
  for r in select * from (values (1, 'Hannah Nowak', 'Waiter', 'Restaurant', 2, '30 hours a week', 'replaces', 'Look after a section, take orders and make guests feel at home.'),
      (2, 'Lewis Davies', 'Room Attendant', 'Housekeeping', 1, '24 hours a week', 'new', 'Clean and prepare bedrooms, and report what needs repair.'),
      (3, 'Jack Fraser', 'Chef de Partie', 'Kitchen', 1, '40 hours a week', 'new', 'Run the larder section.')) x(n, asks, job, dep, places, hours, why, about) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> r.asks, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_ask_vacancy(o, null, null, jsonb_build_object('position_id', pos ->> r.job, 'location_id', a, 'department_id', (select d.id from public.departments d where d.organisation_id = o and d.location_id = a and d.name = r.dep),
      'places', r.places, 'hours', r.hours, 'pay_from_pence', v_wage + 15, 'pay_to_pence', v_wage + 90, 'pay_per', 'hour', 'show_pay', true, 'about', r.about, 'why', r.why, 'note', 'Example vacancy', 'on_page', false,
      'score_questions', '["Has done similar work", "Works well with others"]'::jsonb));
    if r.n < 3 then
      perform set_config('request.jwt.claims', login_claims, true);
      perform public.hr_decide_vacancy(v, (select x.version from private.hr_vacancies x where x.id = v), true, null);
      update private.hr_vacancies x set opened_on = v_today - 24 where x.id = v;
      pos := pos || jsonb_build_object('vacancy ' || r.n, v);
    end if;
  end loop;
  for r in select x.*, row_number() over () as i from (values (1, 'Sam Ashby', 'job_board', 'interview'), (1, 'Nia Forrest', 'told_by_staff', 'offer'), (1, 'Luca Marsh', 'walked_in', 'shortlist'), (1, 'Tess Holloway', 'college', 'shortlist'),
      (1, 'Omar Quill', 'job_board', 'new'), (1, 'Ivy Penrose', 'job_board', 'new'), (1, 'Finn Barlow', 'agency', 'new'), (1, 'Rosa Linden', 'job_board', 'not_this_time'), (1, 'Kit Thornbury', 'other', 'withdrew'),
      (2, 'Maja Winslow', 'told_by_staff', 'interview'), (2, 'Theo Garrick', 'job_board', 'shortlist'), (2, 'Anya Beckett', 'job_board', 'new'), (2, 'Joel Farrow', 'walked_in', 'new'), (2, 'Edie Marlow', 'college', 'not_this_time')) x(vac, name, source, stage) loop
    perform set_config('request.jwt.claims', json_build_object('sub', usr ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v := public.hr_add_applicant((pos ->> ('vacancy ' || r.vac))::uuid, jsonb_build_object('name', r.name, 'email', lower(replace(r.name, ' ', '.')) || '@applicant.example', 'phone', '01632 9602' || lpad(r.i::text, 2, '0'), 'source', r.source));
    if r.stage in ('interview', 'offer') then
      w := public.hr_save_interview(v, null, null, jsonb_build_object('on_date', v_today + case r.stage when 'offer' then -3 else 4 end, 'at_time', '14:30', 'place', 'Oakmere House, front desk',
        'people', jsonb_build_array(mem ->> case r.vac when 1 then 'Hannah Nowak' else 'Lewis Davies' end, mem ->> 'Amelia Roberts')));
    end if;
    if r.stage = 'offer' then
      perform public.hr_give_scores(w, '["Has done similar work", "Works well with others"]', '[{"score": 4}, {"score": 5}]', null);
      perform public.hr_make_offer(v, (select x.version from private.hr_applicants x where x.id = v), v_wage + 40, 'hour', v_today + 21);
    elsif r.stage not in ('new', 'interview') then
      perform public.hr_move_applicant(v, (select x.version from private.hr_applicants x where x.id = v), r.stage, case r.stage when 'not_this_time' then 'Can''t work at weekends' end);
    end if;
    update private.hr_applicants x set applied_on = v_today - (22 - r.i::int) where x.id = v;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$$;
revoke all on function private.demo_hr(uuid, uuid) from public, anon, authenticated;

-- Step 39 of the builder, before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close constant text := E'  perform set_config(''request.jwt.claims'', '''', true);\n  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if (length(v_def) - length(replace(v_def, v_close, ''))) <> length(v_close) then raise exception 'demo builder: the closing sign-out was not found'; end if;
  execute replace(v_def, v_close,
    E'  -- 39. HR & Payroll (29/12/2026). If it fails, the step is skipped with a warning and the\n  -- rest of the rebuild carries on.\n'
    || E'  begin\n    perform private.demo_hr(v_org, v_login);\n  exception when others then\n    raise warning ''demo HR step skipped: %'', sqlerrm;\n  end;\n\n' || v_close);
end;
$$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;
