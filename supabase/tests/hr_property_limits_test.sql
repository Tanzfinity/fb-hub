-- Taventra Hub · HR and pay follow property limits (owner approved 29/12/2026). Migrations
-- 20270115200080 to 20270115200100. Someone limited to certain properties, with an HR or pay permission
-- and two-step sign-in, reaches only the people who work there. Every public hr_, pay_ and payroll
-- function is in the list below; L1 fails when a new one is missing, so that the rule is not forgotten.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "HR PROPERTY LIMITS TESTS PASSED (16/16)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; v text; q text; npass int := 0; fails text[] := '{}'; who record; f record; r_hr uuid;
  -- Owner; HR for the hotel; HR role with no property; people: hotel, inn, both, none, lent to the hotel
  -- from the inn; owner of another business.
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u12 uuid := gen_random_uuid(); u0 uuid := gen_random_uuid();
  ul uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  m1 uuid; m2 uuid; m12 uuid; m0 uuid; ml uuid; mh uuid; mn uuid; m uuid;
  d date := (now() at time zone 'Europe/London')::date;
  -- Functions about one person or one document: the call, and whether it leaves things as they were.
  calls jsonb := jsonb_build_object(
    'hr_get_personal', 'public.hr_get_personal(%1$L)',
    'hr_reveal_ni', 'public.hr_reveal_ni(%1$L)',
    'hr_save_personal', 'public.hr_save_personal(%1$L, ''{"town": "Leeds"}'', null)',
    'hr_documents_list', 'public.hr_documents_list(%1$L)',
    'hr_add_document', 'public.hr_add_document(%1$L, ''contract'', ''A contract'', ''%3$s/%1$s/'' || gen_random_uuid() || ''.pdf'', null)',
    'hr_open_document', 'public.hr_open_document(%2$L)',
    'hr_remove_document', 'public.hr_remove_document(%2$L)',
    'pay_history', '(select count(*) from public.pay_history(%1$L))',
    'pay_rate_minimum', '(select count(*) from public.pay_rate_minimum(%1$L, 1300, current_date))',
    'pay_set_rate', 'public.pay_set_rate(%1$L, ''hourly'', 1400, current_date + 1)');
  -- Lists: only the people the caller covers.
  lists jsonb := jsonb_build_object(
    'pay_current', 'public.pay_current(%1$L)',
    'pay_rate_changes', 'public.pay_rate_changes(%1$L, current_date - 1, current_date + 1)',
    'payroll_export', 'public.payroll_export(%1$L, current_date - 20, current_date, null)',
    'hr_documents_overview', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_documents_overview(%1$L)) x)',
    'payroll_checks', 'public.payroll_checks(%1$L, current_date - 20, current_date, null)',
    'hr_access_log_list', '(select l.member_name as membership_id from public.hr_access_log_list(%1$L, 500) l where l.member_name <> '''')');
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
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
  execute $f$
    create function pg_temp.try_as(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      begin
        r := pg_temp.as_user(p_uid, p_sql, p_aal);
        if r like 'ERR%' then return left(r, 9); end if;
        raise exception 'undo' using errcode = 'UU001';
      exception when sqlstate 'UU001' then return 'ok';
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hl-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uh, un, u1, u2, u12, u0, ul, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'HL A', 'hl-a-' || sfx))::uuid;
  perform pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'HL B', 'hl-b-' || sfx));
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o.id, 'module', x.key, 'manual' from public.modules x, public.organisations o
  where x.status = 'available' and o.slug in ('hl-a-' || sfx, 'hl-b-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key)
  select o.id, x.key from public.modules x, public.organisations o
  where x.status = 'available' and o.slug in ('hl-a-' || sfx, 'hl-b-' || sfx) on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'hl_hr', 'HR, some properties') returning id into r_hr;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_hr, k from unnest(array['hr.view', 'pay.manage', 'people.view', 'audit.view', 'staff.view', 'rota.view', 'rota.manage', 'departments.access_all']) k;
  for who in select * from (values (uh, 'hl_hr', array[loc]), (un, 'hl_hr', '{}'::uuid[]), (u1, 'team_member', array[loc]),
                                   (u2, 'team_member', array[loc2]), (u12, 'team_member', array[loc, loc2]),
                                   (u0, 'team_member', '{}'::uuid[]), (ul, 'team_member', array[loc2])) x(u, k, l)
  loop
    insert into public.memberships (organisation_id, user_id, role_id)
    select org, who.u, r.id from public.roles r where r.organisation_id = org and r.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m, x from unnest(who.l) x;
    -- The access log gives names, not ids: here the name is the id.
    update public.profiles set full_name = m::text where id = who.u;
    perform pg_temp.as_user(uo, format('select public.pay_set_rate(%L, ''hourly'', 1300, %L)', m, d - 30));
    insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime)
    values (org, m, 'contract', 'Contract', org || '/' || m || '/' || gen_random_uuid() || '.pdf', 'application/pdf');
    insert into storage.objects (bucket_id, name) select 'staff-docs', path from private.staff_documents where membership_id = m;
    insert into storage.objects (bucket_id, name) values ('staff-docs', org || '/' || m || '/' || gen_random_uuid() || '.pdf');
  end loop;
  select id into mh from public.memberships where organisation_id = org and user_id = uh;
  select id into mn from public.memberships where organisation_id = org and user_id = un;
  select id into m1 from public.memberships where organisation_id = org and user_id = u1;
  select id into m2 from public.memberships where organisation_id = org and user_id = u2;
  select id into m12 from public.memberships where organisation_id = org and user_id = u12;
  select id into m0 from public.memberships where organisation_id = org and user_id = u0;
  select id into ml from public.memberships where organisation_id = org and user_id = ul;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, added_from_elsewhere) values (org, ml, loc, true);
  -- One day of approved time and one waiting for everybody: a row in the export and one in the checks.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, case when x.id in (m2, ml) then loc2 else loc end, x.id, (d - 3) + time '09:00', (d - 3) + time '14:00', 'manager', 'approved', 0
  from public.memberships x where x.organisation_id = org;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, case when x.id in (m2, ml) then loc2 else loc end, x.id, (d - 4) + time '09:00', (d - 4) + time '14:00', 'manager', 'completed', 0
  from public.memberships x where x.organisation_id = org;

  -- L1 Every hr_, pay_ and payroll function is checked below.
  select string_agg(distinct p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname ~ '^(hr|pay|payroll)_' and not calls ? p.proname and not lists ? p.proname;
  if v is null then npass := npass + 1; else fails := fails || ('L1 not in this suite: ' || v); end if;

  -- L2-L7 One person's record, function by function.
  for who in select * from (values
      ('L2 their own property', uh, array[m1, m12], 'ok', 'aal2'),
      ('L3 another property, no property, only lent', uh, array[m2, m0, ml], 'ERR:42501', 'aal2'),
      ('L4 every property', uo, array[m1, m2, m12, m0, ml], 'ok', 'aal2'),
      ('L5 no property of their own', un, array[m1, m2, m0], 'ERR:42501', 'aal2'),
      ('L6 one-step sign-in', uh, array[m1], 'ERR:42501', 'aal1'),
      ('L7 another business', uz, array[m1, m2], 'ERR:42501', 'aal2')) x(what, u, people, expected, aal)
  loop
    v := '';
    for f in select c.key, c.value from jsonb_each_text(calls) c loop
      foreach m in array who.people loop
        q := pg_temp.try_as(who.u, 'select (' || format(f.value, m, (select id from private.staff_documents where membership_id = m), org) || ')::text', who.aal);
        -- The four staff document functions tell another business the same as for nobody (same_answer_test).
        if q <> (case when who.what like 'L7%' and f.key in ('hr_documents_list', 'hr_add_document', 'hr_open_document', 'hr_remove_document')
                     then 'ERR:P0002' else who.expected end) then v := v || ' ' || f.key || '=' || q; end if;
      end loop;
    end loop;
    if v = '' then npass := npass + 1; else fails := fails || (who.what || ':' || v); end if;
  end loop;

  -- L8 Your own record is as before, with one-step sign-in and whatever your role.
  v := '';
  foreach q in array array['hr_get_personal', 'hr_reveal_ni', 'hr_save_personal', 'hr_documents_list', 'hr_open_document', 'pay_history'] loop
    v := v || pg_temp.try_as(u2, 'select (' || format(calls ->> q, m2, (select id from private.staff_documents where membership_id = m2), org) || ')::text', 'aal1');
  end loop;
  if v = repeat('ok', 6) then npass := npass + 1; else fails := fails || ('L8 own record ' || v); end if;

  -- L9-L11 The lists.
  v := '';
  for f in select c.key, c.value from jsonb_each_text(lists) c loop
    q := pg_temp.as_user(uh, 'select string_agg(distinct x.membership_id::text, '','') from ' || format(f.value, org) || ' x where x.membership_id is not null');
    if q = '' or q like 'ERR%' or not q like '%' || m1 || '%' or not q like '%' || m12 || '%'
       or q like '%' || m2 || '%' or q like '%' || m0 || '%' or q like '%' || ml || '%' then v := v || ' ' || f.key || '=' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L9 limited lists:' || v); end if;
  v := '';
  for f in select c.key, c.value from jsonb_each_text(lists) c loop
    q := pg_temp.as_user(uo, 'select string_agg(distinct x.membership_id::text, '','') from ' || format(f.value, org) || ' x where x.membership_id is not null');
    if not (q like '%' || m1 || '%' and q like '%' || m2 || '%' and q like '%' || m0 || '%' and q like '%' || ml || '%') then v := v || ' ' || f.key || '=' || q; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L10 whole lists:' || v); end if;
  -- One property at a time: their own only.
  q := '';
  foreach v in array array['payroll_export', 'payroll_checks'] loop
    q := q || pg_temp.try_as(uh, format('select count(*) from public.%I(%L, current_date - 20, current_date, %L)', v, org, loc))
           || pg_temp.try_as(uh, format('select count(*) from public.%I(%L, current_date - 20, current_date, %L)', v, org, loc2))
           || pg_temp.try_as(uo, format('select count(*) from public.%I(%L, current_date - 20, current_date, %L)', v, org, loc2));
  end loop;
  if q = 'okERR:42501okokERR:42501ok' then npass := npass + 1; else fails := fails || ('L11 one property ' || q); end if;

  -- L12-L13 The stored files follow the list of documents.
  q := pg_temp.as_user(uh, format('select string_agg(distinct split_part(name, ''/'', 2), '','') from storage.objects where bucket_id = ''staff-docs'' and name like %L', org || '/%'));
  if q like '%' || m1 || '%' and q like '%' || m12 || '%' and not q like '%' || m2 || '%' and not q like '%' || m0 || '%' and not q like '%' || ml || '%' then npass := npass + 1;
  else fails := fails || ('L12 files ' || q); end if;
  q := pg_temp.try_as(uh, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', org || '/' || m1 || '/' || gen_random_uuid() || '.pdf'))
    || pg_temp.try_as(uh, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', org || '/' || m2 || '/' || gen_random_uuid() || '.pdf'))
    || pg_temp.try_as(uo, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning name', org || '/' || m2 || '/' || gen_random_uuid() || '.pdf'));
  if q = 'okERR:42501ok' then npass := npass + 1; else fails := fails || ('L13 uploads ' || q); end if;

  -- L14 The access log also keeps showing what they did themselves, about anyone.
  insert into private.hr_access_log (organisation_id, actor_id, membership_id, action) values (org, uh, m2, 'set_pay');
  q := pg_temp.as_user(uh, format('select count(*) from public.hr_access_log_list(%L, 500) l where l.member_name = %L', org, m2));
  if q = '1' then npass := npass + 1; else fails := fails || ('L14 log ' || q); end if;

  -- L15 The training report prices a training shift only for people they cover.
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, is_training)
  values (org, loc, m1, (d - 5) + time '09:00', (d - 5) + time '12:00', true), (org, loc, ml, (d - 5) + time '09:00', (d - 5) + time '12:00', true);
  q := pg_temp.as_user(uh, format('select string_agg(case x.membership_id when %L then ''own'' else ''lent'' end || (x.cost_pence is not null), '','' order by x.membership_id = %L) from public.training_report(%L, current_date - 20, current_date) x', m1, m1, org))
    || '|' || pg_temp.as_user(uo, format('select count(x.cost_pence) from public.training_report(%L, current_date - 20, current_date) x', org));
  if q = 'lentfalse,owntrue|2' then npass := npass + 1; else fails := fails || ('L15 training ' || q); end if;

  -- L16 The helpers are not for clients, except the set that the file policies need.
  if not has_function_privilege('authenticated', 'private.covers_person(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'private.hr_can_person(uuid, text)', 'execute')
     and not has_function_privilege('anon', 'private.rls_hr_people(text)', 'execute') then npass := npass + 1;
  else fails := fails || 'L16 helper grants'::text; end if;

  if cardinality(fails) > 0 then
    raise exception 'HR PROPERTY LIMITS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || ');
  end if;
  raise exception 'HR PROPERTY LIMITS TESTS PASSED (%/16)', npass;
end
$t$;
