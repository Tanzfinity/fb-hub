-- Taventra Hub · Switching off the approval of new vacancies takes two people, as the second person for pay changes does (owner decision of 30/12/2026,
-- 20270118050010). The shared rules (taking back, somebody who left, two-step sign-in …) are in pay_second_off_test.sql.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "VACANCY APPROVAL OFF TESTS PASSED (12/12)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); fails text[] := '{}'; npass int := 0; q text; q2 text; n int; j jsonb; ask uuid; askp uuid; ver int; pay jsonb; v1 uuid; v2 uuid; a1 uuid; a2 uuid;
  -- two owners, HR (may not approve), approver of one property only, manager who asks for vacancies, owner of another business
  uo uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  org uuid; orgz uuid; loc uuid; dk uuid; jc uuid; m uuid; who record; d date := (now() at time zone 'Europe/London')::date;
  offer constant text := 'select public.hr_make_offer(%L, %s, 5000, ''hour'', %L)';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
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
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'va-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uo2, uh, ua, ug, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'VA A', 'va-a-' || sfx))::uuid;
  orgz := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'VA B', 'va-b-' || sfx))::uuid;
  perform set_config('request.jwt.claims', '', true);
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', x.key, 'manual' from public.modules x, unnest(array[org, orgz]) o where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select o, x.key from public.modules x, unnest(array[org, orgz]) o where x.status = 'available' on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name) values (org, loc, 'Approval kitchen') returning id into dk;
  insert into public.job_positions (organisation_id, name) values (org, 'Chef VA') returning id into jc;
  insert into public.roles (organisation_id, key, name) values (org, 'va_ok', 'Approver, one property');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, k from public.roles r, unnest(array['hr.view', 'hr.approve']) k where r.organisation_id = org and r.key = 'va_ok';
  for who in select * from (values (uo2, 'owner', 'Olive Second'), (uh, 'hr_payroll', 'Hana Hr'), (ua, 'va_ok', 'Alex Approver'), (ug, 'general_manager', 'Gina General')) x(u, k, nm) loop
    insert into public.memberships (organisation_id, user_id, role_id) select org, who.u, r2.id from public.roles r2 where r2.organisation_id = org and r2.key = who.k returning id into m;
    if who.k in ('va_ok', 'general_manager') then insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, m, loc); end if;
    update public.profiles set full_name = who.nm, preferred_name = null where id = who.u;
  end loop;
  update public.profiles set full_name = 'Olga Owner' where id = uo;
  pay := jsonb_build_object('position_id', jc, 'location_id', loc, 'department_id', dk, 'places', 3, 'hours', '40 hours', 'pay_from_pence', 1420, 'pay_to_pence', 1650, 'pay_per', 'hour', 'why', 'new');

  -- V1 A business that never opened HR set-up has the approval on, and it is asked for in the same way. Who can confirm is on the page.
  j := pg_temp.as_user(uo, format('select public.hr_setup(%L)', org))::jsonb;
  ask := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, false, ''vacancy_approval'')', org))::uuid;
  if j #> '{vacancy_off,others}' = '["Olive Second"]' and (j #>> '{vacancy_off,can_ask}')::boolean and j #> '{vacancy_off,waiting}' = 'null' and ask is not null
     and (private.hr_settings_of(org)).vacancy_approval then npass := npass + 1; else fails := fails || ('V1 first: ' || (j -> 'vacancy_off')::text); end if;

  -- V2 Nobody switches it off by saving set-up, whatever they hold and whatever the page is; other choices are still saved.
  select version into ver from private.hr_settings where organisation_id = org;
  q := pg_temp.as_user(uo, format('select public.hr_save_setup(%L, %L, %L)', org, ver, jsonb_build_object('vacancy_approval', false, 'thanks_seen_by', 'team', 'dpia', jsonb_build_object('applicants', d), 'parts', '{"applicants": true}'::jsonb)));
  q2 := pg_temp.as_user(uh, format('select public.hr_save_setup(%L, %L, %L)', org, ver, jsonb_build_object('vacancy_approval', true, 'dpia', jsonb_build_object('applicants', d), 'parts', '{"applicants": true}'::jsonb)))
     || pg_temp.as_user(uo, format('select public.hr_save_setup(%L, %L, ''{"vacancy_approval": false}'')', org, ver));
  if q like 'ERR:P0001%two people%' and q2 like '{%ERR:P0001%Somebody else changed%' and (private.hr_settings_of(org)).vacancy_approval and (private.hr_settings_of(org)).thanks_seen_by <> 'team' then npass := npass + 1;
  else fails := fails || ('V2 save: ' || q || q2); end if;

  -- V3 Only somebody who may approve, for every property, asks; the other property's approver, HR and another business don't. A made-up switch is refused.
  q := left(pg_temp.as_user(ua, format('select public.hr_ask_second_off(%L, true, ''vacancy_approval'')', org)), 9) || left(pg_temp.as_user(uh, format('select public.hr_ask_second_off(%L, true, ''vacancy_approval'')', org)), 9)
    || left(pg_temp.as_user(uz, format('select public.hr_ask_second_off(%L, true, ''vacancy_approval'')', org)), 9) || left(pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, true, ''vacancy_approval'')', org), 'aal1'), 9);
  q2 := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, false, ''job_page'')', org)) || pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, false, null)', org));
  if q = repeat('ERR:42501', 4) and q2 like 'ERR:P0001%ERR:P0001%' and pg_temp.as_user(ua, format('select public.hr_setup(%L) #> ''{vacancy_off,others}''', org)) = '[]' then npass := npass + 1; else fails := fails || ('V3 who: ' || q || q2); end if;

  -- V4 While the question waits, nothing changed: a vacancy still waits for its approval and an offer above it waits too.
  v1 := pg_temp.as_user(ug, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  q := (select state from private.hr_vacancies where id = v1);
  perform pg_temp.as_user(uo2, format('select public.hr_decide_vacancy(%L, 1, true, null)', v1));
  a1 := pg_temp.as_user(ug, format('select public.hr_add_applicant(%L, %L)', v1, jsonb_build_object('name', 'Nora New', 'phone', '01632 960111', 'source', 'walked_in')))::uuid;
  q2 := pg_temp.as_user(ug, format(offer, a1, 1, d + 14));
  if q = 'asked' and q2 = '' and (select offer_state from private.hr_applicants where id = a1) = 'waiting' then npass := npass + 1; else fails := fails || ('V4 meanwhile: ' || q || q2); end if;

  -- V5 Nobody confirms their own, not even saying that they are alone; nor does anybody without the right. One notice, without a name.
  q := pg_temp.as_user(uo, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)) || pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, true, ''vacancy_approval'')', org));
  q2 := left(pg_temp.as_user(uh, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)), 9) || left(pg_temp.as_user(ua, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)), 9)
     || left(pg_temp.as_user(uz, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)), 9);
  if q = 'ERR:42501 You asked for this, so somebody else confirms it.' || ask and q2 = repeat('ERR:P0002', 3) and (private.hr_settings_of(org)).vacancy_approval
     and (select array_agg(recipient_id) from public.notifications where organisation_id = org and kind = 'hr.second_off') = array[uo2]
     and not exists (select 1 from public.notifications where organisation_id = org and kind = 'hr.second_off' and title || body like '%Olga%') then npass := npass + 1; else fails := fails || ('V5 own: ' || q || q2); end if;

  -- V6 The two switches wait side by side, and an answer to one never touches the other.
  select version into ver from private.hr_settings where organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.hr_save_setup(%L, %L, ''{"pay_second_person": true}'')', org, ver));
  askp := pg_temp.as_user(uo2, format('select public.hr_ask_second_off(%L)', org))::uuid;
  j := pg_temp.as_user(uo, format('select public.hr_setup(%L)', org))::jsonb;
  q := pg_temp.as_user(uo, format('select public.hr_answer_second_off(%L, ''confirm'')', askp));
  if j #>> '{second_off,waiting,id}' = askp::text and j #>> '{vacancy_off,waiting,id}' = ask::text and (j #>> '{vacancy_off,waiting,mine}')::boolean and not (j #>> '{second_off,waiting,mine}')::boolean
     and q = '' and not (private.hr_settings_of(org)).pay_second_person and (private.hr_settings_of(org)).vacancy_approval
     and (select state from private.hr_second_off where id = ask) = 'waiting' then npass := npass + 1; else fails := fails || ('V6 both: ' || q || (j -> 'vacancy_off')::text); end if;

  -- V7 Refused: it stays on. Asked again and taken back: it stays on.
  q := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''refuse'')', ask));
  ask := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, false, ''vacancy_approval'')', org))::uuid;
  q := q || pg_temp.as_user(uo, format('select public.hr_answer_second_off(%L, ''take_back'')', ask));
  if q = '' and (private.hr_settings_of(org)).vacancy_approval then npass := npass + 1; else fails := fails || ('V7 kept: ' || q); end if;

  -- V8 Confirmed by the other one: off, a new version so an open page can't save over it, the approvers told, the log names the choice, not one person.
  delete from public.notifications where organisation_id = org;
  ask := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, false, ''vacancy_approval'')', org))::uuid;
  select version into ver from private.hr_settings where organisation_id = org;
  q := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', ask));
  if q = '' and not (private.hr_settings_of(org)).vacancy_approval and (private.hr_settings_of(org)).version = ver + 1
     and exists (select 1 from private.hr_second_off where id = ask and what = 'vacancy_approval' and state = 'confirmed' and asked_by = uo and decided_by = uo2 and not one_person)
     and (select array_agg(recipient_id order by recipient_id) from public.notifications where organisation_id = org and kind = 'hr.approval_off') = (select array_agg(u order by u) from unnest(array[uo, ua]) u)
     and (select detail from private.hr_access_log where organisation_id = org and action = 'save_setup' and actor_id = uo2 order by id desc limit 1) = '{"changed": ["vacancy_approval"]}'
     and (select detail from private.hr_access_log where organisation_id = org and action = 'ask_second_off' order by id desc limit 1) = '{"changed": ["vacancy_approval"]}' then npass := npass + 1;
  else fails := fails || ('V8 confirmed: ' || q); end if;

  -- V9 While it is off a vacancy opens at once and an offer doesn't wait. One person, HR too, switches it on again; the old answer never counts again.
  v2 := pg_temp.as_user(ug, format('select public.hr_ask_vacancy(%L, null, null, %L)', org, pay))::uuid;
  a2 := pg_temp.as_user(ug, format('select public.hr_add_applicant(%L, %L)', v2, jsonb_build_object('name', 'Omar Off', 'phone', '01632 960112', 'source', 'walked_in')))::uuid;
  q := pg_temp.as_user(ug, format(offer, a2, 1, d + 14)) || (select state from private.hr_vacancies where id = v2) || coalesce((select offer_state from private.hr_applicants where id = a2), 'none') || pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, false, ''vacancy_approval'')', org));
  q2 := pg_temp.as_user(uh, format('select public.hr_save_setup(%L, %L, ''{"vacancy_approval": true}'')', org, ver + 1)) || pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', ask));
  if q like 'opennoneERR:P0001%off already%' and q2 like '{%ERR:P0001%' and (private.hr_settings_of(org)).vacancy_approval then npass := npass + 1; else fails := fails || ('V9 again: ' || q || q2); end if;

  -- V10 On again: what was written meanwhile can't go out; saved again, it waits.
  q := pg_temp.as_user(ug, format('select public.hr_hire(%L, 2, %L, %L, %L, ''{}'', false)', a2, 'omar-' || sfx || '@example.test', (select id from public.roles where organisation_id = org and key = 'team_member'), repeat('3', 64)));
  q2 := pg_temp.as_user(ug, format(offer, a2, 2, d + 14));
  if q like 'ERR:P0001 Nobody approved this vacancy%' and q2 = '' and (select offer_state from private.hr_applicants where id = a2) = 'waiting' then npass := npass + 1; else fails := fails || ('V10 meanwhile: ' || q || q2); end if;

  -- V11 Nobody else can confirm: the person is asked first, does it alone, and the record says so for good.
  j := pg_temp.as_user(uz, format('select public.hr_setup(%L) -> ''vacancy_off''', orgz))::jsonb;
  q := pg_temp.as_user(uz, format('select public.hr_ask_second_off(%L, false, ''vacancy_approval'')', orgz));
  q2 := pg_temp.as_user(uz, format('select public.hr_ask_second_off(%L, true, ''vacancy_approval'')', orgz));
  if j -> 'others' = '[]' and q like 'ERR:P0001%Nobody else%' and q2 not like 'ERR%' and not (private.hr_settings_of(orgz)).vacancy_approval
     and exists (select 1 from private.hr_second_off where organisation_id = orgz and what = 'vacancy_approval' and state = 'confirmed' and one_person and asked_by = uz and decided_by = uz)
     and exists (select 1 from private.hr_access_log where organisation_id = orgz and action = 'save_setup' and (detail ->> 'one_person')::boolean) then npass := npass + 1;
  else fails := fails || ('V11 alone: ' || j::text || q || q2); end if;

  -- V12 No direct write reaches the setting or the questions, and no other function switches an approval off; visitors can't call it.
  q := left(pg_temp.as_user(uo, format('update private.hr_settings set vacancy_approval = false where organisation_id = %L', org)), 9)
    || left(pg_temp.as_user(uo, format('update private.hr_second_off set state = ''confirmed'' where organisation_id = %L', org)), 9);
  select count(*) into n from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['private.hr_settings', 'private.hr_second_off']) t, unnest(array['insert', 'update', 'delete']) p where has_table_privilege(r, t, p);
  select string_agg(p.proname, ',' order by p.proname) into q2 from pg_proc p where p.prosrc ~ 'update private\.hr_settings';
  if q = repeat('ERR:42501', 2) and n = 0 and q2 = 'hr_save_setup,hr_second_off_do' and not has_function_privilege('anon', 'public.hr_ask_second_off(uuid, boolean, text)', 'execute')
     and (select count(*) from pg_proc where proname = 'hr_ask_second_off') = 1 then npass := npass + 1; else fails := fails || ('V12 roads: ' || q || n || q2); end if;

  if cardinality(fails) > 0 then raise exception 'VACANCY APPROVAL OFF TESTS FAILED (%/12): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'VACANCY APPROVAL OFF TESTS PASSED (%/12)', npass;
end;
$t$;
