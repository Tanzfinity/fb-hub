-- Taventra Hub · Applicants, interviews, scores and offers (plan "HR: the 7 pillars", task 17).
-- Self-rolling-back. success → "HR APPLICANTS TESTS PASSED (9/9)". Development database only.
do $t$
declare
  -- Olga owns A; Adam is an administrator; Gina manages the hotel; Karl runs the kitchen there, Bea the bar; Amelia is HR for everything;
  -- Lena may hire at the inn only; Sam is staff; Zed owns another business.
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_z uuid; loc uuid; loc2 uuid; loc_z uuid; dk uuid; db uuid; jc uuid; jb uuid; r_inn uuid; ms uuid;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; v text; v2 text; q text; r jsonb; pay jsonb; n int; k record; vk uuid; vb uuid; vh uuid; x uuid; a1 uuid; a2 uuid; a3 uuid; i1 uuid; mg uuid; mk uuid; qs text; tok text;
begin
  execute $f$create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', case when p_user is null then '{"role": "anon"}' else json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text end, true);
      perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'hv-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, ug, uk, ub, uh, ul, us, uz, un]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into public.profiles (id) select u from unnest(array[uo, ua, ug, uk, ub, uh, ul, us, uz]) u on conflict do nothing;
  update public.profiles p set full_name = y.n from (values (uo, 'Olga Owner'), (ua, 'Adam Admin'), (ug, 'Gina General'), (uk, 'Karl Kitchen'), (ub, 'Bea Bar'), (uh, 'Amelia Hart'),
    (ul, 'Lena Limited'), (us, 'Sam Staff'), (uz, 'Zed Other')) y(u, n) where p.id = y.u;
  org := pg_temp.r(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'HV A', 'hv-a-' || sfx))::uuid;
  org_z := pg_temp.r(uz, format('select id from public.create_organisation(%L, %L, ''{pub}'', ''Pub Z'')', 'HV Z', 'hv-z-' || sfx))::uuid;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_z]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org, org_z]) o cross join unnest(array['staff', 'rota', 'hr_pay']) with ordinality m(m, i) order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_z from public.locations where organisation_id = org_z;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name) values (org, loc, 'Hiring kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name) values (org, loc, 'Hiring bar') returning id into db;
  insert into public.job_positions (organisation_id, name) values (org, 'Chef de partie HV') returning id into jc;
  insert into public.job_positions (organisation_id, name) values (org, 'Bar supervisor HV') returning id into jb;
  insert into public.roles (organisation_id, key, name) values (org, 'inn_hire', 'Inn hiring') returning id into r_inn;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_inn, p from unnest(array['hr.hire', 'hr.approve', 'people.view', 'departments.access_all']) p;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, y.u, ro.id from (values (ua, 'admin'), (ug, 'general_manager'), (uk, 'head_chef'), (ub, 'department_manager'), (uh, 'hr_payroll'), (ul, 'inn_hire'), (us, 'team_member')) y(u, k)
  join public.roles ro on ro.organisation_id = org and ro.key = y.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, case when m.user_id = ul then loc2 else loc end, case m.user_id when uk then dk when ub then db when us then dk end
  from public.memberships m where m.organisation_id = org and m.user_id in (ug, uk, ub, ul, us);
  select id into ms from public.memberships where organisation_id = org and user_id = us;
  v := pg_temp.r(uh, format('select public.hr_save_setup(%L, 0, %L)', org, jsonb_build_object('dpia', jsonb_build_object('applicants', d), 'parts', '{"applicants": true}'::jsonb)));
  if v like 'ERR%' then raise exception 'HIRING TESTS: set-up %', v; end if;
  pay := jsonb_build_object('position_id', jc, 'location_id', loc, 'department_id', dk, 'places', 2, 'hours', '40 hours', 'pay_from_pence', 1420, 'pay_to_pence', 1650, 'pay_per', 'hour', 'show_pay', false,
    'about', 'Run a section', 'why', 'replaces', 'replaces_id', ms, 'note', 'Busy spring', 'score_questions', '["Runs a section", "Works well with others"]'::jsonb, 'on_page', true);
  update private.hr_settings set vacancy_approval = false where organisation_id = org;
  vk := pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  vb := pg_temp.r(ub, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay || jsonb_build_object('department_id', db, 'position_id', jb, 'why', 'new', 'replaces_id', null)))::uuid;
  update private.hr_settings set vacancy_approval = true where organisation_id = org;
  a1 := pg_temp.r(uk, format('select public.hr_add_applicant(%L, %L)', vk, '{"name": "Sam Okoro", "email": "sam.o@example.test", "source": "walked_in"}'))::uuid;
  a2 := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, '{"name": "Ella Finch", "phone": "01632 960112", "source": "college", "source_name": "City College"}'))::uuid;
  a3 := pg_temp.r(ub, format('select public.hr_add_applicant(%L, %L)', vb, '{"name": "Marcus Dean", "phone": "01632 960113", "source": "agency"}'))::uuid;
  select id into mg from public.memberships where organisation_id = org and user_id = ug;
  select id into mk from public.memberships where organisation_id = org and user_id = uk;

  -- H1 hiring people see the applicants of their own property and department only; one answer for the rest
  for k in select * from (values ('kitchen', uk, array[a1, a2]), ('bar', ub, array[a3]), ('general manager', ug, array[a1, a2, a3]), ('HR', uh, array[a1, a2, a3]), ('inn', ul, '{}'::uuid[])) y(w, u, ids) loop
    r := pg_temp.r(k.u, format('select public.hr_applicants_board(%L)', org))::jsonb;
    if (select coalesce(array_agg((y ->> 'id')::uuid order by y ->> 'id'), '{}') from jsonb_array_elements(r -> 'applicants') y) <> (select coalesce(array_agg(i order by i::text), '{}') from unnest(k.ids) i) then
      raise exception 'HR APPLICANTS TEST FAILED: H1 board of %: %', k.w, r; end if;
  end loop;
  if pg_temp.r(us, format('select public.hr_applicants_board(%L)', org)) not like 'ERR 42501%' or pg_temp.r(uk, format('select public.hr_applicants_board(%L)', org), 'aal1') not like 'ERR 42501%' or pg_temp.r(uz, format('select public.hr_applicants_board(%L)', org)) not like 'ERR 42501%' then
    raise exception 'HR APPLICANTS TEST FAILED: H1 staff, one step or other business'; end if;
  foreach q in array array['hr_applicant(%L)', 'hr_move_applicant(%L, 1, ''shortlist'')', 'hr_note_applicant(%L, ''x'')', 'hr_save_interview(%L, null, null, ''{}'')', 'hr_make_offer(%L, 1, 1400, ''hour'', current_date)',
      'hr_applicant_works_here(%L, null, true)', 'hr_hold_applicant(%L, ''claim'')', 'hr_delete_applicant(%L)', 'hr_open_applicant_file(%L)', 'hr_my_interview(%L)', 'hr_give_scores(%L, ''[]'', ''[]'')', 'hr_add_applicant(%L, ''{}'')'] loop
    foreach v2 in array array[uz, ub, ul, us]::text[] loop
      x := case when q like 'hr_add%' then vk else a1 end;
      v := pg_temp.r(v2::uuid, 'select public.' || format(q, x));
      if v <> 'ERR P0002 Not found.' or v <> pg_temp.r(v2::uuid, 'select public.' || format(q, gen_random_uuid())) then raise exception 'HR APPLICANTS TEST FAILED: H1 % %', q, v; end if;
    end loop;
    if pg_temp.r(null, 'select public.' || format(q, a1)) not like 'ERR 42501%' then raise exception 'HR APPLICANTS TEST FAILED: H1 visitor %', q; end if;
  end loop;
  passed := passed + 1;

  -- H2 the other sheets only after one's own; whoever hires without interviewing sees them when all are in; nobody is added after that
  v := pg_temp.r(uk, format('select public.hr_save_interview(%L, null, null, %L)', a1, jsonb_build_object('on_date', d, 'at_time', '14:00', 'place', 'Reception', 'people', jsonb_build_array(mk, ms))));
  if v like 'ERR%' then raise exception 'HR APPLICANTS TEST FAILED: H2 plan %', v; end if;
  i1 := v::uuid;
  if (select stage from private.hr_applicants where id = a1) <> 'interview' or (select count(*) from public.notifications where recipient_id = us and kind = 'hr.interview_asked' and body is null and title !~ 'Okoro') <> 1
     or exists (select 1 from public.notifications where recipient_id = uk and kind = 'hr.interview_asked') then raise exception 'HR APPLICANTS TEST FAILED: H2 stage or notice'; end if;
  qs := '["Runs a section", "Works well with others"]';
  v := pg_temp.r(us, format('select public.hr_give_scores(%L, %L, %L, %L)', i1, qs, '[{"score": 5, "note": "Purple note"}, {"score": 4}]', 'Good talk'));
  if v <> '' then raise exception 'HR APPLICANTS TEST FAILED: H2 give %', v; end if;
  if pg_temp.r(uk, format('select public.hr_applicant(%L)', a1)) ~ 'Purple note|Good talk' or pg_temp.r(ug, format('select public.hr_applicant(%L)', a1)) ~ 'Purple note|Good talk' then raise exception 'HR APPLICANTS TEST FAILED: H2 seen too early'; end if;
  if pg_temp.r(us, format('select public.hr_give_scores(%L, %L, %L)', i1, qs, '[{"score": 1}, {"score": 1}]')) not like 'ERR P0001 You gave%' or pg_temp.r(uk, format('select public.hr_give_scores(%L, %L, %L)', i1, qs, '[{"score": 6}, {"score": 1}]')) not like 'ERR P0001 Give 1 to 5%'
     or pg_temp.r(uk, format('select public.hr_give_scores(%L, %L, %L)', i1, '["Old"]', '[{"score": 5}]')) not like 'ERR P0001 What to look%' then raise exception 'HR APPLICANTS TEST FAILED: H2 twice or wrong'; end if;
  if pg_temp.r(uk, format('select public.hr_save_interview(%L, %L, 1, %L)', a1, i1, jsonb_build_object('on_date', d, 'at_time', '14:00', 'people', jsonb_build_array(mk, ms, mg)))) not like 'ERR P0001 Scores are given%'
     or pg_temp.r(uk, format('select public.hr_save_interview(%L, %L, 1, %L)', a1, i1, jsonb_build_object('on_date', d, 'at_time', '14:00', 'people', jsonb_build_array(mk)))) not like 'ERR P0001 Somebody who gave%'
     or pg_temp.r(uk, format('select public.hr_save_interview(%L, %L, 1, ''{"cancel": true}'')', a1, i1)) not like 'ERR P0001 Scores%' then raise exception 'HR APPLICANTS TEST FAILED: H2 changed afterwards'; end if;
  v := pg_temp.r(uk, format('select public.hr_give_scores(%L, %L, %L)', i1, qs, '[{"score": 3}, {"score": null}]'));
  if v <> '' or pg_temp.r(uk, format('select public.hr_applicant(%L)', a1)) !~ 'Purple note' or pg_temp.r(ug, format('select public.hr_applicant(%L)', a1)) !~ 'Purple note' or pg_temp.r(us, format('select public.hr_my_interview(%L)', i1)) !~ '"score": 3' then raise exception 'HR APPLICANTS TEST FAILED: H2 after all are in %', v; end if;
  passed := passed + 1;

  -- H3 no total, average, percentage or place in any answer or function; the order is the order of applying whatever the scores are
  if exists (select 1 from pg_proc p where p.proname ~ '^(hr_|rls_applicant)' and p.prosrc ~ 'hr_scores' and p.prosrc ~* '(avg|sum|rank|max|min)\s*\(') then raise exception 'HR APPLICANTS TEST FAILED: H3 a function adds up scores'; end if;
  foreach v in array array[pg_temp.r(uk, format('select public.hr_applicant(%L)', a1)), pg_temp.r(uk, format('select public.hr_applicants_board(%L)', org)), pg_temp.r(us, format('select public.hr_my_interview(%L)', i1)), pg_temp.r(uk, format('select public.hr_hiring_results(%L)', org))] loop
    if v like 'ERR%' or v ~* '"(total|average|avg|rank|best|percent|points|recommend[a-z]*|match|sum)"' then raise exception 'HR APPLICANTS TEST FAILED: H3 %', v; end if;
  end loop;
  if pg_temp.r(uk, format('select public.hr_applicants_board(%L)', org)) ~ 'score' or pg_temp.r(uk, format('select public.hr_applicants_board(%L) #>> ''{applicants,0,applied_on}''', org)) <> d::text then raise exception 'HR APPLICANTS TEST FAILED: H3 board'; end if;
  passed := passed + 1;

  -- H4 an interviewer without hr.hire: that applicant's answers, no contact details, notes or file; two steps; nothing after the decision
  update private.hr_applications set answers = '[{"q": "Similar work?", "a": "Two years"}]' where applicant_id = a1;
  v := pg_temp.r(us, format('select public.hr_my_interview(%L)', i1));
  if v !~ 'Two years' or v ~ 'sam\.o@|960111|"steps"|"email"|"reason"' then raise exception 'HR APPLICANTS TEST FAILED: H4 %', v; end if;
  if pg_temp.r(us, format('select public.hr_my_interviews(%L)', org)) !~ 'Sam Okoro' or pg_temp.r(us, format('select public.hr_my_interviews(%L)', org), 'aal1') ~ 'Okoro' or pg_temp.r(us, format('select public.hr_my_interview(%L)', i1), 'aal1') not like 'ERR P0002%'
     or pg_temp.r(us, format('select public.hr_applicant(%L)', a1)) not like 'ERR P0002%' then raise exception 'HR APPLICANTS TEST FAILED: H4 lists'; end if;
  passed := passed + 1;

  -- H5 "Not this time" needs a short reason, and only the people who hire read it: not the applicant's link
  tok := repeat('b', 43); update private.hr_applications set token_hash = encode(extensions.digest(tok, 'sha256'), 'hex') where applicant_id = a1;
  n := (select version from private.hr_applicants where id = a1);
  if pg_temp.r(uk, format('select public.hr_move_applicant(%L, %s, ''not_this_time'', '' '')', a1, n)) not like 'ERR P0001 Give a short reason%' or pg_temp.r(uk, format('select public.hr_move_applicant(%L, %s, ''hired'')', a1, n)) not like 'ERR P0001%'
     or pg_temp.r(uk, format('select public.hr_move_applicant(%L, %s, ''offer'')', a1, n)) not like 'ERR P0001 Write%' or pg_temp.r(uk, format('select public.hr_move_applicant(%L, %s, ''new'')', a1, n - 1)) not like 'ERR P0001 Somebody else%' then raise exception 'HR APPLICANTS TEST FAILED: H5 moves'; end if;
  v := pg_temp.r(uk, format('select public.hr_move_applicant(%L, %s, ''not_this_time'', ''Green reason'')', a1, n));
  if v <> '' or pg_temp.r(ug, format('select public.hr_applicant(%L)', a1)) !~ 'Green reason' then raise exception 'HR APPLICANTS TEST FAILED: H5 reason %', v; end if;
  v := pg_temp.r(null, format('select public.job_public_status(%L)', tok));
  if v !~ '"not_this_time"' or v ~ 'Green|Purple|score' then raise exception 'HR APPLICANTS TEST FAILED: H5 the link %', v; end if;
  if pg_temp.r(us, format('select public.hr_my_interview(%L)', i1)) not like 'ERR P0002%' or pg_temp.r(us, format('select public.hr_my_interviews(%L)', org)) <> '[]' then raise exception 'HR APPLICANTS TEST FAILED: H4 after the decision'; end if;
  if exists (select 1 from private.hr_access_log where organisation_id = org and detail::text ~ 'Green|Okoro|Purple') then raise exception 'HR APPLICANTS TEST FAILED: H5 log'; end if;
  passed := passed + 1;

  -- H6 deleted with file, scores and steps after the months; the numbers stay, without a name
  select id into x from private.hr_applications where applicant_id = a1;
  update private.hr_applications set file_path = org || '/' || a1 || '/' || x || '.pdf', file_stored = true where id = x;
  if private.hr_applicant_until((select y from private.hr_applicants y where id = a1)) <> (d + interval '7 months')::date then raise exception 'HR APPLICANTS TEST FAILED: H6 date'; end if;
  if private.hr_purge_applicants((d + interval '7 months')::date, 100) <> 0 then raise exception 'HR APPLICANTS TEST FAILED: H6 too early'; end if;
  v := pg_temp.r(uh, format('select public.hr_hold_applicant(%L, ''A claim'')', a1));
  if v <> '' or private.hr_purge_applicants((d + interval '8 months')::date, 100) <> 0 or pg_temp.r(uh, format('select public.hr_delete_applicant(%L)', a1)) not like 'ERR P0001 These records%' or pg_temp.r(ug, format('select public.hr_hold_applicant(%L, '''')', a1)) not like 'ERR 42501%' then
    raise exception 'HR APPLICANTS TEST FAILED: H6 hold %', v; end if;
  v := pg_temp.r(uh, format('select public.hr_hold_applicant(%L, '''')', a1));
  if private.hr_purge_applicants((d + interval '8 months')::date, 100) <> 1 then raise exception 'HR APPLICANTS TEST FAILED: H6 not deleted'; end if;
  if exists (select 1 from private.hr_applications where applicant_id = a1) or exists (select 1 from private.hr_applicant_steps where applicant_id = a1) or exists (select 1 from private.hr_scores where interview_id = i1)
     or not exists (select 1 from public.storage_purge_due(1000) where path = org || '/' || a1 || '/' || x || '.pdf') or (select to_jsonb(c) from private.hr_applicant_counts c where vacancy_id = vk) <> jsonb_build_object('vacancy_id', vk, 'organisation_id', org, 'source', 'walked_in', 'applicants', 1, 'hired', 0) then
    raise exception 'HR APPLICANTS TEST FAILED: H6 something left'; end if;
  r := pg_temp.r(ug, format('select public.hr_hiring_results(%L)', org))::jsonb;
  if (select sum((y ->> 'applicants')::int) from jsonb_array_elements(r -> 'sources') y) <> 3 then raise exception 'HR APPLICANTS TEST FAILED: H6 numbers %', r; end if;
  if pg_temp.r(ug, format('select public.hr_delete_applicant(%L)', a3)) not like 'ERR 42501%' or pg_temp.r(uh, format('select public.hr_delete_applicant(%L)', a3)) <> '' then raise exception 'HR APPLICANTS TEST FAILED: H6 on request'; end if;
  passed := passed + 1;

  -- H7 a shorter time counts for people already in, a longer one doesn't; H8 "keep me in mind" is theirs, with its own end
  update private.hr_applicants set stage = 'not_this_time', decided_on = d where id = a2;
  insert into private.hr_retention (organisation_id, kind, months) values (org, 'applicants', 3);
  if private.hr_applicant_until((select y from private.hr_applicants y where id = a2)) <> (d + interval '3 months')::date then raise exception 'HR APPLICANTS TEST FAILED: H7 shorter'; end if;
  update private.hr_retention set months = 24 where organisation_id = org;
  if private.hr_applicant_until((select y from private.hr_applicants y where id = a2)) <> (d + interval '7 months')::date then raise exception 'HR APPLICANTS TEST FAILED: H7 longer'; end if;
  update private.hr_applications set token_hash = encode(extensions.digest(tok, 'sha256'), 'hex') where applicant_id = a2;
  perform pg_temp.r(null, format('select public.job_public_status(%L, ''keep'')', tok));
  if private.hr_applicant_until((select y from private.hr_applicants y where id = a2)) <> (d + interval '12 months')::date then raise exception 'HR APPLICANTS TEST FAILED: H8 keep'; end if;
  perform pg_temp.r(null, format('select public.job_public_status(%L, ''forget'')', tok));
  if private.hr_applicant_until((select y from private.hr_applicants y where id = a2)) <> (d + interval '7 months')::date then raise exception 'HR APPLICANTS TEST FAILED: H8 forget'; end if;
  passed := passed + 1;

  -- H9 somebody who applied can't open that vacancy's hiring; another one can say it is somebody else; the last one who can hire isn't shut out
  v := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Karl Kitchen', 'email', (select upper(email) from auth.users where id = uk), 'source', 'job_page')));
  if v like 'ERR%' then raise exception 'HR APPLICANTS TEST FAILED: H9 add %', v; end if;
  a1 := v::uuid;
  if pg_temp.r(uk, format('select public.hr_applicant(%L)', a1)) <> 'ERR P0002 Not found.' or pg_temp.r(uk, format('select public.hr_applicant(%L)', a2)) <> 'ERR P0002 Not found.' or pg_temp.r(uk, format('select public.hr_vacancy_switch(%L, 1, ''close'')', vk)) <> 'ERR P0002 Not found.'
     or pg_temp.r(uk, format('select public.hr_applicants_board(%L) ->> ''applicants''', org)) <> '[]' then raise exception 'HR APPLICANTS TEST FAILED: H9 the applicant sees the hiring'; end if;
  if pg_temp.r(ug, format('select public.hr_applicant(%L) #>> ''{maybe,0,id}''', a1)) <> mk::text then raise exception 'HR APPLICANTS TEST FAILED: H9 not said'; end if;
  if pg_temp.r(ug, format('select public.hr_save_interview(%L, null, null, %L)', a1, jsonb_build_object('on_date', d, 'at_time', '15:00', 'people', jsonb_build_array(mk)))) not like 'ERR P0001 Choose people%' then raise exception 'HR APPLICANTS TEST FAILED: H9 interviews themselves'; end if;
  v := pg_temp.r(ug, format('select public.hr_applicant_works_here(%L, %L, false)', a1, mk));
  if v <> '' or pg_temp.r(uk, format('select public.hr_applicant(%L)', a2)) like 'ERR%' then raise exception 'HR APPLICANTS TEST FAILED: H9 somebody else %', v; end if;
  v := pg_temp.r(ug, format('select public.hr_applicant_works_here(%L, %L, true)', a1, mk));
  if pg_temp.r(uk, format('select public.hr_applicant(%L)', a2)) not like 'ERR P0002%' then raise exception 'HR APPLICANTS TEST FAILED: H9 marked'; end if;
  insert into private.hr_applications (organisation_id, applicant_id, first, by_hand, name, email) select org, a1, false, true, 'x', lower(u.email) from auth.users u where u.id in (uo, ua, ug, uh);
  if pg_temp.r(uo, format('select public.hr_applicant(%L)', a2)) like 'ERR%' then raise exception 'HR APPLICANTS TEST FAILED: H9 everybody shut out'; end if;
  passed := passed + 1;

  -- H10 a file is read only by somebody who hires there and just opened it, and that is written down
  select id into x from private.hr_applications where applicant_id = a2 limit 1;
  update private.hr_applications set file_path = org || '/' || a2 || '/' || x || '.pdf', file_stored = true where id = x;
  insert into storage.objects (bucket_id, name) values ('applicant-files', org || '/' || a2 || '/' || x || '.pdf');
  q := 'select count(*) from storage.objects where bucket_id = ''applicant-files''';
  if pg_temp.r(ug, q) <> '0' then raise exception 'HR APPLICANTS TEST FAILED: H10 before opening'; end if;
  v := pg_temp.r(ug, format('select public.hr_open_applicant_file(%L)', x));
  if v <> org || '/' || a2 || '/' || x || '.pdf' or pg_temp.r(ug, q) <> '1' or pg_temp.r(uh, q) <> '0' or pg_temp.r(ug, q, 'aal1') <> '0' or pg_temp.r(us, q) <> '0' or pg_temp.r(null, q) not in ('0', 'ERR 42501 permission denied for table objects') then raise exception 'HR APPLICANTS TEST FAILED: H10 %', v; end if;
  update private.hr_access_log set created_at = now() - interval '3 minutes' where actor_id = ug;
  if pg_temp.r(ug, q) <> '0' then raise exception 'HR APPLICANTS TEST FAILED: H10 afterwards'; end if;
  passed := passed + 1;
  raise exception 'HR APPLICANTS TESTS PASSED (%/9)', passed;
end;
$t$;
