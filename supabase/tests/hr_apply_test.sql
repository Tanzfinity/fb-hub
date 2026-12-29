-- Taventra Hub · The public job page and applying (plan "HR: the 7 pillars", task 16; V5 and V6 of task 15).
-- Self-rolling-back. success → "HR APPLY TESTS PASSED (11/11)". Development database only.
do $t$
declare
  -- Olga owns A; Adam is an administrator; Gina manages the hotel; Karl runs the kitchen there, Bea the bar; Amelia is HR for everything;
  -- Lena may hire at the inn only; Sam is staff; Zed owns another business.
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_z uuid; loc uuid; loc2 uuid; loc_z uuid; dk uuid; db uuid; jc uuid; jb uuid; r_inn uuid; ms uuid;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; v text; v2 text; q text; r jsonb; pay jsonb; n int; k record; vk uuid; vb uuid; vh uuid; x uuid; slug text; page text; t1 text; t2 text; tick text;
  app jsonb := '{"name": "Sam Okoro", "email": "Sam@example.test", "phone": "01632 960111", "right_to_work": true, "start_on": "", "answers": ["First answer"], "questions": ["What similar work have you done?"], "months": 7, "source": "job_page", "source_name": "", "keep": false, "file": true}';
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
  -- A visitor's sending, with a form check from a minute ago that is solved here.
  execute $f$create function pg_temp.apply(p_slug text, p_vacancy uuid, p jsonb, p_ch text default null) returns text language plpgsql as $b$
    declare ch text := coalesce(p_ch, 'v1.' || extract(epoch from now() - interval '1 minute')::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex')); s int := 0; bits int := private.access_challenge_bits() + 1;
    begin
      while not private.access_challenge_solved(ch, s::text, bits) loop s := s + 1; end loop;
      return pg_temp.r(null, format('select public.job_public_apply(%L, %L, %L, %L, %L, %L)', p_slug, p_vacancy, p, ch, private.access_challenge_sign(ch), s));
    end $b$ $f$;
  create or replace function private.access_challenge_bits() returns integer language sql immutable set search_path = '' as 'select 4';
  update private.hr_settings set vacancy_approval = false where organisation_id = org;
  vk := pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  vb := pg_temp.r(ub, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay || jsonb_build_object('department_id', db, 'position_id', jb, 'why', 'new', 'replaces_id', null, 'show_pay', true)))::uuid;
  update private.hr_settings set vacancy_approval = true where organisation_id = org;
  slug := 'hv-' || sfx;
  -- J1 off, unknown, a real business before Taventra opens job pages, part off, module off, suspended: one answer
  page := format('select coalesce(public.job_public_page(%L)::text, ''none'')', slug);
  r := '{"on": true, "text": "Come and work with us", "questions": ["What similar work have you done?"], "phone": "01632 960199", "privacy_url": "https://hotel.example/privacy", "daily_limit": 40}'::jsonb || jsonb_build_object('slug', slug);
  if pg_temp.r(ug, format('select public.hr_save_job_page(%L, 1, %L)', org, r)) not like 'ERR 42501%' or pg_temp.r(uh, format('select public.hr_save_job_page(%L, 1, %L)', org, r - 'privacy_url')) not like 'ERR P0001 Give the address of your privacy%'
     or pg_temp.r(uh, format('select public.hr_save_job_page(%L, 1, %L)', org, r || '{"privacy_url": "javascript:alert(1)"}')) not like 'ERR P0001%' then raise exception 'HR APPLY TEST FAILED: J1 who and what'; end if;
  v := pg_temp.r(uh, format('select public.hr_save_job_page(%L, 1, %L)', org, r));
  if v like 'ERR%' then raise exception 'HR APPLY TEST FAILED: J1 save %', v; end if;
  if pg_temp.r(null, page) <> 'none' or pg_temp.r(null, 'select coalesce(public.job_public_page(''no-such-page'')::text, ''none'')') <> 'none' then raise exception 'HR APPLY TEST FAILED: J1 real business before opening'; end if;
  if pg_temp.apply(slug, vk, app) <> pg_temp.apply('no-such-page', vk, app) or pg_temp.apply(slug, vk, app) not like 'ERR JB404%' then raise exception 'HR APPLY TEST FAILED: J1 apply before opening %', pg_temp.apply(slug, vk, app); end if;
  insert into private.app_settings (key, value) values ('jobs_public', 'on');
  if pg_temp.r(null, page) not like '%Come and work%' then raise exception 'HR APPLY TEST FAILED: J1 open'; end if;
  foreach q in array array['update private.hr_settings set job_page = job_page || ''{"on": false}'' where organisation_id = %1$L', 'update private.hr_settings set parts_on = ''{}'' where organisation_id = %1$L',
      'update private.hr_settings set dpia = ''{}'', parts_on = ''{}'' where organisation_id = %1$L', 'update public.organisation_modules set disabled_at = now() where organisation_id = %1$L and module_key = ''hr_pay''',
      'update public.organisations set suspended_at = now() where id = %1$L', 'update public.organisations set archived_at = now() where id = %1$L'] loop
    begin
      execute format(q, org);
      v := pg_temp.r(null, page) || pg_temp.apply(slug, vk, app);
      raise exception 'undo' using errcode = 'UU001';
    exception when sqlstate 'UU001' then null; end;
    if v not like 'noneERR JB404%' then raise exception 'HR APPLY TEST FAILED: J1 % gave %', q, v; end if;
  end loop;
  if pg_temp.r(uz, format('select public.hr_save_setup(%L, 0, %L)', org_z, jsonb_build_object('dpia', jsonb_build_object('applicants', d), 'parts', '{"applicants": true}'::jsonb))) like 'ERR%'
     or pg_temp.r(uz, format('select public.hr_save_job_page(%L, 1, %L)', org_z, r)) not like 'ERR P0001 That name is taken%' then raise exception 'HR APPLY TEST FAILED: J1 somebody else''s name'; end if;
  perform pg_temp.r(uh, format('select public.hr_save_job_page(%L, 2, %L)', org, r || jsonb_build_object('slug', 'new-' || slug)));
  if pg_temp.r(null, page) <> 'none' or pg_temp.r(uz, format('select public.hr_save_job_page(%L, 1, %L)', org_z, r)) not like 'ERR P0001 That name is taken%' then raise exception 'HR APPLY TEST FAILED: J1 an old name was given away'; end if;
  perform pg_temp.r(uh, format('select public.hr_save_job_page(%L, 3, %L)', org, r));
  perform pg_temp.r(uz, format('select public.hr_save_job_page(%L, 1, %L)', org_z, r || jsonb_build_object('slug', 'z-' || slug)));
  passed := passed + 1;

  -- J2 a vacancy that isn't open, is hidden, or belongs to another business
  foreach q in array array['state = ''asked''', 'state = ''closed'', ended_on = current_date', 'state = ''filled'', ended_on = current_date', 'on_page = false'] loop
    begin
      execute format('update private.hr_vacancies set %s where id = %L', q, vk);
      v := pg_temp.apply(slug, vk, app) || pg_temp.r(null, page);
      raise exception 'undo' using errcode = 'UU001';
    exception when sqlstate 'UU001' then null; end;
    if v not like 'ERR JB404%' or v like '%Chef%' then raise exception 'HR APPLY TEST FAILED: J2 % %', q, v; end if;
  end loop;
  if pg_temp.apply('z-' || slug, vk, app) <> pg_temp.apply('z-' || slug, gen_random_uuid(), app) or pg_temp.apply('z-' || slug, vk, app) not like 'ERR JB404%' then raise exception 'HR APPLY TEST FAILED: J2 another business''s vacancy'; end if;
  passed := passed + 1;

  -- J3 each form check works once, also when the sending was refused; wrong, old and too new ones don't work
  v2 := 'v1.' || extract(epoch from now() - interval '1 minute')::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex');
  v := pg_temp.apply(slug, vk, app, v2);
  if v like 'ERR%' or pg_temp.apply(slug, vk, app || '{"name": "Somebody Else"}', v2) not like 'ERR 22023 The form check%' then raise exception 'HR APPLY TEST FAILED: J3 replay %', v; end if;
  t1 := v::jsonb ->> 'token'; tick := v::jsonb ->> 'ticket';
  if pg_temp.apply(slug, vk, app, 'v1.' || extract(epoch from now() - interval '3 hours')::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex')) not like 'ERR 22023 The form check%'
     or pg_temp.apply(slug, vk, app, 'v1.' || extract(epoch from now())::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex')) not like 'ERR 22023 The form check%'
     or pg_temp.r(null, format('select public.job_public_apply(%L, %L, %L, ''v1.1.x'', ''y'', ''1'')', slug, vk, app)) not like 'ERR 22023 The form check%' then raise exception 'HR APPLY TEST FAILED: J3 bad check'; end if;
  passed := passed + 1;

  -- J4 the same person twice is one applicant with the later answers; the earlier ones stay; another name with the same email is somebody else
  v := pg_temp.apply(slug, vk, app || '{"name": "sam  OKORO", "phone": "+44 1632 960111", "answers": ["Second answer"], "file": false}');
  t2 := v::jsonb ->> 'token';
  if v like '%error%' or (select count(*) from private.hr_applicants where vacancy_id = vk) <> 1 or (select count(*) from private.hr_applications y join private.hr_applicants a on a.id = y.applicant_id where a.vacancy_id = vk) <> 2
     or (select string_agg(y.answers -> 0 ->> 'a', '|' order by y.sent_at) from private.hr_applications y) <> 'First answer|Second answer' then raise exception 'HR APPLY TEST FAILED: J4 twice %', v; end if;
  v := pg_temp.apply(slug, vk, app || '{"name": "Ella Finch", "email": "ella@example.test", "phone": ""}');
  if v like '%rror"%' or (select count(*) from private.hr_applicants where vacancy_id = vk) <> 2 then raise exception 'HR APPLY TEST FAILED: J4 another person % %', v, (select jsonb_agg(to_jsonb(y)) from private.hr_applicants y); end if;
  passed := passed + 1;

  -- J5 a link shows its own application; the later one never says how far the first is; unknown, short and foreign codes give nothing
  select id into x from private.hr_applicants where vacancy_id = vk and lower(name) = 'sam okoro';
  update private.hr_applicants set stage = 'offer' where id = x;
  r := pg_temp.r(null, format('select public.job_public_status(%L)', t1))::jsonb;
  if r ->> 'state' <> 'offer' or r ->> 'job' <> 'Chef de partie HV' or r::text ~* 'okoro|1420|kitchen|sam@|reason|score|first answer' then raise exception 'HR APPLY TEST FAILED: J5 first link %', r; end if;
  r := pg_temp.r(null, format('select public.job_public_status(%L)', t2))::jsonb;
  if r ->> 'state' <> 'received' then raise exception 'HR APPLY TEST FAILED: J5 later link %', r; end if;
  r := pg_temp.r(null, format('select public.job_public_status(%L, ''withdraw'')', t2))::jsonb;
  if r ->> 'state' <> 'withdrew' or (select stage from private.hr_applicants where id = x) <> 'offer' then raise exception 'HR APPLY TEST FAILED: J5 a later link withdrew the application'; end if;
  foreach v in array array['', 'x', repeat('a', 43), left(t1, 42), t1 || 'a', encode(extensions.digest(t1, 'sha256'), 'hex')] loop
    if pg_temp.r(null, format('select coalesce(public.job_public_status(%L)::text, ''none'')', v)) <> 'none' then raise exception 'HR APPLY TEST FAILED: J5 code %', v; end if;
  end loop;
  -- (what a call changed is read in the next statement: one statement sees the tables as they were at its start)
  v := pg_temp.r(null, format('select public.job_public_status(%L, ''keep'')', t1));
  if v::jsonb ->> 'keep_until' is null or private.hr_keep_until(x) is distinct from (d + interval '12 months')::date then raise exception 'HR APPLY TEST FAILED: J5 keep %', v; end if;
  v := pg_temp.r(null, format('select public.job_public_status(%L, ''withdraw'')', t1));
  if v::jsonb ->> 'state' <> 'withdrew' or (select stage || decided_on from private.hr_applicants where id = x) is distinct from 'withdrew' || d then raise exception 'HR APPLY TEST FAILED: J5 withdraw %', v; end if;
  delete from private.hr_applicants where id = x;
  if pg_temp.r(null, format('select coalesce(public.job_public_status(%L)::text, ''none'')', t1)) <> 'none' then raise exception 'HR APPLY TEST FAILED: J5 very old link'; end if;
  passed := passed + 1;

  -- J6 a visitor reads no table or file and calls nothing else
  foreach q in array array['private.hr_applicants', 'private.hr_applications', 'private.hr_vacancies', 'private.hr_job_pages', 'private.hr_job_names', 'private.hr_settings'] loop
    if pg_temp.r(null, 'select count(*) from ' || q) not like 'ERR 42501%' or pg_temp.r(uo, 'select count(*) from ' || q) not like 'ERR 42501%' then raise exception 'HR APPLY TEST FAILED: J6 table %', q; end if;
  end loop;
  insert into storage.objects (bucket_id, name) values ('applicant-files', org || '/a/b.pdf');
  if pg_temp.r(null, 'select count(*) from storage.objects where bucket_id = ''applicant-files''') not in ('0', 'ERR 42501 permission denied for table objects')
     or pg_temp.r(null, format('insert into storage.objects (bucket_id, name) values (''applicant-files'', %L) returning name', org || '/c.pdf')) not like 'ERR 42501%'
     or pg_temp.r(uo, format('insert into storage.objects (bucket_id, name) values (''applicant-files'', %L) returning name', org || '/c.pdf')) not like 'ERR 42501%'
     or pg_temp.r(uo, 'select count(*) from storage.objects where bucket_id = ''applicant-files''') <> '0' then raise exception 'HR APPLY TEST FAILED: J6 files'; end if;
  foreach q in array array['hr_job_page(''%1$s'')', 'hr_vacancies_list(''%1$s'')', 'applicant_file_claim(''x'')', 'applicant_file_stored(''%1$s'')'] loop
    if pg_temp.r(null, 'select public.' || format(q, org)) not like 'ERR 42501%' or q like 'applicant%' and pg_temp.r(uo, 'select public.' || format(q, org)) not like 'ERR 42501%' then raise exception 'HR APPLY TEST FAILED: J6 function %', q; end if;
  end loop;
  passed := passed + 1;

  -- J7 a ticket works once, within 15 minutes, and only a PDF up to 5 MB fits (the bytes are checked by the Edge Function: check.test.ts)
  v := pg_temp.apply(slug, vk, app || '{"name": "Marcus Dean", "email": "marcus@example.test", "phone": ""}'); tick := v::jsonb ->> 'ticket';
  select id into x from private.hr_applications where email = 'marcus@example.test';
  r := public.applicant_file_claim(tick);
  if r ->> 'path' !~ ('^' || org || '/[0-9a-f-]{36}/' || x || '\.pdf$') or public.applicant_file_claim(tick) is not null or public.applicant_file_claim('') is not null or public.applicant_file_claim(null) is not null then raise exception 'HR APPLY TEST FAILED: J7 ticket %', r; end if;
  perform public.applicant_file_stored(x);
  v := pg_temp.apply(slug, vk, app || '{"name": "Hana Yilmaz", "email": "hana@example.test", "phone": ""}');
  update private.hr_applications set ticket_until = now() - interval '1 second' where email = 'hana@example.test';
  if public.applicant_file_claim(v::jsonb ->> 'ticket') is not null then raise exception 'HR APPLY TEST FAILED: J7 old ticket'; end if;
  if (select file_size_limit::text || allowed_mime_types::text || public from storage.buckets where id = 'applicant-files') <> '5242880{application/pdf}false' then raise exception 'HR APPLY TEST FAILED: J7 bucket'; end if;
  if (select count(*) from private.hr_applications where id = x and file_stored) <> 1 then raise exception 'HR APPLY TEST FAILED: J7 stored'; end if;
  v := r ->> 'path';
  delete from private.hr_applications where id = x;
  if not exists (select 1 from public.storage_purge_due(1000) where bucket_id = 'applicant-files' and path = v) then raise exception 'HR APPLY TEST FAILED: J7 the file outlives the application'; end if;
  passed := passed + 1;

  -- J8 the page has the privacy notice and the months; what was promised is kept with the application, and never more than now
  r := pg_temp.r(null, page)::jsonb;
  if r ->> 'months' <> '7' or r ->> 'privacy_url' <> 'https://hotel.example/privacy' then raise exception 'HR APPLY TEST FAILED: J8 page %', r; end if;
  if pg_temp.apply(slug, vk, app - 'months') not like 'ERR 22023%' or (select min(keep_months) from private.hr_applicants) <> 7 then raise exception 'HR APPLY TEST FAILED: J8 months'; end if;
  passed := passed + 1;

  -- J9 (V5, V6) pay only where chosen; never who is replaced, the note, the approver, scores or how many applied
  if r::text ~ 'Sam Staff|Busy spring|replac|Runs a section|Adam|applic(ants|ations)' then raise exception 'HR APPLY TEST FAILED: J9 page gives away %', r; end if;
  if (select y -> 'pay_from_pence' from jsonb_array_elements(r -> 'vacancies') y where y ->> 'id' = vk::text) <> 'null' or (select y ->> 'pay_from_pence' from jsonb_array_elements(r -> 'vacancies') y where y ->> 'id' = vb::text) <> '1420' then raise exception 'HR APPLY TEST FAILED: J9 pay %', r; end if;
  passed := passed + 1;

  -- J10 text is kept as text, without control or direction-changing characters; wrong and huge answers are refused
  v := pg_temp.apply(slug, vb, app || jsonb_build_object('name', E'<script>alert(1)</script>' || chr(8238) || E'\t', 'answers', jsonb_build_array(E'<img src=x onerror=alert(1)>\nline' || chr(8238)), 'source', 'college', 'source_name', '"><svg onload=1>'));
  if v like '%rror"%' or not exists (select 1 from private.hr_applications y join private.hr_applicants a on a.id = y.applicant_id where a.vacancy_id = vb and a.name = '<script>alert(1)</script>' and y.answers -> 0 ->> 'a' = E'<img src=x onerror=alert(1)>\nline') then raise exception 'HR APPLY TEST FAILED: J10 text %', v; end if;
  foreach q in array array['{"name": ""}', '{"email": "", "phone": ""}', '{"email": "a@b"}', '{"phone": "call me"}', '{"right_to_work": null}', '{"right_to_work": "maybe"}', '{"start_on": "2020-01-01"}', '{"start_on": "soon"}', '{"answers": "x"}',
      '{"answers": [{"a": 1}]}', '{"answers": []}', '{"questions": ["Old question"]}', '{"source": "spy"}', '{"keep": "perhaps"}', format('{"answers": ["%s"]}', repeat('x', 1001)), format('{"name": "%s"}', repeat('x', 81))] loop
    if pg_temp.apply(slug, vb, app || q::jsonb) not like (case when q like '%"answers": []%' or q like '%questions%' then 'ERR JB409%' else 'ERR 22023%' end) then raise exception 'HR APPLY TEST FAILED: J10 % gave %', q, pg_temp.apply(slug, vb, app || q::jsonb); end if;
  end loop;
  passed := passed + 1;

  -- J11 flooding: 3 a day for one email or phone, the business's own limit a day, one business never fills another; one notice, with no name in it
  for n in 1..3 loop v := pg_temp.apply(slug, vb, app || jsonb_build_object('name', 'Flood ' || n, 'email', 'flood@example.test', 'phone', '')); if v like '%rror"%' then raise exception 'HR APPLY TEST FAILED: J11 % %', n, v; end if; end loop;
  if pg_temp.apply(slug, vk, app || '{"name": "Flood 4", "email": "FLOOD@example.test", "phone": ""}') <> '{"error": "JB429"}' then raise exception 'HR APPLY TEST FAILED: J11 one email'; end if;
  update private.hr_job_pages set daily_limit = (select count(*) from private.hr_applications where organisation_id = org) + 1 where organisation_id = org;
  if pg_temp.apply(slug, vk, app || '{"name": "Last One", "email": "last@example.test", "phone": ""}') like '%rror"%' or pg_temp.apply(slug, vk, app || '{"name": "Too Many", "email": "many@example.test", "phone": ""}') <> '{"error": "JB429"}' then raise exception 'HR APPLY TEST FAILED: J11 a day'; end if;
  insert into private.hr_vacancies (organisation_id, position_id, location_id, places, why, state, opened_on) select org_z, j.id, loc_z, 1, 'new', 'open', d from public.job_positions j where j.organisation_id = org_z limit 1 returning id into x;
  if x is not null and pg_temp.apply('z-' || slug, x, app || '{"name": "Too Many", "email": "many@example.test", "phone": ""}') like '%rror"%' then raise exception 'HR APPLY TEST FAILED: J11 the other business'; end if;
  if (select max(c) from (select count(*) c from public.notifications where organisation_id = org and kind = 'hr.applicant_new' group by recipient_id) y) <> 1
     or exists (select 1 from public.notifications where organisation_id = org and kind = 'hr.applicant_new' and (body is not null or title ~ 'Flood|Okoro|Chef' or recipient_id in (us, ul))) then raise exception 'HR APPLY TEST FAILED: J11 notices'; end if;
  passed := passed + 1;
  raise exception 'HR APPLY TESTS PASSED (%/11)', passed;
end;
$t$;
