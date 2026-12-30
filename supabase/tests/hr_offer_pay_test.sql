-- Taventra Hub · An offer above the pay approved for the vacancy needs somebody else's approval (owner decision of 30/12/2026, 20270118030030).
-- Self-rolling-back. success → "HR OFFER PAY TESTS PASSED (16/16)". Development database only.
do $t$
declare
  -- Olga owns A; Adam is an administrator; Gina manages the hotel; Karl runs the kitchen there, Bea the bar; Amelia is HR for everything;
  -- Lena may hire at the inn only; Sam is staff; Zed owns another business.
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_z uuid; loc uuid; loc2 uuid; loc_z uuid; dk uuid; db uuid; jc uuid; jb uuid; r_inn uuid; ms uuid;
  d date := (now() at time zone 'Europe/London')::date;
  passed int := 0; v text; v2 text; q text; r jsonb; pay jsonb; n int; k record; vk uuid; vb uuid; vh uuid; x uuid; a1 uuid; a2 uuid; a3 uuid; mn uuid; mk uuid; r_staff uuid; r_owner uuid; words jsonb; mail text; hire text; fails text[] := '{}'; offer text := 'select public.hr_make_offer(%L, %s, %s, %L, %L)'; dec text := 'select public.hr_decide_offer(%L, %s, %L, %L)'; tok text := repeat('s', 43);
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
  -- volatile, so that each reads what the call before it in the same line wrote
  execute 'create function pg_temp.st(p uuid) returns text language plpgsql as $b$ begin return coalesce((select offer_state from private.hr_applicants where id = p), ''none''); end $b$';
  execute 'create function pg_temp.told(p uuid) returns text language plpgsql as $b$ begin return (select count(*) from public.notifications where recipient_id = p); end $b$';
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
  if v like 'ERR%' then raise exception 'OFFER PAY: set-up %', v; end if;
  pay := jsonb_build_object('position_id', jc, 'location_id', loc, 'department_id', dk, 'places', 3, 'hours', '40 hours', 'pay_from_pence', 1420, 'pay_to_pence', 1650, 'pay_per', 'hour', 'why', 'new');
  vk := pg_temp.r(ug, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  v := pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, 1, true, null)', vk));
  if v <> '' then raise exception 'OFFER PAY: vacancy %', v; end if;
  select id into r_staff from public.roles where organisation_id = org and key = 'team_member';
  words := '{"title": "Contract of employment", "employer": "Hotel A", "items": [{"key": "pay", "label": "Pay", "value": ""}]}';
  a1 := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Nora New', 'email', 'nora-' || sfx || '@example.test', 'source', 'walked_in')))::uuid;
  a2 := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Tina Two', 'email', 'tina-' || sfx || '@example.test', 'source', 'agency')))::uuid;
  a3 := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Theo Three', 'email', 'theo-' || sfx || '@example.test', 'source', 'agency')))::uuid;
  select email into mail from auth.users where id = un;
  update private.hr_applications set token_hash = encode(extensions.digest(tok, 'sha256'), 'hex'), first = true where applicant_id = a2;
  hire := 'select public.hr_hire(%L, %s, %L, %L, %L, %L, %L)';

  -- O1 at the most that is approved, or below it: nothing new, and it can go out
  v := pg_temp.r(ug, format(offer, a1, 1, 1650, 'hour', d + 14)); v2 := pg_temp.r(ug, format(hire, a1, 2, mail, r_staff, repeat('1', 64), words, false));
  if v = '' and v2 = 'invited' then passed := passed + 1; else fails := fails || ('O1 ' || v || v2); end if;

  -- O2 a penny more waits: no invitation, no hire, by either function, and the row itself can't say hired
  v := pg_temp.r(ug, format(offer, a2, 1, 1651, 'hour', d + 14)); select count(*) into n from public.invitations where organisation_id = org;
  v := v || pg_temp.r(ug, format(hire, a2, 2, mail, r_staff, repeat('2', 64), words, false)) || pg_temp.r(ug, format('select public.hr_hire_finish(%L, %L, %L)', a2, repeat('1', 64), words));
  begin update private.hr_applicants set stage = 'hired', decided_on = d where id = a2; v := v || ' ROW'; exception when check_violation then null; end;
  if v like 'ERR P0001 This offer waits%ERR P0001 This offer waits%' and v not like '%ROW' and n = (select count(*) from public.invitations where organisation_id = org) then passed := passed + 1; else fails := fails || ('O2 ' || v); end if;

  -- O3 the applicant does not see an offer that waits
  v := pg_temp.r(null, format('select public.job_public_status(%L) ->> ''state''', tok));
  if v = 'received' then passed := passed + 1; else fails := fails || ('O3 ' || v); end if;

  -- O4 the one who wrote it can't approve it, also not an administrator; somebody without the permission can't, nor for another property, nor another business
  v := pg_temp.r(ug, format(dec, a2, 2, true, null)) || pg_temp.r(uh, format(dec, a2, 2, true, null)) || pg_temp.r(ul, format(dec, a2, 2, true, null)) || pg_temp.r(uz, format(dec, a2, 2, true, null)) || pg_temp.r(ua, format(dec, a2, 2, true, null), 'aal1') || pg_temp.r(null, format(dec, a2, 2, true, null));
  v2 := pg_temp.r(uo, format(offer, a2, 2, 1700, 'hour', d + 14)) || pg_temp.r(uo, format(dec, a2, 3, true, null));
  if v like repeat('ERR P0002 Not found.', 5) || 'ERR 42501%' and v2 like 'ERR 42501 Somebody else has to approve%' then passed := passed + 1; else fails := fails || ('O4 ' || v || ' / ' || v2); end if;

  -- O5 the approver sees it on the vacancies page, with the amount and what was approved, and was told without a name or an amount
  r := (pg_temp.r(ua, format('select public.hr_vacancies_list(%L)', org))::jsonb -> 'vacancies' -> 0 -> 'offers');
  select string_agg(title || coalesce(body, ''), '|') into v from public.notifications where organisation_id = org and recipient_id = ua and kind = 'hr.offer_asked';
  if jsonb_array_length(r) = 1 and r -> 0 ->> 'pay_pence' = '1700' and (r -> 0 ->> 'can_decide')::boolean and (pg_temp.r(uo, format('select public.hr_vacancies_list(%L)', org))::jsonb #>> '{vacancies,0,offers,0,can_decide}') = 'false'
     and v is not null and v !~ '[0-9]' and v not like '%Tina%' and pg_temp.r(ul, format('select public.hr_vacancies_list(%L) -> ''vacancies''', org)) = '[]' then passed := passed + 1; else fails := fails || ('O5 ' || coalesce(r::text, '-') || coalesce(v, '-')); end if;

  -- O6 a stale page is refused; a refusal needs a word and does not let it out; the writer reads why; then saying yes does
  v := pg_temp.r(ua, format(dec, a2, 2, true, null)) || pg_temp.r(ua, format(dec, a2, 3, false, null)) || pg_temp.r(ua, format(dec, a2, 3, false, 'Too much for this job')) || '#' || pg_temp.r(ug, format(hire, a2, 4, mail, r_staff, repeat('2', 64), words, false));
  v2 := pg_temp.r(ug, format('select public.hr_applicant(%L)', a2));
  if v like 'ERR P0001 Somebody else changed%ERR P0001 Say in a few words%#ERR P0001 This offer%' and v2::jsonb #>> '{offer,state}' = 'refused' and v2 like '%Too much for this job%' then passed := passed + 1; else fails := fails || ('O6 ' || v || v2); end if;
  v := pg_temp.r(ug, format(offer, a2, 4, 1690, 'hour', d + 14)) || pg_temp.r(ua, format(dec, a2, 5, true, 'Fine')) || pg_temp.r(null, format('select public.job_public_status(%L) ->> ''state''', tok));
  if v = 'offer' and (pg_temp.r(ug, format('select public.hr_applicant(%L) #>> ''{offer,state}''', a2))) = 'approved' then passed := passed + 1; else fails := fails || ('O7 ' || v); end if;

  -- O8 approved for that amount: another first day, or less, stays approved; more asks again
  v := pg_temp.r(ug, format(offer, a2, 6, 1690, 'hour', d + 20)) || pg_temp.st(a2) || pg_temp.r(ug, format(offer, a2, 7, 1691, 'hour', d + 20)) || pg_temp.st(a2);
  if v = 'approvedwaiting' then passed := passed + 1; else fails := fails || ('O8 ' || v); end if;

  -- O9 taking it back or moving on forgets the approval
  v := pg_temp.r(ua, format(dec, a2, 8, true, null)) || pg_temp.r(ug, format('select public.hr_take_back_offer(%L, 9)', a2)) || pg_temp.r(ug, format(offer, a2, 10, 1691, 'hour', d + 20)) || pg_temp.st(a2);
  if v = 'waiting' then passed := passed + 1; else fails := fails || ('O9 ' || v); end if;

  -- O10 a year against an hour, with 40 hours a week and 52 weeks: 16.50 × 40 × 52 = 34,320.00
  v := pg_temp.r(ug, format(offer, a3, 1, 3432000, 'year', d + 14)) || pg_temp.st(a3) || pg_temp.r(ug, format(offer, a3, 2, 3432001, 'year', d + 14)) || pg_temp.st(a3);
  if v = 'nonewaiting' then passed := passed + 1; else fails := fails || ('O10 ' || v); end if;

  -- O11 hours that are not one clear number of hours a week can't be compared
  select string_agg(x.t, ', ') into v from (values ('40 hours', 40), ('40', 40), ('37.5 hours a week', 37.5), ('Full-time, 40 hours a week', 40), ('16 hrs per week', 16), ('', null), ('20 to 30 hours', null), ('up to 20 hours', null), ('80 hours a fortnight', null),
    ('160 hours a month', null), ('0 hours', null), ('40 hours over 4 days', null), ('Full time', null), ('99 hours', null), ('8 hours a day', null)) x(t, h) where private.hr_week_hours(x.t) is distinct from x.h::numeric;
  update private.hr_vacancies set hours = 'flexible', approved_hours = 'flexible' where id = vk;
  v2 := pg_temp.r(ug, format(offer, a3, 3, 100, 'year', d + 14)) || pg_temp.st(a3) || pg_temp.r(ug, format(offer, a3, 4, 1650, 'hour', d + 14)) || pg_temp.st(a3);
  update private.hr_vacancies set hours = '40 hours', approved_hours = '40 hours' where id = vk;
  if v is null and v2 = 'waitingnone' then passed := passed + 1; else fails := fails || ('O11 ' || coalesce(v, '') || ' ' || v2); end if;

  -- O12 more pay asked for on the vacancy is not approved pay until somebody approved it; nor is pay that nobody gave
  v := pg_temp.r(ug, format('select public.hr_ask_vacancy(%L, %L, %s, %L)', org, vk, (select version from private.hr_vacancies where id = vk), pay || '{"pay_to_pence": 2000}')); v := '';
  v := pg_temp.r(ug, format(offer, a3, 5, 1900, 'hour', d + 14)) || pg_temp.st(a3);
  perform pg_temp.r(ua, format('select public.hr_decide_vacancy(%L, %s, true, null)', vk, (select version from private.hr_vacancies where id = vk)));
  v := v || pg_temp.r(ug, format(offer, a3, 6, 1900, 'hour', d + 14)) || pg_temp.st(a3);
  update private.hr_vacancies set pay_from_pence = null, pay_to_pence = null where id = vk;
  v := v || pg_temp.r(ug, format(offer, a3, 7, 100, 'hour', d + 14)) || pg_temp.st(a3);
  update private.hr_vacancies set pay_from_pence = 1420, pay_to_pence = 1650 where id = vk;
  if v = 'waitingnonewaiting' then passed := passed + 1; else fails := fails || ('O12 ' || v); end if;

  -- O13 without the approval of vacancies, no pay was approved and nothing waits; raising the pay then does not count as approved after it is switched on again
  update private.hr_settings set vacancy_approval = false where organisation_id = org;
  vb := pg_temp.r(ug, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  x := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vb, jsonb_build_object('name', 'Omar Off', 'phone', '01632 960112', 'source', 'walked_in')))::uuid;
  v := pg_temp.r(ug, format(offer, x, 1, 5000, 'hour', d + 14)) || pg_temp.st(x);
  perform pg_temp.r(ug, format('select public.hr_ask_vacancy(%L, %L, %s, %L)', org, vk, (select version from private.hr_vacancies where id = vk), pay || '{"pay_to_pence": 9000}'));
  update private.hr_settings set vacancy_approval = true where organisation_id = org;
  v := v || pg_temp.r(ug, format(offer, a3, 8, 8000, 'hour', d + 14)) || pg_temp.st(a3);
  if v = 'nonewaiting' then passed := passed + 1; else fails := fails || ('O13 ' || v); end if;

  -- O14 somebody who applied for the job is neither told nor asked, also when they may approve pay
  update private.hr_applicants set works_here = (select id from public.memberships where organisation_id = org and user_id = ua) where id = a2;
  delete from public.notifications where organisation_id = org;
  v := pg_temp.r(ug, format('select public.hr_take_back_offer(%L, 9)', a3)) || pg_temp.r(ug, format(offer, a3, 10, 8500, 'hour', d + 14)) || pg_temp.r(ua, format(dec, a3, 11, true, null)) || pg_temp.told(ua) || pg_temp.told(uo);
  r := pg_temp.r(ug, format('select public.hr_applicant(%L) -> ''offer''', a3))::jsonb;
  if v = 'ERR P0002 Not found.01' and r ->> 'who' = 'Olga Owner' and pg_temp.r(ug, format('select public.hr_applicant(%L) #>> ''{approved_pay,to}''', a2)) = '' then passed := passed + 1; else fails := fails || ('O14 ' || v || r); end if;

  -- O15 other hours written on the vacancy after the approval don't make room for more pay: what was approved is compared
  update private.hr_vacancies set state = 'open', decided_by = uo, decided_at = clock_timestamp(), hours = '40 hours', pay_from_pence = 3000000, pay_to_pence = null, pay_per = 'year' where id = vk;
  x := pg_temp.r(ug, format('select public.hr_add_applicant(%L, %L)', vk, jsonb_build_object('name', 'Hal Hours', 'phone', '01632 960113', 'source', 'walked_in')))::uuid;
  v := pg_temp.r(ug, format('select public.hr_ask_vacancy(%L, %L, %s, %L)', org, vk, (select version from private.hr_vacancies where id = vk), pay || '{"pay_from_pence": 3000000, "pay_to_pence": null, "pay_per": "year", "hours": "20 hours"}'));
  v := (select state from private.hr_vacancies where id = vk) || pg_temp.r(ug, format(offer, x, 1, 1442, 'hour', d + 14)) || pg_temp.st(x) || pg_temp.r(ug, format(offer, x, 2, 1443, 'hour', d + 14)) || pg_temp.st(x)
    || pg_temp.r(ug, format('select public.hr_applicant(%L) #>> ''{offer,hours}''', x));
  if v = 'opennonewaiting40' then passed := passed + 1; else fails := fails || ('O15 ' || v); end if;

  -- O16 an offer written while the approval of vacancies was off does not go out once it is on again: nobody approved that vacancy
  x := (select a.id from private.hr_applicants a where a.vacancy_id = vb and a.stage = 'offer');
  v := pg_temp.r(ug, format(hire, x, 2, mail, r_staff, repeat('3', 64), words, false)) || '#' || pg_temp.r(ug, format('select public.hr_hire_finish(%L, %L, %L)', x, repeat('1', 64), words))
    || '#' || pg_temp.r(ug, format(offer, x, 2, 5000, 'hour', d + 14)) || pg_temp.st(x);
  if v like 'ERR P0001 Nobody approved this vacancy%#ERR P0001 Nobody approved this vacancy%#waiting' then passed := passed + 1; else fails := fails || ('O16 ' || v); end if;

  if cardinality(fails) > 0 then raise exception 'HR OFFER PAY TESTS FAILED (%/16): %', passed, array_to_string(fails, ' || '); end if;
  raise exception 'HR OFFER PAY TESTS PASSED (%/16)', passed;
end;
$t$;
