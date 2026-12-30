-- Taventra Hub · Switching off "Pay changes need a second person" takes two people (owner decision of 30/12/2026, 20270118030010).
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "PAY SECOND OFF TESTS PASSED (12/12)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); fails text[] := '{}'; npass int := 0; q text; q2 text; n int; j jsonb; ask uuid; ver int;
  -- two owners, HR (may not approve), approver of one property only, team member, owner of another business
  uo uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  org uuid; orgz uuid; loc uuid; m uuid; who record; f text;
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
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uo2, uh, ua, us, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'SO A', 'so-a-' || sfx))::uuid;
  orgz := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'SO B', 'so-b-' || sfx))::uuid;
  perform set_config('request.jwt.claims', '', true);
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', x.key, 'manual' from public.modules x, unnest(array[org, orgz]) o where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select o, x.key from public.modules x, unnest(array[org, orgz]) o where x.status = 'available' on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'so_ok', 'Approver, one property');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, k from public.roles r, unnest(array['hr.view', 'hr.approve']) k where r.organisation_id = org and r.key = 'so_ok';
  for who in select * from (values (uo2, 'owner', 'Olive Second'), (uh, 'hr_payroll', 'Hana Hr'), (ua, 'so_ok', 'Alex Approver'), (us, 'team_member', 'Sam Staff')) x(u, k, nm) loop
    insert into public.memberships (organisation_id, user_id, role_id) select org, who.u, r2.id from public.roles r2 where r2.organisation_id = org and r2.key = who.k returning id into m;
    if who.k in ('so_ok', 'team_member') then insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, m, loc); end if;
    update public.profiles set full_name = who.nm, preferred_name = null where id = who.u;
  end loop;
  update public.profiles set full_name = 'Olga Owner' where id = uo;

  -- D1 One person switches it on, HR too.
  q := pg_temp.as_user(uh, format('select public.hr_save_setup(%L, 0, ''{"pay_second_person": true}'')', org));
  if q not like 'ERR%' and (private.hr_settings_of(org)).pay_second_person then npass := npass + 1; else fails := fails || ('D1 on: ' || q); end if;

  -- D2 Nobody switches it off alone by saving set-up, whatever they hold; saving it as it is, or other choices, still works.
  select version into ver from private.hr_settings where organisation_id = org;
  q := pg_temp.as_user(uo, format('select public.hr_save_setup(%L, %L, ''{"pay_second_person": false}'')', org, ver));
  q2 := pg_temp.as_user(uo, format('select public.hr_save_setup(%L, %L, ''{"pay_second_person": true, "thanks_seen_by": "team"}'')', org, ver));
  if q like 'ERR:P0001%two people%' and q2 not like 'ERR%' and (private.hr_settings_of(org)).pay_second_person then npass := npass + 1; else fails := fails || ('D2 off alone: ' || q || q2); end if;

  -- D3 Only somebody who may approve, for the whole business, with two-step sign-in, asks. The page says who can confirm.
  q := '';
  foreach f in array array['ua', 'uh', 'us', 'uz'] loop
    q := q || left(pg_temp.as_user(case f when 'ua' then ua when 'uh' then uh when 'us' then us else uz end, format('select public.hr_ask_second_off(%L)', org)), 9);
  end loop;
  q := q || left(pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L)', org), 'aal1'), 9);
  j := pg_temp.as_user(uo, format('select public.hr_setup(%L) -> ''second_off''', org))::jsonb;
  if q = repeat('ERR:42501', 5) and j -> 'others' = '["Olive Second"]' and (j ->> 'can_ask')::boolean and j -> 'waiting' = 'null'
     and not (pg_temp.as_user(uh, format('select public.hr_setup(%L) -> ''second_off''', org))::jsonb ->> 'can_ask')::boolean
     and pg_temp.as_user(ua, format('select public.hr_setup(%L) -> ''second_off'' -> ''others''', org)) = '[]' then npass := npass + 1; else fails := fails || ('D3 who: ' || q || j::text); end if;

  -- D4 Asking changes nothing yet, tells the other person once without a name or an amount, and asking twice is one question.
  ask := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L)', org))::uuid;
  q := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L)', org));
  select string_agg(recipient_id::text || title || coalesce(body, ''), '|') into q2 from public.notifications where organisation_id = org and kind = 'hr.second_off';
  if q = ask::text and (private.hr_settings_of(org)).pay_second_person and q2 like uo2::text || '%' and q2 not like '%|%' and q2 not like '%Olga%' then npass := npass + 1; else fails := fails || ('D4 asked: ' || q || ' ' || coalesce(q2, '')); end if;

  -- D5 Nobody confirms their own, not even saying that they are alone; nor does anybody without the right.
  q := pg_temp.as_user(uo, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)) || pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L, true)', org));
  q2 := left(pg_temp.as_user(uh, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)), 9) || left(pg_temp.as_user(ua, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)), 9)
     || left(pg_temp.as_user(uz, format('select public.hr_answer_second_off(%L, ''confirm'')', ask)), 9) || left(pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', ask), 'aal1'), 9);
  if q like 'ERR:42501%somebody else%' and q2 = repeat('ERR:P0002', 4) and (private.hr_settings_of(org)).pay_second_person then npass := npass + 1; else fails := fails || ('D5 own: ' || q || q2); end if;

  -- D6 Refused: it stays on and the person who asked is told. A closed question can't be answered again.
  q := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''refuse'')', ask));
  q2 := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', ask));
  select count(*) into n from public.notifications where organisation_id = org and kind = 'hr.second_off' and recipient_id = uo;
  if q = '' and q2 like 'ERR:P0001%' and n = 1 and (private.hr_settings_of(org)).pay_second_person then npass := npass + 1; else fails := fails || ('D6 refused: ' || q || q2 || n); end if;

  -- D7 Taken back by the person who asked, not by the other one.
  ask := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L)', org))::uuid;
  q := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''take_back'')', ask));
  q2 := pg_temp.as_user(uo, format('select public.hr_answer_second_off(%L, ''take_back'')', ask));
  if q like 'ERR:42501%' and q2 = '' and (private.hr_settings_of(org)).pay_second_person then npass := npass + 1; else fails := fails || ('D7 back: ' || q || q2); end if;

  -- D8 A question of somebody who may no longer ask is not confirmed.
  ask := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L)', org))::uuid;
  update public.memberships set status = 'suspended' where organisation_id = org and user_id = uo;
  q := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', ask));
  update public.memberships set status = 'active' where organisation_id = org and user_id = uo;
  if q like 'ERR:P0001%' and (private.hr_settings_of(org)).pay_second_person then npass := npass + 1; else fails := fails || ('D8 gone: ' || q); end if;

  -- D9 Confirmed by the other one: off, a new version, the others who may approve are told, the log says so, and the record is not marked as one person.
  select version into ver from private.hr_settings where organisation_id = org;
  q := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', ask));
  if q = '' and not (private.hr_settings_of(org)).pay_second_person and (private.hr_settings_of(org)).version = ver + 1
     and exists (select 1 from private.hr_second_off where id = ask and state = 'confirmed' and asked_by = uo and decided_by = uo2 and not one_person)
     and (select array_agg(recipient_id order by recipient_id) from public.notifications where organisation_id = org and kind = 'hr.approval_off') = (select array_agg(u order by u) from unnest(array[uo, ua]) u)
     and exists (select 1 from private.hr_access_log where organisation_id = org and action = 'save_setup' and actor_id = uo2 and detail -> 'changed' ? 'pay_second_person') then npass := npass + 1;
  else fails := fails || ('D9 confirmed: ' || q); end if;

  -- D10 Off already: nothing to ask. One person switches it on again, and an old answer never counts for the next time.
  q := pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L)', org));
  perform pg_temp.as_user(uo, format('select public.hr_save_setup(%L, %L, ''{"pay_second_person": true}'')', org, ver + 1));
  q2 := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', ask));
  if q like 'ERR:P0001%' and q2 like 'ERR:P0001%' and (private.hr_settings_of(org)).pay_second_person then npass := npass + 1; else fails := fails || ('D10 again: ' || q || q2); end if;

  -- D11 Nobody else can confirm (as for budgets and big purchases): the person is asked first, does it alone, and the record says so for good.
  perform pg_temp.as_user(uz, format('select public.hr_save_setup(%L, 0, ''{"pay_second_person": true}'')', orgz));
  j := pg_temp.as_user(uz, format('select public.hr_setup(%L) -> ''second_off''', orgz))::jsonb;
  q := pg_temp.as_user(uz, format('select public.hr_ask_second_off(%L)', orgz));
  q2 := pg_temp.as_user(uz, format('select public.hr_ask_second_off(%L, true)', orgz));
  if j -> 'others' = '[]' and q like 'ERR:P0001%Nobody else%' and q2 not like 'ERR%' and not (private.hr_settings_of(orgz)).pay_second_person
     and exists (select 1 from private.hr_second_off where organisation_id = orgz and state = 'confirmed' and one_person and asked_by = uz and decided_by = uz) then npass := npass + 1;
  else fails := fails || ('D11 alone: ' || j::text || q || q2); end if;

  -- D12 Nobody reads or writes the table directly, and visitors can't call the functions.
  if not has_table_privilege('authenticated', 'private.hr_second_off', 'select') and not has_table_privilege('anon', 'private.hr_second_off', 'select')
     and not has_function_privilege('anon', 'public.hr_ask_second_off(uuid, boolean, text)', 'execute') and not has_function_privilege('anon', 'public.hr_answer_second_off(uuid, text)', 'execute')
     and (select relrowsecurity from pg_class where oid = 'private.hr_second_off'::regclass) then npass := npass + 1; else fails := fails || 'D12 grants'::text; end if;

  if cardinality(fails) > 0 then raise exception 'PAY SECOND OFF TESTS FAILED (%/12): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'PAY SECOND OFF TESTS PASSED (%/12)', npass;
end;
$t$;
