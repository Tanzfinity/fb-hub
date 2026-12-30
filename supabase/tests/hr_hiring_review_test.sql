-- Taventra Hub · Independent review of hiring: the ways in that worked, each closed by 20270117055010 onwards.
-- Self-rolling-back. success → "HR HIRING REVIEW TESTS PASSED (8/8)". Development database only.
do $t$
declare
  -- Olga owns A; Adam is an administrator; Gina manages the hotel; Karl runs the kitchen there, Bea the bar; Amelia is HR for everything;
  -- Lena may hire at the inn only; Sam is staff; Zed owns another business.
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_z uuid; loc uuid; loc2 uuid; loc_z uuid; dk uuid; db uuid; jc uuid; jb uuid; r_inn uuid; ms uuid;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; tok text; old text; inv uuid; inv2 uuid; words text := '{"title": "Contract of employment", "employer": "Hotel A", "items": [{"key": "job", "label": "Job", "value": ""}]}'; r_staff uuid; v text; v2 text; q text; r jsonb; pay jsonb; n int; k record; vk uuid; vb uuid; vh uuid; x uuid; slug text; page text; t1 text; t2 text; tick text;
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
  update private.hr_vacancies set decided_by = ua, decided_at = now() where organisation_id = org;   -- approved, so an offer within its pay needs nobody (hr_offer_pay_test)
  slug := 'hv-' || sfx;
  insert into private.app_settings (key, value) values ('jobs_public', 'on');
  r := '{"on": true, "text": "Come and work with us", "questions": ["What similar work have you done?"], "phone": "01632 960199", "privacy_url": "https://hotel.example/privacy", "daily_limit": 40}'::jsonb || jsonb_build_object('slug', slug);

  -- V1 a page's name that would open one of our own pages is refused
  if pg_temp.r(uh, format('select public.hr_save_job_page(%L, 1, %L)', org, r || '{"slug": "application"}')) not like 'ERR P0001 That name is taken%' then raise exception 'HR HIRING REVIEW FAILED: V1 the page name "application"'; end if;
  v := pg_temp.r(uh, format('select public.hr_save_job_page(%L, 1, %L)', org, r));
  if v like 'ERR%' then raise exception 'HR HIRING REVIEW FAILED: V1 save %', v; end if;
  passed := passed + 1;

  -- V2 withdraw and send again: a stranger's first link must look the same whether the person had applied before or not
  app := app || '{"file": false}';
  perform pg_temp.apply(slug, vk, app);                                                                     -- the real Sam
  foreach q in array array['{"name": "Sam Okoro", "email": "sam@example.test"}', '{"name": "Never Applied", "email": "never@example.test"}'] loop
    t1 := pg_temp.apply(slug, vk, app || '{"phone": ""}' || q::jsonb)::jsonb ->> 'token';
    perform pg_temp.r(null, format('select public.job_public_status(%L, ''withdraw'')', t1));
    perform pg_temp.apply(slug, vk, app || '{"phone": ""}' || q::jsonb);
    v := pg_temp.r(null, format('select public.job_public_status(%L)', t1));
    if v2 is not null and v2 <> v then raise exception 'HR HIRING REVIEW FAILED: V2 the link tells whether somebody applied: % or %', v2, v; end if;
    v2 := v;
  end loop;
  if v::jsonb ->> 'state' <> 'withdrew' then raise exception 'HR HIRING REVIEW FAILED: V2 state %', v; end if;
  -- the first link still works when a manager carries on, and can withdraw again
  select id into x from private.hr_applicants where vacancy_id = vk and name = 'Never Applied';
  update private.hr_applicants set stage = 'interview', decided_on = null where id = x;
  if pg_temp.r(null, format('select public.job_public_status(%L)', t1))::jsonb ->> 'state' <> 'interview' then raise exception 'HR HIRING REVIEW FAILED: V2 progress'; end if;
  perform pg_temp.r(null, format('select public.job_public_status(%L, ''withdraw'')', t1));
  if (select stage from private.hr_applicants where id = x) <> 'withdrew' then raise exception 'HR HIRING REVIEW FAILED: V2 cannot withdraw again'; end if;
  passed := passed + 1;

  -- V3 sending with somebody's email, many times: no refusal and no vanished link that says they had applied
  foreach q in array array['{"name": "Ella Finch", "email": "ella@example.test"}', '{"name": "Nobody Here", "email": "nobody@example.test"}'] loop
    if q like '%Ella%' then perform pg_temp.apply(slug, vk, app || '{"phone": ""}' || q::jsonb); end if;
    v := pg_temp.apply(slug, vk, app || '{"phone": ""}' || q::jsonb); tok := v::jsonb ->> 'token';
    for n in 1..5 loop v := pg_temp.apply(slug, vk, app || '{"phone": ""}' || q::jsonb); if v like '%JB429%' then raise exception 'HR HIRING REVIEW FAILED: V3 % refused after % sendings', q, n; end if; end loop;
    if pg_temp.r(null, format('select public.job_public_status(%L)::text', tok)) = '' then raise exception 'HR HIRING REVIEW FAILED: V3 % link is gone', q; end if;
  end loop;
  passed := passed + 1;

  -- V4 a stranger who knows a name and a phone number can't put their own email on the application (the invitation goes there)
  perform pg_temp.apply(slug, vk, app || '{"name": "Hana Yilmaz", "email": "hana@example.test", "phone": "01632 960222"}');
  perform pg_temp.apply(slug, vk, app || '{"name": "hana yilmaz", "email": "thief@example.test", "phone": "01632 960222"}');
  perform pg_temp.apply(slug, vk, app || '{"name": "hana yilmaz", "email": "hana@example.test", "phone": "01632 960999"}');
  select a.id, a.email || '|' || a.phone into x, v from private.hr_applicants a where a.vacancy_id = vk and a.name = 'Hana Yilmaz';
  if v <> 'hana@example.test|01632 960222' then raise exception 'HR HIRING REVIEW FAILED: V4 contact is now %', v; end if;
  if (select count(*) from private.hr_applications where applicant_id = x) <> 3 then raise exception 'HR HIRING REVIEW FAILED: V4 the later ones are not kept to be read'; end if;
  passed := passed + 1;

  -- V5 "keep me in mind" from somebody else's sending ends when the person says so on their own link
  t1 := pg_temp.apply(slug, vk, app || '{"name": "Marcus Dean", "email": "marcus@example.test", "phone": ""}')::jsonb ->> 'token';
  perform pg_temp.apply(slug, vk, app || '{"name": "Marcus Dean", "email": "marcus@example.test", "phone": "", "keep": true}');
  select id into x from private.hr_applicants where vacancy_id = vk and name = 'Marcus Dean';
  perform pg_temp.r(null, format('select public.job_public_status(%L, ''forget'')', t1));
  if private.hr_keep_until(x) is not null then raise exception 'HR HIRING REVIEW FAILED: V5 still kept until %', private.hr_keep_until(x); end if;
  passed := passed + 1;

  -- V6 a new link for a corrected address ends the link that went to the wrong one
  select id into r_staff from public.roles where organisation_id = org and key = 'team_member';
  select id into x from private.hr_applicants where vacancy_id = vk and name = 'Hana Yilmaz';
  v := pg_temp.r(uo, format('select public.hr_make_offer(%L, %s, 1500, ''hour'', %L)', x, (select version from private.hr_applicants where id = x), d + 7));
  v := v || pg_temp.r(uo, format('select public.hr_hire(%L, %s, ''wrong@example.test'', %L, %L, %L)', x, (select version from private.hr_applicants where id = x), r_staff, encode(extensions.gen_random_bytes(32), 'hex'), words));
  if v <> 'invited' then raise exception 'HR HIRING REVIEW FAILED: V6 hire %', v; end if;
  select invitation_id into inv from private.hr_applicants where id = x;
  v := pg_temp.r(uo, format('select public.hr_hire(%L, null, ''hana@example.test'', null, %L, %L, true)', x, encode(extensions.gen_random_bytes(32), 'hex'), words));
  select invitation_id into inv2 from private.hr_applicants where id = x;
  if v <> 'invited' or inv2 is not distinct from inv then raise exception 'HR HIRING REVIEW FAILED: V6 again %', v; end if;
  if (select revoked_at from public.invitations where id = inv) is null then raise exception 'HR HIRING REVIEW FAILED: V6 the link to the wrong address still works'; end if;
  if (select revoked_at from public.invitations where id = inv2) is not null then raise exception 'HR HIRING REVIEW FAILED: V6 the new link is dead'; end if;
  passed := passed + 1;

  -- V7 deleting a job name can't wipe out its vacancies, applicants and what is kept for a claim
  v := pg_temp.r(uo, format('select public.job_position_delete(%L)', jc));
  if not exists (select 1 from private.hr_applicants where id = x) then raise exception 'HR HIRING REVIEW FAILED: V7 the applicants went with the job name'; end if;
  if v not like 'ERR P0001%Archive it instead.' then raise exception 'HR HIRING REVIEW FAILED: V7 %', v; end if;
  insert into public.job_positions (organisation_id, name) values (org, 'Unused HV') returning id into x;
  if pg_temp.r(uo, format('select public.job_position_delete(%L)', x)) <> '' then raise exception 'HR HIRING REVIEW FAILED: V7 an unused one'; end if;
  passed := passed + 1;

  -- V8 nobody gives away a role above their own with "Hired", and hiring without people.manage invites nobody
  select id into x from private.hr_applicants where vacancy_id = vk and name = 'Marcus Dean';
  perform pg_temp.r(uk, format('select public.hr_make_offer(%L, %s, 1500, ''hour'', %L)', x, (select version from private.hr_applicants where id = x), d + 7));
  foreach q in array array['owner', 'admin'] loop
    v := pg_temp.r(ug, format('select public.hr_hire(%L, %s, null, %L, %L, %L)', x, (select version from private.hr_applicants where id = x), (select id from public.roles where organisation_id = org and key = q), encode(extensions.gen_random_bytes(32), 'hex'), words));
    if v not like 'ERR 42501%' or (select stage from private.hr_applicants where id = x) <> 'offer' then raise exception 'HR HIRING REVIEW FAILED: V8 % %', q, v; end if;
  end loop;
  v := pg_temp.r(uk, format('select public.hr_hire(%L, %s, null, %L, %L, %L)', x, (select version from private.hr_applicants where id = x), r_staff, encode(extensions.gen_random_bytes(32), 'hex'), words));
  if v not like 'ERR 42501%' then raise exception 'HR HIRING REVIEW FAILED: V8 without people.manage %', v; end if;
  v := pg_temp.r(ug, format('select public.hr_hire(%L, %s, null, %L, %L, %L)', x, (select version from private.hr_applicants where id = x), r_staff, encode(extensions.gen_random_bytes(32), 'hex'), words));
  if v <> 'invited' then raise exception 'HR HIRING REVIEW FAILED: V8 a role they may give %', v; end if;
  passed := passed + 1;
  raise exception 'HR HIRING REVIEW TESTS PASSED (%/8)', passed;
end;
$t$;
