-- Taventra Hub · Hired, invitations and a new starter's papers (plan "HR: the 7 pillars", task 18; V4 of task 15).
-- Self-rolling-back. success → "HR HIRED TESTS PASSED (6/6)". Development database only.
do $t$
declare
  -- Olga owns A; Adam is an administrator; Gina manages the hotel; Karl runs the kitchen there, Bea the bar; Amelia is HR for everything;
  -- Lena may hire at the inn only; Sam is staff; Zed owns another business.
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_z uuid; loc uuid; loc2 uuid; loc_z uuid; dk uuid; db uuid; jc uuid; jb uuid; r_inn uuid; ms uuid;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; v text; v2 text; q text; r jsonb; pay jsonb; n int; k record; vk uuid; vb uuid; vh uuid; x uuid; a1 uuid; a2 uuid; a3 uuid; mn uuid; mk uuid; r_staff uuid; r_owner uuid; words jsonb; mail text; hire text; tok text := repeat('c', 43); tok2 text;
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
  -- the owner's people limit is not there: no limit. A template for contracts, and two jobs
  update private.hr_settings set vacancy_approval = false where organisation_id = org;
  vk := pg_temp.r(uk, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  update private.hr_settings set vacancy_approval = true where organisation_id = org;
  update private.hr_vacancies set decided_by = ua, decided_at = now() where organisation_id = org;   -- approved, so an offer within its pay needs nobody (hr_offer_pay_test)
  select id into r_staff from public.roles where organisation_id = org and key = 'team_member';
  select id into r_owner from public.roles where organisation_id = org and key = 'owner';
  words := '{"title": "Contract of employment", "employer": "Hotel A", "items": [{"key": "job", "label": "Job", "value": ""}, {"key": "first_day", "label": "First day", "value": ""}, {"key": "pay", "label": "Pay", "value": ""}, {"key": "notice", "label": "Notice", "value": "1 week"}]}';
  a1 := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Nora New', 'phone', '01632 960111', 'source', 'walked_in')))::uuid;
  a2 := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Tina Two', 'email', 'tina-' || sfx || '@example.test', 'source', 'agency')))::uuid;
  a3 := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Theo Three', 'email', 'theo-' || sfx || '@example.test', 'source', 'agency')))::uuid;
  perform pg_temp.r(ug, format('select public.hr_note_applicant(%L, ''Orange note'')', a1));
  select email into mail from auth.users where id = un;
  hire := 'select public.hr_hire(%L, %s, %L, %L, %L, %L, %L)';

  -- N1 the offer first; the caller must be allowed to invite; a double press makes one invitation; nothing is sent
  if pg_temp.r(ug, format(hire, a1, 1, mail, r_staff, repeat('1', 64), words, false)) not like 'ERR P0001 Write the offer%' then raise exception 'HR HIRED TEST FAILED: N1 without an offer'; end if;
  foreach x in array array[a1, a2, a3] loop
    v := pg_temp.r(uk, format('select public.hr_make_offer(%L, (select 1), 1500, ''hour'', %L)', x, d + 14));
    if v <> '' then raise exception 'HR HIRED TEST FAILED: N1 offer %', v; end if;
  end loop;
  if pg_temp.r(uk, format(hire, a1, 2, mail, r_staff, repeat('1', 64), words, false)) not like 'ERR 42501%' or pg_temp.r(ug, format(hire, a1, 2, '', r_staff, repeat('1', 64), words, false)) not like 'ERR P0001 Give the email%'
     or pg_temp.r(ug, format(hire, a1, 2, mail, r_owner, repeat('1', 64), words, false)) not like 'ERR%' or pg_temp.r(ub, format(hire, a1, 2, mail, r_staff, repeat('1', 64), words, false)) not like 'ERR P0002%'
     or pg_temp.r(ug, format('select public.hr_hire_finish(%L, %L, %L)', a1, repeat('9', 64), words)) not like 'ERR P0002%' or exists (select 1 from public.invitations where organisation_id = org) or (select stage from private.hr_applicants where id = a1) <> 'offer' then
    raise exception 'HR HIRED TEST FAILED: N1 who'; end if;
  v := pg_temp.r(ug, format(hire, a1, 2, mail, r_staff, encode(extensions.digest(tok, 'sha256'), 'hex'), words, false));
  v2 := pg_temp.r(ug, format(hire, a1, 2, mail, r_staff, repeat('2', 64), words, false));
  if v <> 'invited' or v2 <> 'already' or (select count(*) from public.invitations where organisation_id = org) <> 1
     or not exists (select 1 from public.invitations i where i.organisation_id = org and i.revoked_at is null and i.job_position_id = jc and i.location_id = loc and i.department_id = dk and i.starts_on = d + 14 and i.full_name = 'Nora New') then raise exception 'HR HIRED TEST FAILED: N1 % %', v, v2; end if;
  -- a new link for the same person: the old one ends
  tok2 := repeat('d', 43);
  v := pg_temp.r(ug, format(hire, a1, 0, null, null, encode(extensions.digest(tok2, 'sha256'), 'hex'), words, true));
  if v <> 'invited' or (select count(*) filter (where revoked_at is null) || '/' || count(*) from public.invitations where organisation_id = org) <> '1/2' then raise exception 'HR HIRED TEST FAILED: N1 new link %', v; end if;
  passed := passed + 1;

  -- N2 the plan's number of people: a full plan stops it and leaves nothing behind
  insert into public.subscription_entitlements (organisation_id, kind, limit_key, limit_value, source)
  select org, 'limit', 'people', count(*) + 1, 'manual' from public.memberships where organisation_id = org and status = 'active';
  v := pg_temp.r(ug, format(hire, a2, 2, '', r_staff, repeat('3', 64), words, false));
  if v not like 'ERR P0001 Your plan has no room%' or (select count(*) from public.invitations where organisation_id = org) <> 2 or (select stage from private.hr_applicants where id = a2) <> 'offer' then raise exception 'HR HIRED TEST FAILED: N2 full %', v; end if;
  update public.subscription_entitlements set limit_value = limit_value + 1 where organisation_id = org and kind = 'limit';
  v := pg_temp.r(ug, format(hire, a2, 2, '', r_staff, repeat('3', 64), words, false));
  if v <> 'invited' then raise exception 'HR HIRED TEST FAILED: N2 room %', v; end if;
  passed := passed + 1;

  -- V4 filled when all the places are; no more hires. N3 taking back removes the invitation and the contract to be, and frees the place
  if (select state || ended_on from private.hr_vacancies where id = vk) <> 'filled' || d then raise exception 'HR HIRED TEST FAILED: V4'; end if;
  if pg_temp.r(ug, format(hire, a3, 2, '', r_staff, repeat('4', 64), words, false)) not like 'ERR P0001 This vacancy has no place%' then raise exception 'HR HIRED TEST FAILED: V4 one too many'; end if;
  v := pg_temp.r(ug, format('select public.hr_take_back_offer(%L, %s)', a2, (select version from private.hr_applicants where id = a2)));
  if v <> '' or exists (select 1 from public.invitations where token_hash = repeat('3', 64) and revoked_at is null) or (select stage || coalesce(contract::text, '') || coalesce(invitation_id::text, '') from private.hr_applicants where id = a2) <> 'shortlist'
     or (select state from private.hr_vacancies where id = vk) <> 'open' then raise exception 'HR HIRED TEST FAILED: N3 %', v; end if;
  passed := passed + 1;

  -- N4 joining: name, job, place and first day; the contract is a draft with the offer in it; no note, answer, score or phone goes over
  v := pg_temp.r(un, format('select public.accept_invitation(%L)', tok2), 'aal1');
  if v like 'ERR%' then raise exception 'HR HIRED TEST FAILED: N4 join %', v; end if;
  select id into mn from public.memberships where organisation_id = org and user_id = un;
  if (select joined_on || works_here::text from private.hr_applicants where id = a1) is distinct from d || mn::text or (select starts_on from public.memberships where id = mn) <> d + 14 then raise exception 'HR HIRED TEST FAILED: N4 link'; end if;
  select content::text, state into v, v2 from private.hr_letters where membership_id = mn;
  if v2 <> 'draft' or v !~ 'Chef de partie HV' or v !~ '£15.00 an hour' or v !~ to_char(d + 14, 'DD/MM/YYYY') or v !~ '1 week' then raise exception 'HR HIRED TEST FAILED: N4 contract % %', v2, v; end if;
  for q in select format('select coalesce(string_agg(y::text, '' ''), '''') from %s y where membership_id = %L', c.oid::regclass, mn) from pg_class c join pg_attribute at on at.attrelid = c.oid and at.attname = 'membership_id'
           where c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) loop
    execute q into v;
    if v ~ 'Orange note|01632 960111' then raise exception 'HR HIRED TEST FAILED: N4 %', q; end if;
  end loop;
  if pg_temp.r(ug, format('select public.hr_take_back_offer(%L, %s)', a1, (select version from private.hr_applicants where id = a1))) not like 'ERR P0001 This person has joined%' then raise exception 'HR HIRED TEST FAILED: N4 taken back after joining'; end if;
  if pg_temp.r(un, format('select public.hr_my_starter(%L) ->> ''contract''', org), 'aal1') <> '' then raise exception 'HR HIRED TEST FAILED: N4 a draft shown'; end if;
  passed := passed + 1;

  -- N5 the paper: only its own place in the storage; HR opens it, whoever hires doesn't; a check makes it a document, "send again" deletes it
  r := pg_temp.r(un, format('select public.hr_starter_paper_start(%L, ''jpg'')', org), 'aal1')::jsonb;
  if r ->> 'path' !~ ('^' || org || '/' || mn || '/[0-9a-f-]{36}\.jpg$') then raise exception 'HR HIRED TEST FAILED: N5 start %', r; end if;
  if pg_temp.r(un, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', org || '/' || mn || '/' || gen_random_uuid() || '.jpg'), 'aal1') not like 'ERR 42501%'
     or pg_temp.r(us, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', r ->> 'path'), 'aal1') not like 'ERR 42501%'
     or pg_temp.r(un, format('select public.hr_starter_paper_sent(%L)', r ->> 'id'), 'aal1') not like 'ERR P0002%' then raise exception 'HR HIRED TEST FAILED: N5 other places'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if exists (select 1 from private.rls_starter_paper_paths()) then raise exception 'HR HIRED TEST FAILED: N5 somebody else''s place'; end if;
  perform set_config('request.jwt.claims', '', true);
  v := pg_temp.r(un, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', r ->> 'path'), 'aal1');
  if v like 'ERR%' then raise exception 'HR HIRED TEST FAILED: N5 upload %', v; end if;
  if pg_temp.r(us, format('select public.hr_starter_paper_sent(%L)', r ->> 'id'), 'aal1') not like 'ERR P0002%' or pg_temp.r(un, format('select public.hr_starter_paper_sent(%L)', r ->> 'id'), 'aal1') <> '' then raise exception 'HR HIRED TEST FAILED: N5 sent'; end if;
  q := format('select count(*) from storage.objects where bucket_id = ''staff-docs'' and name = %L', r ->> 'path');
  foreach x in array array[ug, uk, us, uz] loop
    if pg_temp.r(x, format('select public.hr_open_starter_paper(%L)', r ->> 'id')) <> 'ERR P0002 Not found.' or pg_temp.r(x, format('select public.hr_check_starter_paper(%L, false)', r ->> 'id')) <> 'ERR P0002 Not found.' or pg_temp.r(x, format('select public.hr_starter(%L)', mn)) <> 'ERR P0002 Not found.'
       or pg_temp.r(x, q) <> '0' then raise exception 'HR HIRED TEST FAILED: N5 opened by %', x; end if;
  end loop;
  if pg_temp.r(ug, format('select public.hr_hire_choices(%L) ->> ''starter''', a1)) <> '' or pg_temp.r(uh, format('select public.hr_hire_choices(%L) #>> ''{starter,papers}''', a1)) <> '1' then raise exception 'HR HIRED TEST FAILED: N5 steps'; end if;
  if pg_temp.r(uh, format('select public.hr_open_starter_paper(%L)', r ->> 'id')) <> r ->> 'path' or pg_temp.r(uh, format('select public.hr_open_starter_paper(%L)', r ->> 'id'), 'aal1') not like 'ERR P0002%' or pg_temp.r(uh, q) <> '1' then raise exception 'HR HIRED TEST FAILED: N5 HR'; end if;
  if pg_temp.r(uh, format('select public.hr_check_starter_paper(%L, true, ''Passport'')', r ->> 'id')) not like 'ERR P0001 For a right-to-work%' then raise exception 'HR HIRED TEST FAILED: N5 a check without a day'; end if;
  v := pg_temp.r(uh, format('select public.hr_check_starter_paper(%L, true, ''Passport'', %L, ''original'')', r ->> 'id', d));
  if v <> '' or not exists (select 1 from private.staff_documents where membership_id = mn and path = r ->> 'path' and checked_by = uh) or exists (select 1 from private.hr_starter_papers where membership_id = mn)
     or exists (select 1 from private.storage_purge_queue where path = r ->> 'path') then raise exception 'HR HIRED TEST FAILED: N5 checked %', v; end if;
  r := pg_temp.r(un, format('select public.hr_starter_paper_start(%L, ''pdf'')', org), 'aal1')::jsonb;
  perform pg_temp.r(un, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', r ->> 'path'), 'aal1');
  perform pg_temp.r(un, format('select public.hr_starter_paper_sent(%L)', r ->> 'id'), 'aal1');
  v := pg_temp.r(uh, format('select public.hr_check_starter_paper(%L, false)', r ->> 'id'));
  if v <> '' or not exists (select 1 from public.storage_purge_due(1000) where path = r ->> 'path') then raise exception 'HR HIRED TEST FAILED: N5 again %', v; end if;
  if exists (select 1 from public.notifications where organisation_id = org and (title || coalesce(body, '')) ~ 'Nora|Passport|Chef') then raise exception 'HR HIRED TEST FAILED: N5 notices'; end if;
  update public.memberships set starts_on = d - 91 where id = mn;
  if pg_temp.r(un, format('select public.hr_starter_paper_start(%L, ''pdf'')', org), 'aal1') not like 'ERR 42501%' or pg_temp.r(un, format('select public.hr_my_starter(%L)', org), 'aal1') <> '{"open": false}' then raise exception 'HR HIRED TEST FAILED: N5 after 90 days'; end if;
  passed := passed + 1;

  -- N6 a colleague who applied is hired without an invitation
  select id into mk from public.memberships where organisation_id = org and user_id = us;
  perform pg_temp.r(ug, format('select public.hr_applicant_works_here(%L, %L, true)', a3, mk));
  n := (select count(*) from public.invitations);
  v := pg_temp.r(ug, format(hire, a3, (select version from private.hr_applicants where id = a3), '', r_staff, repeat('5', 64), words, false));
  if v <> 'inside' or (select count(*) from public.invitations) <> n or (select state from private.hr_vacancies where id = vk) <> 'filled' then raise exception 'HR HIRED TEST FAILED: N6 %', v; end if;
  r := pg_temp.r(ug, format('select public.hr_hiring_results(%L)', org))::jsonb;
  if (select sum((y ->> 'hired')::int) from jsonb_array_elements(r -> 'sources') y) <> 2 or r #>> '{filled,0,days}' <> '0' then raise exception 'HR HIRED TEST FAILED: N6 results %', r; end if;
  passed := passed + 1;
  raise exception 'HR HIRED TESTS PASSED (%/6)', passed;
end;
$t$;
