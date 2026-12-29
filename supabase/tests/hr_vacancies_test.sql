-- Taventra Hub · Vacancies (plan "HR: the 7 pillars", task 15). V4 is in hr_hired_test, V5 and V6 in hr_apply_test.
-- Self-rolling-back. success → "HR VACANCIES TESTS PASSED (5/5)". Development database only.
do $t$
declare
  -- Olga owns A; Adam is an administrator; Gina manages the hotel; Karl runs the kitchen there, Bea the bar; Amelia is HR for everything;
  -- Lena may hire at the inn only; Sam is staff; Zed owns another business.
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_z uuid; loc uuid; loc2 uuid; loc_z uuid; dk uuid; db uuid; jc uuid; jb uuid; r_inn uuid; ms uuid;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; v text; v2 text; q text; r jsonb; pay jsonb; n int; k record; vk uuid; vb uuid; vh uuid; x uuid;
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

  -- V1 a department manager asks only for their own department; everybody else as far as their reach goes
  v := pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay));
  if v like 'ERR%' then raise exception 'HR VACANCIES TEST FAILED: V1 own department %', v; end if;
  vk := v::uuid;
  foreach q in array array[(pay || jsonb_build_object('department_id', db, 'replaces_id', null))::text, (pay || jsonb_build_object('department_id', null))::text,
                           (pay || jsonb_build_object('department_id', null, 'location_id', loc2))::text, (pay || jsonb_build_object('department_id', null, 'location_id', loc_z))::text] loop
    if pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, q)) not like 'ERR P0001 Choose a property%' then raise exception 'HR VACANCIES TEST FAILED: V1 outside % %', q, pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, q)); end if;
  end loop;
  vb := pg_temp.r(ub, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay || jsonb_build_object('department_id', db, 'position_id', jb, 'why', 'new', 'replaces_id', null)))::uuid;
  vh := pg_temp.r(ug, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay || jsonb_build_object('department_id', null, 'why', 'new', 'replaces_id', null)))::uuid;
  for k in select * from (values ('kitchen', uk, array[vk]), ('bar', ub, array[vb]), ('general manager', ug, array[vk, vb, vh]), ('HR', uh, array[vk, vb, vh]), ('inn', ul, '{}'::uuid[])) y(w, u, ids) loop
    r := pg_temp.r(k.u, format('select public.hr_vacancies_list(%L)', org))::jsonb;
    if (select coalesce(array_agg((y ->> 'id')::uuid order by y ->> 'id'), '{}') from jsonb_array_elements(r -> 'vacancies') y) <> (select coalesce(array_agg(i order by i::text), '{}') from unnest(k.ids) i) then
      raise exception 'HR VACANCIES TEST FAILED: V1 list of %: %', k.w, r; end if;
  end loop;
  if pg_temp.r(us, format('select public.hr_vacancies_list(%L)', org)) not like 'ERR 42501%' or pg_temp.r(uk, format('select public.hr_vacancies_list(%L)', org), 'aal1') not like 'ERR 42501%'
     or pg_temp.r(uz, format('select public.hr_vacancies_list(%L)', org)) not like 'ERR 42501%' or pg_temp.r(null, format('select public.hr_vacancies_list(%L)', org)) not like 'ERR 42501%' then
    raise exception 'HR VACANCIES TEST FAILED: V1 staff, one step, other business or visitor'; end if;
  passed := passed + 1;

  -- V2 nobody approves their own request, whatever their role; the asker is told, and the notice says no more than that
  x := pg_temp.r(uo, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  if pg_temp.r(uo, format('select public.hr_decide_vacancy(%L, 1, true)', x)) not like 'ERR 42501%' or pg_temp.r(uk, format('select public.hr_decide_vacancy(%L, 1, true)', vk)) not like 'ERR P0002%'
     or pg_temp.r(ug, format('select public.hr_decide_vacancy(%L, 1, true)', vk)) not like 'ERR P0002%' then raise exception 'HR VACANCIES TEST FAILED: V2 own or without the permission'; end if;
  -- the administrator changes the owner's request: now both had a hand in it
  if pg_temp.r(ua, format('select public.hr_ask_vacancy(%L, %L, 1, %L)', org, x, pay || '{"places": 1}')) like 'ERR%' then raise exception 'HR VACANCIES TEST FAILED: V2 change'; end if;
  if pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, 2, true)', x)) not like 'ERR 42501%' or pg_temp.r(uo, format('select public.hr_decide_vacancy(%L, 2, true)', x)) not like 'ERR 42501%' then
    raise exception 'HR VACANCIES TEST FAILED: V2 both authors'; end if;
  if pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, 1, false, '' '')', vk)) not like 'ERR P0001 Say%' or pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, 9, true)', vk)) not like 'ERR P0001 Somebody else changed%'
     or pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, 1, true)', vk)) <> '' or pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, 1, true)', vk)) not like 'ERR P0001%' then
    raise exception 'HR VACANCIES TEST FAILED: V2 approve'; end if;
  if (select count(*) from public.notifications where recipient_id = uk and kind = 'hr.vacancy_decided' and body is null) <> 1
     or exists (select 1 from public.notifications where organisation_id = org and (title || coalesce(body, '')) ~ 'Chef|Sam|1420|14\.20') then raise exception 'HR VACANCIES TEST FAILED: V2 notices'; end if;
  passed := passed + 1;

  -- V3 more places or more pay needs approval again; new wording does not; without approval in the set-up it opens at once
  r := (select to_jsonb(y) from private.hr_vacancies y where id = vk);
  if r ->> 'state' <> 'open' or r ->> 'opened_on' <> d::text then raise exception 'HR VACANCIES TEST FAILED: V3 open %', r; end if;
  v := pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, %L, 2, %L)', org, vk, pay || '{"about": "New words"}'));
  if v like 'ERR%' or (select state from private.hr_vacancies where id = vk) <> 'open' then raise exception 'HR VACANCIES TEST FAILED: V3 words'; end if;
  if pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, %L, 2, %L)', org, vk, pay)) not like 'ERR P0001 Somebody else changed%' then raise exception 'HR VACANCIES TEST FAILED: V3 old page'; end if;
  n := 3;
  foreach q in array array['{"places": 3}', '{"places": 3, "pay_to_pence": 1700}', format('{"places": 3, "pay_to_pence": 1700, "position_id": "%s"}', jb), '{"places": 3, "pay_from_pence": null, "pay_to_pence": null}'] loop
    v := pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, %L, %s, %L)', org, vk, n, pay || q::jsonb));
    if v like 'ERR%' or (select state from private.hr_vacancies where id = vk) <> 'asked' then raise exception 'HR VACANCIES TEST FAILED: V3 % % %', q, v, (select state from private.hr_vacancies where id = vk); end if;
    if pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, %s, true)', vk, n + 1)) <> '' then raise exception 'HR VACANCIES TEST FAILED: V3 approve again'; end if;
    n := n + 2;
  end loop;
  update private.hr_settings set vacancy_approval = false where organisation_id = org;
  x := pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  if (select state from private.hr_vacancies where id = x) <> 'open' then raise exception 'HR VACANCIES TEST FAILED: V3 no approval wanted'; end if;
  update private.hr_settings set vacancy_approval = true where organisation_id = org;
  passed := passed + 1;

  -- V7 one answer for a vacancy of somebody else, of another business and for none; the part off closes everything
  foreach q in array array['hr_ask_vacancy(%2$L, %1$L, 1, ''{}'')', 'hr_decide_vacancy(%1$L, 1, true)', 'hr_vacancy_switch(%1$L, 1, ''close'')'] loop
    foreach v2 in array array[uz::text, ub::text, ul::text] loop
      v := pg_temp.r(v2::uuid, 'select public.' || format(q, vk, case when v2 = uz::text then org_z else org end));
      if v <> pg_temp.r(v2::uuid, 'select public.' || format(q, gen_random_uuid(), case when v2 = uz::text then org_z else org end)) or v not like 'ERR P000%' then raise exception 'HR VACANCIES TEST FAILED: V7 % %', q, v; end if;
    end loop;
  end loop;
  update private.hr_settings set parts_on = '{}' where organisation_id = org;
  if pg_temp.r(uo, format('select public.hr_vacancies_list(%L)', org)) <> '{"on": false}' or pg_temp.r(uo, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay)) not like 'ERR P0001 Hiring%'
     or pg_temp.r(uo, format('select public.hr_vacancy_switch(%L, 1, ''close'')', vk)) not like 'ERR P0002%' then raise exception 'HR VACANCIES TEST FAILED: V7 part off'; end if;
  update private.hr_settings set parts_on = '{applicants}' where organisation_id = org;
  passed := passed + 1;

  -- V8 the log has who and which, never words or pay; no direct access to the table
  if exists (select 1 from private.hr_access_log where organisation_id = org and detail::text ~ 'Run a|1420|1650|Sam') or not exists (select 1 from private.hr_access_log where organisation_id = org and action = 'decide_vacancy') then
    raise exception 'HR VACANCIES TEST FAILED: V8 log'; end if;
  if pg_temp.r(uo, 'select count(*) from private.hr_vacancies') not like 'ERR 42501%' then raise exception 'HR VACANCIES TEST FAILED: V8 table'; end if;
  passed := passed + 1;
  raise exception 'HR VACANCIES TESTS PASSED (%/5)', passed;
end;
$t$;
