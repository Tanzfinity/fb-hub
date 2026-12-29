-- Taventra Hub · Who may read a colleague's email address (release 1, 24/12/2026).
-- The rule (owner, 23/12/2026): your own always; every colleague's for anyone with more access than
-- ordinary staff; ordinary staff nobody else's; never another business's, and never as somebody's name. The column itself is closed to signed-in people (release 2): E7
-- checks the grant and reads everything the app reads.
-- Self-rolling-back. success → "STAFF EMAILS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid();  -- owner, no name
  ug uuid := gen_random_uuid();  -- general manager, Site A
  ud uuid := gen_random_uuid();  -- department manager, Restaurant
  uy uuid := gen_random_uuid();  -- duty manager, Site A (rota.manage, no staff.manage)
  uv uuid := gen_random_uuid();  -- supervisor, Restaurant
  uw uuid := gen_random_uuid();  -- waiter, Restaurant, no name
  uk uuid := gen_random_uuid();  -- team member, Kitchen, blank name
  uf uuid := gen_random_uuid();  -- team member, Site B
  ul uuid := gen_random_uuid();  -- deleted during the test, no name
  uh uuid := gen_random_uuid();  -- HR & Payroll
  uc uuid := gen_random_uuid();  -- head chef, Kitchen
  up uuid := gen_random_uuid();  -- custom role: a team member who also manages tasks, no department
  uq uuid := gen_random_uuid();  -- custom role: a team member who may also look at staff and people
  ux uuid := gen_random_uuid();  -- owner of another business
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; d_res uuid; d_kit uuid; doc uuid; ver uuid; sh uuid; sh2 uuid; sh3 uuid;
  mo uuid; mg uuid; md uuid; my uuid; mv uuid; mw uuid; mk uuid; mf uuid; ml uuid; mx uuid; r_lead uuid; r_look uuid;
  everyone uuid[]; mails text[]; r record; n int; n2 int; ok boolean; v text; bad text; passed int := 0;
  today date := (now() at time zone 'Europe/London')::date;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated')::text;
  c_d text := json_build_object('sub', ud, 'role', 'authenticated')::text;
  c_y text := json_build_object('sub', uy, 'role', 'authenticated')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated')::text;
  c_w text := json_build_object('sub', uw, 'role', 'authenticated')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'em-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, uy, uv, uw, uk, uf, ul, uh, uc, up, uq, ux]) as x;
  insert into public.access_grants (email)
  select email from auth.users where email like '%-' || sfx || '@example.test' on conflict do nothing;
  update public.profiles set full_name = 'Gail Manager' where id = ug;
  update public.profiles set full_name = 'Dee Manager' where id = ud;
  update public.profiles set full_name = 'Yusuf Duty' where id = uy;
  update public.profiles set full_name = 'Vic Supervisor' where id = uv;
  update public.profiles set full_name = '', preferred_name = '  ' where id = uk;
  update public.profiles set full_name = 'Farah Away' where id = uf;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('EM Org', 'em-a-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', c_x, true);
  select id into org_b from public.create_organisation('EM Other', 'em-b-' || sfx, '{restaurant}', 'Site X');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available' on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, k from unnest(array['sop_library', 'incidents', 'staff', 'rota', 'time_attendance', 'hr_pay', 'allergens']) with ordinality x(k, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site B') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'EM Restaurant', 'other')
  returning id into d_res;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'EM Kitchen', 'kitchen')
  returning id into d_kit;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, ro.id
  from (values (ug, 'general_manager'), (ud, 'department_manager'), (uy, 'duty_manager'), (uv, 'supervisor'),
               (uw, 'team_member'), (uk, 'team_member'), (uf, 'team_member'), (ul, 'team_member'),
               (uh, 'hr_payroll'), (uc, 'head_chef')) x(u, k)
  join public.roles ro on ro.organisation_id = org_a and ro.key = x.k;
  insert into public.roles (organisation_id, key, name) values (org_a, 'em_lead_' || sfx, 'EM task lead') returning id into r_lead;
  insert into public.roles (organisation_id, key, name) values (org_a, 'em_look_' || sfx, 'EM looker') returning id into r_look;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, n2.id, rp.permission_key from public.role_permissions rp
  join public.roles t on t.id = rp.role_id and t.organisation_id = org_a and t.key = 'team_member'
  cross join (values (r_lead), (r_look)) n2(id)
  union select org_a, r_lead, 'tasks.manage'
  union select org_a, r_look, k from unnest(array['staff.view', 'people.view', 'reports.view']) k;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, up, r_lead), (org_a, uq, r_look);
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into md from public.memberships where organisation_id = org_a and user_id = ud;
  select id into my from public.memberships where organisation_id = org_a and user_id = uy;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into mw from public.memberships where organisation_id = org_a and user_id = uw;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mf from public.memberships where organisation_id = org_a and user_id = uf;
  select id into ml from public.memberships where organisation_id = org_a and user_id = ul;
  select id into mx from public.memberships where organisation_id = org_b and user_id = ux;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary)
  values (org_a, mg, loc, null, true), (org_a, md, loc, d_res, true), (org_a, my, loc, null, true),
         (org_a, mv, loc, d_res, true), (org_a, mw, loc, d_res, true), (org_a, mk, loc, d_kit, true),
         (org_a, mf, loc2, null, true), (org_a, (select id from public.memberships where organisation_id = org_a and user_id = uc), loc, d_kit, true),
         (org_a, ml, loc, d_res, true);
  everyone := array[mo, mg, md, my, mv, mw, mk, mf, mx];
  select array_agg(email::text) into mails from auth.users where email like '%-' || sfx || '@example.test';

  -- E1 whose addresses each person gets, asking for everyone (another business's included): all eight
  -- colleagues, in any department or property, or only their own
  for r in
    select * from (values
      ('owner', c_o, 8), ('general manager', c_g, 8), ('department manager', c_d, 8), ('duty manager', c_y, 8),
      ('supervisor', c_v, 8), ('head chef', json_build_object('sub', uc, 'role', 'authenticated')::text, 8),
      ('HR', json_build_object('sub', uh, 'role', 'authenticated')::text, 8),
      ('custom role with a supervisor key', json_build_object('sub', up, 'role', 'authenticated')::text, 8),
      ('custom role that may only look', json_build_object('sub', uq, 'role', 'authenticated')::text, 0),
      ('waiter', c_w, 1), ('team member at Site B', json_build_object('sub', uf, 'role', 'authenticated')::text, 1),
      ('another business', c_x, 0)) x(who, claims, expected)
  loop
    perform set_config('request.jwt.claims', r.claims, true);
    set local role authenticated;
    select count(*), count(*) filter (where e.membership_id = mx) into n, n2 from public.staff_emails(org_a, everyone) e;
    reset role;
    if n <> r.expected or n2 <> 0 then
      raise exception 'STAFF EMAILS TEST FAILED: E1 % sees % addresses', r.who, n;
    end if;
  end loop;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select e.email into v from public.staff_emails(org_a, array[mw]) e;
  reset role;
  if v is distinct from (select email::text from auth.users where id = uw) then
    raise exception 'STAFF EMAILS TEST FAILED: E1 wrong address %', v;
  end if;
  -- the waiter's one is their own, and every default role above team_member passes, team_member does not
  perform set_config('request.jwt.claims', c_w, true);
  set local role authenticated;
  select string_agg(e.membership_id::text, ',') into v from public.staff_emails(org_a, everyone) e;
  reset role;
  if v is distinct from mw::text then raise exception 'STAFF EMAILS TEST FAILED: E1 the waiter got %', v; end if;
  select string_agg(t.key, ',') into v from public.role_templates t
  where exists (select 1 from public.role_template_permissions rp where rp.role_key = t.key
                and rp.permission_key = any (private.workspace_management_permissions()
                                             || private.workspace_supervisor_permissions())) = (t.key = 'team_member');
  if v is not null then raise exception 'STAFF EMAILS TEST FAILED: E1 default roles on the wrong side: %', v; end if;
  passed := passed + 1;

  -- E2 a list that is missing or too long; a suspended manager gets only their own, a deleted one nothing,
  -- and nobody gets a deleted person's; a suspended business gives only your own
  set local role authenticated;
  select count(*) into n from public.staff_emails(org_a, null);
  ok := false;
  begin perform public.staff_emails(org_a, array(select gen_random_uuid() from generate_series(1, 501)));
  exception when invalid_parameter_value then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'STAFF EMAILS TEST FAILED: E2 list limits (% %)', n, ok; end if;
  update public.memberships set status = 'suspended' where id = md;
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  select count(*) into n from public.staff_emails(org_a, everyone);
  reset role;
  if n <> 1 then raise exception 'STAFF EMAILS TEST FAILED: E2 a suspended manager reads % addresses', n; end if;
  update public.memberships set deleted_at = now() where id = md;
  set local role authenticated;
  select count(*) into n from public.staff_emails(org_a, everyone);
  perform set_config('request.jwt.claims', c_v, true);
  select count(*) into n2 from public.staff_emails(org_a, array[md]);
  reset role;
  if n <> 0 or n2 <> 0 then raise exception 'STAFF EMAILS TEST FAILED: E2 deleted manager (% %)', n, n2; end if;
  update public.memberships set status = 'active', deleted_at = null where id = md;
  update public.organisations set suspended_at = now() where id = org_a;
  set local role authenticated;
  select count(*) into n from public.staff_emails(org_a, everyone);
  reset role;
  if n <> 1 then raise exception 'STAFF EMAILS TEST FAILED: E2 suspended business gives %', n; end if;
  update public.organisations set suspended_at = null where id = org_a;
  passed := passed + 1;

  -- E3 my_email is the caller's own
  perform set_config('request.jwt.claims', c_w, true);
  set local role authenticated;
  v := public.my_email();
  reset role;
  if v is distinct from (select email::text from auth.users where id = uw) then
    raise exception 'STAFF EMAILS TEST FAILED: E3 my_email gave %', v;
  end if;
  passed := passed + 1;

  -- E4 staff_email_taken: people.manage only, this business only, any letter case, only what was asked
  for r in select * from (values ('department manager', c_d), ('duty manager', c_y), ('supervisor', c_v), ('waiter', c_w),
                                 ('another business', c_x)) x(who, claims) loop
    perform set_config('request.jwt.claims', r.claims, true);
    set local role authenticated;
    ok := false;
    begin perform public.staff_email_taken(org_a, mails); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'STAFF EMAILS TEST FAILED: E4 % can test addresses', r.who; end if;
  end loop;
  select email::text into v from auth.users where id = uf;
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  if public.staff_email_taken(org_a, array[' ' || upper(v) || ' ', 'nobody-' || sfx || '@example.test']) <> array[v] then
    raise exception 'STAFF EMAILS TEST FAILED: E4 a member was missed or a stranger found';
  end if;
  reset role;
  select email::text into v from auth.users where id = ux;
  set local role authenticated;
  if public.staff_email_taken(org_a, array[v]) <> '{}' or public.staff_email_taken(org_a, null) <> '{}' then
    raise exception 'STAFF EMAILS TEST FAILED: E4 answered for somebody in another business';
  end if;
  reset role;
  passed := passed + 1;

  -- E5 nothing for anonymous visitors, and no function uses the address as a name or lets the caller's
  -- own rights read the column (those would stop working in release 2)
  select string_agg(p.oid::regprocedure::text, ', ') into bad
  from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and p.proname in ('staff_emails', 'my_email', 'staff_email_taken', 'can_see_staff_emails', 'person_name')
    and has_function_privilege('anon', p.oid, 'execute');
  if bad is not null then raise exception 'STAFF EMAILS TEST FAILED: E5 anonymous can call %', bad; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into bad
  from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    and p.prosrc ~* 'profiles'
    and p.prosrc ~* '\m(p|pr|pf|prof|profile|profiles)\.(email|\*)'
    and p.proname not in ('staff_emails', 'my_email', 'staff_email_taken',
                          'delete_member');  -- keeps the address in the 10-year deleted people record
  if bad is not null then raise exception 'STAFF EMAILS TEST FAILED: E5 reads profiles.email: %', bad; end if;
  passed := passed + 1;

  -- E6 people with no name are never named by their address: records, reports, notifications
  insert into public.sop_documents (organisation_id, title) values (org_a, 'EM procedure') returning id into doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, status)
  values (org_a, doc, 1, 'published') returning id into ver;
  update public.sop_documents set current_version_id = ver where id = doc;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  values (org_a, mw, 'hourly', 1300, today - 30);
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status)
  values (org_a, loc, d_res, mw, now() - interval '30 minutes', now() + interval '5 hours', 'draft') returning id into sh;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status)
  values (org_a, loc, d_res, mw, now() - interval '3 days', now() - interval '69 hours', 'draft') returning id into sh2;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status)
  values (org_a, loc, d_res, mw, now() + interval '3 days', now() + interval '75 hours', 'draft') returning id into sh3;
  update public.shifts set status = 'published', published_at = now() where id in (sh, sh2, sh3);
  perform private.shift_notice_sweep(now());
  insert into public.clock_settings (organisation_id, location_id, method, qr_token) values (org_a, loc, 'qr', 'em-' || sfx)
  on conflict (location_id) do update set method = 'qr', qr_token = excluded.qr_token;
  update public.memberships set starts_on = today - 40 where id = mw;
  insert into public.ns_plans (membership_id, organisation_id, buddy_membership_id) values (mw, org_a, mk)
  on conflict (membership_id) do update set buddy_membership_id = mk;
  perform set_config('request.jwt.claims', c_w, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, starts_on, ends_on, leave_type_id)
  select org_a, today + 20, today + 21, t.id from public.leave_types t
  where t.organisation_id = org_a and t.system_key = 'holiday';
  insert into public.shift_swaps (organisation_id, shift_id) values (org_a, sh3);
  select (public.clock_action(org_a, loc, 'in', 'em-' || sfx, null, null, null) ->> 'name') into v;
  if v <> 'Unnamed colleague' then raise exception 'STAFF EMAILS TEST FAILED: E6 clock says %', v; end if;
  select p.buddy_name into v from public.ns_my_plan(org_a) p limit 1;
  if v is distinct from 'Unnamed colleague' then raise exception 'STAFF EMAILS TEST FAILED: E6 buddy %', v; end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.record_leave(org_a, mw, (select id from public.leave_types where organisation_id = org_a and system_key = 'sick'),
                              today - 10, today - 9);
  select count(*), bool_and(a.full_name is not null and a.full_name <> '' and a.email is null) into n, ok
  from public.sop_acknowledgement_status(ver) a;
  if n < 8 or not ok then raise exception 'STAFF EMAILS TEST FAILED: E6 procedure read list (% %)', n, ok; end if;
  select string_agg(x.j, E'\n') into v from (
    select to_jsonb(a)::text j from public.sop_acknowledgement_status(ver) a
    union all select to_jsonb(a)::text from public.absence_report(org_a, today - 30, today) a
    union all select to_jsonb(a)::text from public.attendance_summary(loc, today - 30, today) a
    union all select to_jsonb(a)::text from public.overtime_summary(loc, today - 30, today) a
    union all select to_jsonb(a)::text from public.pay_rate_changes(org_a, today - 30, today) a
    union all select to_jsonb(a)::text from public.action_assignees(org_a, loc) a
    union all select to_jsonb(a)::text from public.leave_request_history_export(org_a, mw) a
    union all select to_jsonb(a)::text from public.action_centre(org_a) a) x;
  if (select count(*) from public.absence_report(org_a, today - 30, today) a where a.full_name = 'Unnamed colleague') <> 1
     or (select count(*) from public.attendance_summary(loc, today - 30, today) a where a.full_name = 'Unnamed colleague') <> 1
     or not exists (select 1 from public.pay_rate_changes(org_a, today - 30, today) a where a.full_name = 'Unnamed colleague')
     or not exists (select 1 from public.action_assignees(org_a, loc) a where a.name = 'Unnamed colleague')
     or not exists (select 1 from public.leave_request_history_export(org_a, mw) a where a.event_by = 'Unnamed colleague')
     or not exists (select 1 from public.action_centre(org_a) a where a.title = 'Unnamed colleague') then
    raise exception 'STAFF EMAILS TEST FAILED: E6 a report lost somebody: %', v;
  end if;
  if exists (select 1 from public.action_centre(org_a) a where a.owner_id is null and a.owner_name is not null) then
    raise exception 'STAFF EMAILS TEST FAILED: E6 an item nobody owns has an owner''s name';
  end if;
  -- the owner (no name) deletes somebody (no name): the record keeps the address in its own column only
  perform public.delete_member(ml, null);
  reset role;
  v := v || (select full_name || deleted_by_name from public.deleted_members where membership_id = ml);
  if (select email from public.deleted_members where membership_id = ml) is null then
    raise exception 'STAFF EMAILS TEST FAILED: E6 the deleted people record lost the address';
  end if;
  select count(*), v || string_agg(title || body, E'\n') into n, v from public.notifications where organisation_id = org_a;
  if n < 3 or (select count(*) from public.notifications where organisation_id = org_a and title like 'Unnamed colleague hasn''t%') < 1 then
    raise exception 'STAFF EMAILS TEST FAILED: E6 the notifications were not sent (%)', n;
  end if;
  if v ~ sfx or v ~ '@' or exists (select 1 from auth.users u where u.email like '%' || sfx || '%'
                                   and v like '%' || split_part(u.email, '@', 1) || '%') then
    raise exception 'STAFF EMAILS TEST FAILED: E6 an address in: %', v;
  end if;
  passed := passed + 1;

  -- E7 the column is closed (20270115100010) and every other column is open: every read the app makes still works
  select string_agg(a.attname, ', ' order by a.attname) into bad from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('authenticated', a.attrelid, a.attnum, 'select') is distinct from (a.attname <> 'email');
  if bad is not null then raise exception 'STAFF EMAILS TEST FAILED: E7 the grant is wrong on %', bad; end if;
  for r in select * from (values ('owner', c_o, 8), ('supervisor', c_v, 8), ('department manager', c_d, 8), ('waiter', c_w, 1)) x(who, claims, emails) loop
    perform set_config('request.jwt.claims', r.claims, true);
    set local role authenticated;
    ok := false;
    begin perform email from public.profiles limit 1; exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'STAFF EMAILS TEST FAILED: E7 % still reads the column', r.who; end if;
    select count(*) into n from public.profiles p where p.id in (uo, ug, ud, uw) and coalesce(p.full_name, 'x') is not null;
    if n <> 4 then raise exception 'STAFF EMAILS TEST FAILED: E7 % reads % names', r.who, n; end if;
    select count(*) into n from public.staff_emails(org_a, everyone);
    if n <> r.emails then raise exception 'STAFF EMAILS TEST FAILED: E7 % gets % addresses', r.who, n; end if;
    perform public.my_email();
    perform public.action_centre(org_a);
    perform public.action_items(org_a);
    perform public.sop_acknowledgement_status(ver);
    perform public.workspace_context('em-a-' || sfx);
    reset role;
  end loop;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if public.staff_email_taken(org_a, mails) = '{}' then raise exception 'STAFF EMAILS TEST FAILED: E7 taken'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_w, true);
  set local role authenticated;
  update public.profiles set preferred_name = 'Wren' where id = uw;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'STAFF EMAILS TEST FAILED: E7 own name not saved'; end if;
  passed := passed + 1;

  raise exception 'STAFF EMAILS TESTS PASSED (%/7)', passed;
end;
$t$;
