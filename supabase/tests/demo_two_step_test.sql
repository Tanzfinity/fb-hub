-- Taventra Hub · Demos open without two-step sign-in, real businesses never do (owner decision of 30/12/2026, 20270118030050 to …070).
-- Also: the example business that visitors share is read-only for staff records, pay and finance, and no demo reaches another company.
-- LOCAL HARNESS AND CI ONLY: it moves the mark of the shared demo (rolled back); never run it on live.
-- Self-rolling-back. success → "DEMO TWO STEP TESTS PASSED (19/19)".
do $t$
declare
  -- Olga owns a real business and a demo; Dora only uses the demo; Dan is staff in it; Vera is the shared sign-in; Pat runs the Taventra Console and owns a demo
  uo uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  o_real uuid; o_demo uuid; o_shared uuid; o_pat uuid; m_shared uuid; m_demo uuid; m_other uuid; loc uuid; loc_real uuid; loc_shared uuid; r_staff uuid; r_owner uuid; c uuid; g uuid; l uuid; n int; v text; v2 text; k record;
  passed int := 0; fails text[] := '{}';
begin
  if exists (select 1 from private.showcase_demo s join auth.users u on u.id = s.login_user_id where u.email not like '%.test') then
    raise exception 'DEMO TWO STEP TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
  end if;
  execute $f$create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal1') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
      perform set_config('role', 'authenticated', true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  -- What a person may do, asked of the database itself: hr.view, pay.manage, hr.hire, hr.cases, finance, pay in finance
  execute $f$create function pg_temp.may(p_user uuid, p_org uuid, p_aal text default 'aal1') returns text language plpgsql as $b$
    declare o text := '';
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
      o := concat(private.hr_can(p_org, 'hr.view')::int, private.hr_can(p_org, 'pay.manage')::int, private.hr_can(p_org, 'hr.hire')::int, private.hr_can(p_org, 'hr.cases')::int,
        private.fin_can(p_org, 'finance.view')::int, private.fin_sees_pay(p_org)::int);
      perform set_config('request.jwt.claims', '', true);
      return o;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dt-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ud, us, uv, up]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  o_real := pg_temp.r(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Real hotel'')', 'DT Real', 'dt-real-' || sfx))::uuid;
  o_demo := pg_temp.r(ud, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Demo hotel'')', 'DT Demo', 'dt-demo-' || sfx))::uuid;
  o_shared := pg_temp.r(uv, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Shared hotel'')', 'DT Shared', 'dt-shared-' || sfx))::uuid;
  o_pat := pg_temp.r(up, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Pat hotel'')', 'DT Pat', 'dt-pat-' || sfx))::uuid;
  insert into private.platform_admins (user_id) values (up);
  update public.organisations set is_demo = true where id in (o_demo, o_shared, o_pat);
  -- Finance is left off in Dora's demo: Pat adds it further down
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[o_real, o_shared, o_pat]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[o_real, o_demo, o_shared, o_pat]) o cross join unnest(array['staff', 'rota', 'hr_pay', 'finance', 'pms', 'spa']) with ordinality m(m, i)
  where not (o = o_demo and m = 'finance') order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = o_demo;
  select id into loc_real from public.locations where organisation_id = o_real;
  select id into loc_shared from public.locations where organisation_id = o_shared;
  select id into r_owner from public.roles where organisation_id = o_demo and key = 'owner';
  select id into r_staff from public.roles where organisation_id = o_demo and key = 'team_member';
  insert into public.memberships (organisation_id, user_id, role_id) values (o_demo, uo, r_owner), (o_demo, us, r_staff);
  select id into m_demo from public.memberships where organisation_id = o_demo and user_id = us;
  select id into m_shared from public.memberships where organisation_id = o_shared and user_id = uv;
  insert into public.memberships (organisation_id, user_id, role_id) select o_shared, us, ro.id from public.roles ro where ro.organisation_id = o_shared and ro.key = 'team_member' returning id into m_other;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (o_demo, m_demo, loc);

  -- T1 a demo opens with the password alone, for whoever has the permission and the module
  v := pg_temp.may(ud, o_demo);
  if v = '111101' then passed := passed + 1; else fails := fails || ('T1 ' || v); end if;

  -- T2 the same person in a demo and in a real business: the real one still asks, and opens with the code
  v := concat_ws(' ', pg_temp.may(uo, o_demo), pg_temp.may(uo, o_real), pg_temp.may(uo, o_real, 'aal2'));
  if v = '111101 000000 111111' then passed := passed + 1; else fails := fails || ('T2 ' || v); end if;

  -- T3 permission, module and membership still count in a demo
  v := concat_ws(' ', pg_temp.may(us, o_demo), pg_temp.may(up, o_demo));
  if v = '000000 000000' then passed := passed + 1; else fails := fails || ('T3 ' || v); end if;

  -- T4 a module that the Console adds to a demo is there at once, without two-step
  v := pg_temp.r(up, format('select public.admin_grant_module(%L, ''finance'', null, null, null)', o_demo), 'aal2');
  if v not like 'ERR%' and pg_temp.may(ud, o_demo) = '111111' then passed := passed + 1; else fails := fails || ('T4 ' || v || ' ' || pg_temp.may(ud, o_demo)); end if;

  -- T5 the screens' own functions: open in the demo, closed in the real business
  v := '';
  for k in select * from (values ('hr_setup', 'select public.hr_setup(%L)'), ('hr_letters_list', 'select public.hr_letters_list(%L)'), ('pay_current', 'select count(*) from public.pay_current(%L)'),
      ('hr_access_log_list', 'select count(*) from public.hr_access_log_list(%L, 5)')) x(f, q) loop
    if pg_temp.r(uo, format(k.q, o_demo)) like 'ERR%' then v := concat_ws(' ', v, k.f, pg_temp.r(uo, format(k.q, o_demo))); end if;
    if pg_temp.r(uo, format(k.q, o_real)) not like 'ERR%' and pg_temp.r(uo, format(k.q, o_real)) not in ('0', '[]') then v := concat_ws(' ', v, k.f, 'open in the real business'); end if;
    if pg_temp.r(uo, format(k.q, o_real), 'aal2') like 'ERR%' then v := concat_ws(' ', v, k.f, 'shut with the code'); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('T5' || v); end if;

  -- T6 a demo that becomes a real business asks from that moment
  update public.organisations set is_demo = false where id = o_demo;
  v := concat_ws(' ', pg_temp.may(ud, o_demo), pg_temp.may(ud, o_demo, 'aal2'));
  update public.organisations set is_demo = true where id = o_demo;
  if v = '000000 111111' then passed := passed + 1; else fails := fails || ('T6 ' || v); end if;

  -- T7 nobody who signs in can mark a real business as a demo: not the owner, not the Console, not while creating one, and only the gate and the builder of the example business write it (buying a demo takes it off for good)
  v := concat_ws(' | ', pg_temp.r(uo, format('update public.organisations set is_demo = true where id = %L returning 1', o_real), 'aal2'),
    pg_temp.r(up, format('update public.organisations set is_demo = true where id = %L returning 1', o_real), 'aal2'),
    pg_temp.r(uo, format('insert into public.organisations (name, slug, is_demo) values (''x'', ''dt-x-%s'', true) returning 1', sfx), 'aal2'),
    pg_temp.r(up, format('select public.admin_set_demo(%L, ''extend'')', o_real), 'aal2'));
  select string_agg(p.proname, ',' order by p.proname) into v2 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname in ('public', 'private') and (p.prosrc ~* 'is_demo\s*:=' or p.prosrc ~* 'update\s+public\.organisations[^;]*set[^;]*is_demo\s*=\s*(true|false)' or p.prosrc ~* 'insert\s+into\s+public\.organisations\s*\([^)]*is_demo');
  if v like 'ERR 42501%| ERR 42501%| ERR 42501%| ERR P0001 This is not a demo workspace.' and v2 = 'admin_demo_bought,build_oakmere,organisation_access_gate'
    and not has_column_privilege('authenticated', 'public.organisations', 'is_demo', 'update') and not (select is_demo from public.organisations where id = o_real) then passed := passed + 1;
  else fails := fails || ('T7 ' || v || ' / ' || coalesce(v2, 'none')); end if;

  -- T8 an authenticator app never locks anybody out of a demo; it still guards the real business and the Console
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
  select gen_random_uuid(), u, 'phone', 'totp', 'verified', now(), now() from unnest(array[ud, uo, up]) u;
  v := concat_ws(' ', pg_temp.r(ud, 'select public.my_two_step_pending()'), pg_temp.r(uo, 'select public.my_two_step_pending()'), pg_temp.r(up, 'select public.my_two_step_pending()'),
    pg_temp.r(ud, format('select public.workspace_context(%L) ->> ''two_step_pending''', 'dt-demo-' || sfx)), pg_temp.r(uo, format('select public.workspace_context(%L) ->> ''two_step_pending''', 'dt-demo-' || sfx)),
    pg_temp.r(uo, format('select public.workspace_context(%L) ->> ''two_step_pending''', 'dt-real-' || sfx)), pg_temp.r(uo, format('select public.workspace_context(%L) ->> ''two_step_pending''', 'dt-real-' || sfx), 'aal2'),
    pg_temp.may(ud, o_demo));
  if v = 'false true true false false true false 111111' then passed := passed + 1; else fails := fails || ('T8 ' || v); end if;

  -- T9 the Console is not a demo: owning one opens nothing there
  v := concat_ws(' ', pg_temp.r(up, 'select private.is_platform_admin()'), pg_temp.r(up, 'select public.console_two_step()'), pg_temp.may(up, o_pat));
  if v = 'false verify 111111' then passed := passed + 1; else fails := fails || ('T9 ' || v); end if;

  -- T10 every place that still asks the session itself, and why. Anything new goes through private.two_step_ok(organisation) or is added here with a reason
  select string_agg(s.nspname || '.' || p.proname, ', ' order by s.nspname, p.proname) into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname in ('public', 'private') and (p.prosrc ~ 'session_is_aal2' or p.prosrc ~ '''aal''') and s.nspname || '.' || p.proname not in (
    'private.session_is_aal2',        -- reads the session
    'private.two_step_ok',            -- the one rule: the code, or a demo
    'private.two_step_pending',       -- whether a code is owed at all
    'private.is_platform_admin', 'private.check_reg_admin', 'private.require_demo_admin', 'public.console_two_step', -- the Taventra Console is not a demo
    'private.demo_hr', 'private.demo_finance', 'private.demo_finance_days', 'private.demo_finance_bills', 'private.demo_finance_xero'); -- build the example business
  select count(*) into n from pg_policy p where concat(pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) ~ 'aal';
  select string_agg(s.nspname || '.' || p.proname, ', ' order by s.nspname, p.proname) into v2 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where p.prosrc ~ 'two_step_pending' and s.nspname || '.' || p.proname not in ('private.two_step_pending', 'private.is_platform_admin', 'public.console_two_step',
    'private.two_step_ok',            -- an authenticator app of one''s own, in a business''s own workspace
    'private.two_step_owed',          -- not for people who only use demos
    'public.workspace_context');      -- not in the example business
  if v is null and v2 is null and n = 0 then passed := passed + 1; else fails := fails || format('T10 %s / %s / %s policies', v, v2, n); end if;

  -- T11 nothing leads from a demo to another company: no key, no signing secret, no live connection. A practice one works; a real business is as before
  update private.integration_providers set enabled = true, supports_webhooks = true where key in ('rezlynx', 'mock_payroll');
  v := '';
  for k in select * from (values (ud, o_demo, true), (uo, o_real, false)) x(u, o, demo) loop
    c := pg_temp.r(k.u, format('select public.integration_save_connection(%L, null, ''rezlynx'', ''{}'')', k.o), 'aal2')::uuid;
    if (pg_temp.r(k.u, format('select public.integration_set_credential(%L, ''secret'')', c), 'aal2') like 'ERR P0001 A demo%') <> k.demo then v := v || ' credential'; end if;
    if (pg_temp.r(k.u, format('select public.integration_rotate_webhook_secret(%L)', c), 'aal2') like 'ERR P0001 A demo%') <> k.demo then v := v || ' signing secret'; end if;
    if (pg_temp.r(k.u, format('select public.integration_set_status(%L, ''active'')', c), 'aal2') like 'ERR P0001 A demo%') <> k.demo then v := v || ' switched on'; end if;
    if pg_temp.r(k.u, format('select public.integration_delete_connection(%L)', c), case when k.demo then 'aal1' else 'aal2' end) <> '' then v := v || ' delete'; end if;
    c := pg_temp.r(k.u, format('select public.integration_save_connection(%L, null, ''mock_payroll'', ''{}'')', k.o), 'aal2')::uuid;
    if pg_temp.r(k.u, format('select public.integration_set_status(%L, ''active'')', c), 'aal2') <> '' then v := v || ' practice'; end if;
  end loop;
  if pg_temp.r(ud, format('select public.pms_save_connection(%L, ''practice'', null, null, null, null, null, 40)', loc)) like 'ERR%' then v := v || ' hotel practice'; end if;
  if pg_temp.r(ud, format('select public.pms_save_connection(%L, ''practice'', null, null, null, ''pw'', null, 40)', loc)) not like 'ERR P0001 A demo%' then v := v || ' hotel password'; end if;
  if pg_temp.r(ud, format('select public.pms_save_connection(%L, ''live'', ''s'', 1, ''o'', ''pw'', ''rezlynx_gateway'', 40)', loc)) not like 'ERR P0001 A demo%' then v := v || ' hotel live'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T11' || v); end if;

  -- T12 every table of staff records, pay and finance refuses writes in the shared demo, or is here with the reason
  select string_agg(q.relname, ', ' order by q.relname) into v from pg_class q
  where q.relnamespace = 'private'::regnamespace and q.relkind = 'r' and q.relname ~ '^(hr_|pay_|fin_|tip_|staff_|spa_consult)'
    and not exists (select 1 from pg_trigger t where t.tgrelid = q.oid and t.tgfoid = to_regproc('private.shared_demo_read_only')) and q.relname not in (
      'fin_lines', 'fin_employer_rates', 'hr_changes_rules', 'hr_log_actions', 'hr_partner_shape', 'hr_retention_kinds', 'hr_statements', -- Taventra's own lists, of no business
      'hr_access_log', 'hr_case_log', 'hr_changes_log',  -- written by reading; no words of a visitor
      'hr_case_tries',                                   -- counts wrong codes
      'fin_month_rows', 'fin_month_runs', 'fin_month_changes'); -- the month worked out from the records, also when somebody looks
  if v is null then passed := passed + 1; else fails := fails || ('T12 ' || v); end if;

  -- T13 the shared demo: reading works, and what a visitor writes is refused in plain words. A demo of one business can be written in
  insert into private.showcase_demo (login_user_id, organisation_id) values (uv, o_shared)
  on conflict (singleton) do update set login_user_id = excluded.login_user_id, organisation_id = excluded.organisation_id;
  v := '';
  for k in select * from (values
      ('personal', 'select public.hr_save_personal(%2$L, ''{"address_line1": "1 Real Street"}'', null)'),
      ('set-up', 'select public.hr_save_setup(%1$L, 0, ''{"parts": {}}'')'),
      ('finance', 'select public.fin_save_settings(%1$L, ''{}'')'),
      ('goal', 'select public.hr_add_goal(%1$L, ''person'', %2$L, null, null, ''Words of a visitor'', null, null)'),
      ('pay', 'select public.pay_set_rate(%3$L, ''hourly'', 1500, current_date, null)')) x(f, q) loop
    v2 := pg_temp.r(uv, format(k.q, o_shared, m_shared, m_other));
    if v2 not like 'ERR P0001 This example business is shared by many visitors%' then v := v || ' ' || k.f || ': ' || v2; end if;
  end loop;
  if pg_temp.r(uv, format('select public.hr_setup(%L)', o_shared)) like 'ERR%' or pg_temp.r(uv, format('select count(*) from public.pay_current(%L)', o_shared)) like 'ERR%'
    or pg_temp.r(uv, format('select public.hr_get_personal(%L)', m_shared)) like 'ERR%' then v := v || ' reading'; end if;
  v2 := concat(pg_temp.r(ud, format('select public.hr_save_personal(%L, ''{"address_line1": "1 Example Street"}'', null)', m_demo)),
    pg_temp.r(ud, format('select public.pay_set_rate(%L, ''hourly'', 1500, current_date, null)', m_demo)), pg_temp.r(ud, format('select public.hr_save_setup(%L, 0, ''{"parts": {}}'')', o_demo)));
  if v2 like '%ERR%' then v := v || ' trial demo: ' || v2; end if;
  v2 := concat_ws(' ', pg_temp.r(uv, format('select public.workspace_context(%L) ->> ''shared_demo''', 'dt-shared-' || sfx)), pg_temp.r(ud, format('select public.workspace_context(%L) ->> ''shared_demo''', 'dt-demo-' || sfx)),
    pg_temp.r(uo, format('select public.workspace_context(%L) ->> ''shared_demo''', 'dt-real-' || sfx)), pg_temp.r(uv, 'select public.my_sign_in_is_shared()'), pg_temp.r(ud, 'select public.my_sign_in_is_shared()'));
  if v2 <> 'true false false true false' then v := v || ' told: ' || v2; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T13' || v); end if;

  -- T14 inner tables are found through the record they belong to; the nightly jobs and the builder still write; opening one's own letter is not a change
  insert into private.hr_goals (organisation_id, level, membership_id, title, by_user, by_name) values (o_shared, 'person', m_shared, 'DT goal', uv, 'Vera') returning id into g;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v := '';
  for k in select * from (values ('insert', 'insert into private.hr_goal_updates (goal_id, from_person, by_user, by_name, body) values (%1$L, false, %2$L, ''Vera'', ''A few words'')'),
      ('update', 'update private.hr_goals set state = ''on_track'' where id = %1$L'), ('delete', 'delete from private.hr_goals where id = %1$L')) x(f, q) loop
    begin
      execute format(k.q, g, uv);
      raise exception 'written';
    exception when others then
      if sqlerrm not like 'This example business is shared by many visitors%' then v := v || format(' %s: %s', k.f, sqlerrm); end if;
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  insert into private.hr_goal_updates (goal_id, from_person, by_name, body) values (g, false, 'A job', 'A few words');
  if not exists (select 1 from private.hr_goal_updates where goal_id = g and by_name = 'A job') then v := v || ' the job'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T14' || v); end if;

  -- T15 no file goes up there either; in another demo it does
  v := concat_ws(' ', pg_temp.r(uv, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning 1', o_shared || '/' || m_shared || '/' || gen_random_uuid() || '.pdf')),
    pg_temp.r(ud, format('insert into storage.objects (bucket_id, name) values (''staff-docs'', %L) returning 1', o_demo || '/' || m_demo || '/' || gen_random_uuid() || '.pdf')));
  if v like 'ERR 42501%' and right(v, 2) = ' 1' then passed := passed + 1; else fails := fails || ('T15 ' || v); end if;

  -- T16 nobody runs the inner functions, and visitors without a sign-in get nothing
  select string_agg(p.proname, ', ') into v from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('two_step_ok', 'two_step_owed', 'shared_demo', 'shared_demo_read_only', 'demo_stays_inside')
    and (has_function_privilege('anon', p.oid, 'execute') or not p.prosecdef or p.proconfig is distinct from array['search_path=""']);
  select count(*) into n from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('two_step_ok', 'two_step_owed', 'shared_demo', 'shared_demo_read_only', 'demo_stays_inside');
  if v is null and n = 5 then passed := passed + 1; else fails := fails || format('T16 %s (%s)', v, n); end if;

  -- T17 the people themselves too: one visitor can't delete everybody, end or change their access, or write a real phone number down; in another demo it works
  v := '';
  for k in select * from (values
      ('delete', 'select public.delete_member(%1$L, null)'), ('end', 'select public.set_member_dates(%1$L, current_date - 90, current_date - 1, true, null)'),
      ('suspend', 'update public.memberships set status = ''suspended'' where id = %1$L returning id'),
      ('note', 'insert into public.staff_profiles (organisation_id, membership_id, phone, notes) values (%2$L, %1$L, ''07700 900123'', ''A real person'') on conflict (membership_id) do update set notes = excluded.notes returning 1')) x(f, q) loop
    v2 := pg_temp.r(uv, format(k.q, m_other, o_shared));
    if v2 not like 'ERR P0001 This example business is shared by many visitors%' then v := v || format(' %s: %s', k.f, v2); end if;
  end loop;
  if not exists (select 1 from public.memberships where id = m_other and status = 'active' and deleted_at is null) then v := v || ' gone'; end if;
  v2 := pg_temp.r(ud, format('insert into public.staff_profiles (organisation_id, membership_id, notes) values (%L, %L, ''Words'') on conflict (membership_id) do update set notes = excluded.notes returning 1', o_demo, m_demo))
    || pg_temp.r(ud, format('select public.set_member_dates(%L, current_date - 90, current_date + 30, false, null)', m_demo));
  if v2 like '%ERR%' then v := v || ' trial demo: ' || v2; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T17' || v); end if;

  -- T18 spa consultations: the switch, how long answers are kept and the forms stay as they are; other spa settings are writable as before
  insert into public.spa_settings (location_id, organisation_id, consult_enabled, consult_retention_months, dpia_signed_off_at) values (loc_shared, o_shared, true, 24, now()), (loc, o_demo, true, 24, now())
  on conflict (location_id) do update set consult_enabled = true, consult_retention_months = 24, dpia_signed_off_at = now();
  v := '';
  for k in select * from (values ('switch', 'select public.spa_set_consultations(%1$L, %2$L, false, null, false)'), ('kept', 'select public.spa_set_consultations(%1$L, %2$L, true, 1, true)'),
      ('consent form', 'select public.spa_publish_consent_form(%1$L, %2$L, ''Words'', ''Words of a visitor to read'')')) x(f, q) loop
    v2 := pg_temp.r(uv, format(k.q, o_shared, loc_shared));
    if v2 not like 'ERR P0001 This example business is shared by many visitors%' then v := v || format(' %s: %s', k.f, v2); end if;
    v2 := pg_temp.r(ud, format(k.q, o_demo, loc));
    if v2 like 'ERR%' then v := v || format(' %s in a trial demo: %s', k.f, v2); end if;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  begin update public.spa_settings set default_turnover_minutes = 5 where location_id = loc_shared; exception when others then v := v || ' other settings: ' || sqlerrm; end;
  perform set_config('request.jwt.claims', '', true);
  if v = '' then passed := passed + 1; else fails := fails || ('T18' || v); end if;

  -- T19 the public can't open the job page of a demo that a nameless visitor started: anybody could collect real people's applications on it. A demo with a proper sign-in keeps its page
  insert into private.hr_settings (organisation_id) values (o_demo) on conflict do nothing;
  update private.hr_settings set parts_on = '{applicants}', dpia = jsonb_build_object('applicants', jsonb_build_object('on', current_date)), job_page = job_page || '{"on": true}' where organisation_id = o_demo;
  insert into private.hr_job_names (slug, organisation_id) values ('dt-jobs-' || sfx, o_demo);
  insert into private.hr_job_pages (organisation_id, slug, phone, privacy_url) values (o_demo, 'dt-jobs-' || sfx, '01632 960199', 'https://example.test/privacy');
  v := (public.job_public_page('dt-jobs-' || sfx) is not null)::text;
  update auth.users set is_anonymous = true, email = null where id = ud;
  v := concat_ws(' ', v, (public.job_public_page('dt-jobs-' || sfx) is not null)::text, pg_temp.r(ud, format('select public.hr_job_page(%L) ->> ''open''', o_demo)));
  if v = 'true false false' then passed := passed + 1; else fails := fails || ('T19 ' || v); end if;

  if cardinality(fails) > 0 then raise exception E'DEMO TWO STEP TESTS FAILED (%/19):\n  %', passed, array_to_string(fails, E'\n  '); end if;
  raise exception 'DEMO TWO STEP TESTS PASSED (%/19)', passed;
end $t$;
