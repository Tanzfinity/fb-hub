-- Taventra Hub · HR and pay follow property limits (owner approved 29/12/2026). Migrations
-- 20270115200080 to 20270115200100. Someone limited to certain properties, with an HR or pay permission
-- and two-step sign-in, reaches only the people who work there. Every public hr_, pay_ and payroll
-- function is in the list below; L1 fails when a new one is missing, so that the rule is not forgotten.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "HR PROPERTY LIMITS TESTS PASSED (18/18)". Development database only.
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
    'pay_set_rate', 'public.pay_set_rate(%1$L, ''hourly'', 1400, current_date + 1)',
    -- HR papers (20270117): %4 a draft letter of the person, %5 a sent one, %6 a hold, %7 the code of the draft
    'hr_hold_records', 'public.hr_hold_records(%1$L, ''A claim is open'')',
    'hr_release_hold', '(select ''x'' from public.hr_release_hold(%6$L))',
    'hr_save_letter', 'public.hr_save_letter(null, %1$L, ''contract'', ''{"title": "Contract", "employer": "Hotel A"}'', null)',
    'hr_delete_draft', '(select ''x'' from public.hr_delete_draft(%4$L))',
    'hr_letter', 'public.hr_letter(%4$L)',
    'hr_send_letter', 'public.hr_send_letter(%4$L, %7$L)',
    'hr_take_back_letter', '(select ''x'' from public.hr_take_back_letter(%5$L))',
    'hr_letter_say', '(select ''x'' from public.hr_letter_say(%5$L, ''An answer''))',
    'hr_give_statement', 'public.hr_give_statement(%3$L, array[%1$L]::uuid[], ''paper'', current_date)',
    -- Pay (20270117040300-0500): %8 a pay request that waits, %9 a request for the tips record, %10 a benefit
    'pay_ask', 'public.pay_ask(%1$L, ''bonus'', 5000, current_date, ''Summer season'')',
    'pay_change_request', '(select ''x'' from public.pay_change_request(%8$L, 1, 6000, current_date, ''Summer season''))',
    'pay_withdraw', '(select ''x'' from public.pay_withdraw(%8$L, 1))',
    'pay_answer_tip_request', 'public.pay_answer_tip_request(%9$L)',
    'hr_set_benefit_member', '(select ''x'' from public.hr_set_benefit_member(%10$L, %1$L, ''{"state": "joined", "on_date": "2027-01-05"}''))');
  -- Lists: only the people the caller covers.
  lists jsonb := jsonb_build_object(
    'pay_current', 'public.pay_current(%1$L)',
    'pay_rate_changes', 'public.pay_rate_changes(%1$L, current_date - 1, current_date + 1)',
    'payroll_export', 'public.payroll_export(%1$L, current_date - 20, current_date, null)',
    'hr_documents_overview', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_documents_overview(%1$L)) x)',
    'payroll_checks', 'public.payroll_checks(%1$L, current_date - 20, current_date, null)',
    'hr_access_log_list', '(select l.member_name as membership_id from public.hr_access_log_list(%1$L, 500) l where l.member_name <> '''')',
    'hr_letters_list', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_letters_list(%1$L)) x)',
    'hr_unsigned', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_unsigned(%1$L)) x)',
    'hr_holds_list', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_holds_list(%1$L)) x)',
    'hr_statement_list', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.hr_statement_list(%1$L) -> ''people'') x)',
    'pay_requests', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.pay_requests(%1$L)) x)',
    'pay_tips', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_array_elements(public.pay_tips(%1$L) -> ''requests'') x)',
    'hr_benefits', '(select (x ->> ''membership_id'')::uuid as membership_id from jsonb_path_query(public.hr_benefits(%1$L), ''$.benefits[*].members[*]'') x)');
  -- Only the person's own (L17): %1 the business, %2 a letter sent to somebody else.
  own jsonb := jsonb_build_object(
    'hr_my_letters', 'public.hr_my_letters(%1$L)', 'hr_my_statement', 'public.hr_my_statement(%1$L)', 'hr_my_letter', 'public.hr_my_letter(%2$L)',
    'hr_sign_letter', '(select ''x'' from public.hr_sign_letter(%2$L, ''x'', ''A Name''))', 'hr_refuse_letter', '(select ''x'' from public.hr_refuse_letter(%2$L))',
    'hr_my_benefits', 'public.hr_my_benefits(%1$L)', 'pay_my_tips', 'public.pay_my_tips(%1$L)', 'pay_my_bonuses', 'public.pay_my_bonuses(%1$L)');
  -- About the whole business, nobody's record (L18): saving needs every property; templates and choices are open to HR.
  whole jsonb := jsonb_build_object(
    'hr_save_setup', 'public.hr_save_setup(%1$L, 0, ''{"service_reminder": true}'')',
    'hr_save_union_details', 'public.hr_save_union_details(%1$L, 1, ''Hotel A Ltd'', ''[]'', ''[]'')',
    'hr_setup', 'public.hr_setup(%1$L)', 'hr_letter_templates', 'public.hr_letter_templates(%1$L)',
    'hr_save_letter_template', '(select ''x'' from public.hr_save_letter_template(%1$L, ''A template'', ''contract'', ''{"title": "Contract", "employer": "Hotel A"}''))',
    'pay_file_layout', 'public.pay_file_layout(%1$L)', 'pay_second_person', 'public.pay_second_person(%1$L)', 'pay_save_file_layout', '(select ''x'' from public.pay_save_file_layout(%1$L, null, ''[]''))',
    'pay_save_tip_policy', 'public.pay_save_tip_policy(%1$L, ''Tips'', null, current_date - 9, current_date - 5, ''Most people chose hours.'', current_date, current_date + 900)',
    'hr_save_benefit', 'public.hr_save_benefit(%1$L, null, null, ''{"kind": "meals", "name": "Meals on shift"}'')');
  -- About a payroll file, a property's tips, a band or a decision: their limits are in pay_runs_test (W8), pay_tips_test (T5, T11, T13),
  -- pay_bands_test (C2, C5, C8) and pay_requests_test (B6).
  elsewhere text[] := '{pay_make_run,pay_runs,pay_run,pay_run_file,pay_take_back_run,pay_extras_waiting,pay_bands,pay_save_band,pay_remove_band,pay_save_market,pay_decide,pay_tips_start,pay_tips_period,pay_tips_save,pay_tips_reopen,pay_tips_drop,pay_tips_paid,pay_save_tip_points,pay_ask_tip_record,pay_write_tip_request}';
  ben uuid;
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
    -- A first day from 01/01/2027: the union statement can be given on any day the suite runs.
    insert into public.memberships (organisation_id, user_id, role_id, starts_on)
    select org, who.u, r.id, date '2027-01-01' from public.roles r where r.organisation_id = org and r.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m, x from unnest(who.l) x;
    -- The access log gives names, not ids: here the name is the id.
    update public.profiles set full_name = m::text where id = who.u;
    perform pg_temp.as_user(uo, format('select public.pay_set_rate(%L, ''hourly'', 1300, %L)', m, d - 30));
    insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime)
    values (org, m, 'other', 'Contract', org || '/' || m || '/' || gen_random_uuid() || '.pdf', 'application/pdf');
    insert into storage.objects (bucket_id, name) select 'staff-docs', path from private.staff_documents where membership_id = m;
    insert into storage.objects (bucket_id, name) values ('staff-docs', org || '/' || m || '/' || gen_random_uuid() || '.pdf');
    insert into private.hr_letters (organisation_id, membership_id, kind, content) values (org, m, 'contract', '{"title": "Draft"}');
    insert into private.hr_letters (organisation_id, membership_id, kind, content, fingerprint, state, sent_at, signed_for_by) values (org, m, 'contract', '{"title": "Sent"}', 'x', 'sent', now(), 'HR');
    insert into private.hr_holds (organisation_id, membership_id, reason, released_at) values (org, m, 'Ended', now());
    insert into private.pay_requests (organisation_id, membership_id, kind, pence, from_on, reason) values (org, m, 'bonus', 4000, d, 'Summer season');
    insert into private.tip_requests (organisation_id, membership_id, from_month, to_month, asked_on) values (org, m, date_trunc('month', d), date_trunc('month', d), d);
    insert into private.hr_benefits (organisation_id, kind, name) select org, 'meals', 'Meals' where ben is null returning id into q;
    ben := coalesce(ben, q::uuid);
    insert into private.hr_benefit_members (organisation_id, benefit_id, membership_id, kind, state, on_date) values (org, ben, m, 'meals', 'offered', d);
  end loop;
  perform pg_temp.as_user(uo, format('select public.hr_save_union_details(%L, 0, ''Hotel A'', ''[]'', ''[]'')', org));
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
  where n.nspname = 'public' and p.proname ~ '^(hr|pay|payroll)_' and not calls || lists || own || whole ? p.proname and p.proname <> all (elsewhere);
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
        q := pg_temp.try_as(who.u, 'select (' || format(f.value, m, (select id from private.staff_documents where membership_id = m), org,
          (select id from private.hr_letters where membership_id = m and state = 'draft'), (select id from private.hr_letters where membership_id = m and state = 'sent'),
          (select id from private.hr_holds where membership_id = m), (select private.hr_letter_print(l) from private.hr_letters l where l.membership_id = m and l.state = 'draft'),
          (select id from private.pay_requests where membership_id = m), (select id from private.tip_requests where membership_id = m), ben) || ')::text', who.aal);
        -- These tell another business the same as for nobody (same_answer_test).
        if q <> (case when who.what like 'L7%' and f.key in ('hr_documents_list', 'hr_add_document', 'hr_open_document', 'hr_remove_document',
                       'pay_ask', 'pay_change_request', 'pay_withdraw', 'pay_answer_tip_request', 'hr_set_benefit_member')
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

  insert into private.hr_holds (organisation_id, membership_id, reason) select org, x.id, 'A claim' from public.memberships x where x.organisation_id = org;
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

  -- L17 A person's own pages never open somebody else's letter, not even for HR of their property or an owner.
  v := '';
  for f in select c.key, c.value from jsonb_each_text(own) c loop
    foreach m in array array[m1, m2] loop
      q := (case when f.value like '%2$L%' then 'ERR:42501' else 'ok' end);
      if pg_temp.try_as(uh, 'select (' || format(f.value, org, (select id from private.hr_letters where membership_id = m and state = 'sent')) || ')::text') <> q
         or pg_temp.try_as(uo, 'select (' || format(f.value, org, (select id from private.hr_letters where membership_id = m and state = 'sent')) || ')::text') <> q then v := v || ' ' || f.key; end if;
    end loop;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('L17 own only:' || v); end if;

  -- L18 Choices for the whole business are saved only by somebody with every property. HR set-up names nobody to the others.
  v := '';
  for f in select c.key, c.value from jsonb_each_text(whole) c loop
    q := pg_temp.try_as(uh, 'select (' || format(f.value, org) || ')::text') || pg_temp.try_as(uo, 'select (' || format(f.value, org) || ')::text')
      || pg_temp.try_as(uz, 'select (' || format(f.value, org) || ')::text');
    if q <> (case when f.key in ('hr_save_setup', 'hr_save_union_details', 'pay_save_file_layout', 'pay_save_tip_policy', 'hr_save_benefit') then 'ERR:42501' else 'ok' end) || 'okERR:42501' then v := v || ' ' || f.key || '=' || q; end if;
  end loop;
  q := pg_temp.as_user(uh, format('select (s -> ''people'')::text || (s -> ''readers'')::text from public.hr_setup(%L) s', org));
  if v = '' and q = '[][]' then npass := npass + 1; else fails := fails || ('L18 whole business:' || v || ' ' || q); end if;

  if cardinality(fails) > 0 then
    raise exception 'HR PROPERTY LIMITS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || ');
  end if;
  raise exception 'HR PROPERTY LIMITS TESTS PASSED (%/18)', npass;
end
$t$;
