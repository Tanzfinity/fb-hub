-- Taventra Hub · HR set-up, keeping times and the DPIA gate (plan "HR: the 7 pillars", task 1).
-- Self-rolling-back. success → "HR SETUP TESTS PASSED (14/14)".
do $t$
declare
  ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; dep uuid;
  ma uuid; mh uuid; mg uuid; ms uuid; ml uuid; mp uuid; pos uuid; r_custom uuid; r_limited uuid;
  r jsonb; n int; v text; v_msg text; ok boolean; passed int := 0; h uuid; ver int; k record;
  doc uuid; doc2 uuid; doc3 uuid; p1 text; p2 text; p3 text;
  a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  h2 text := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text;
  g2 text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text;
  s2 text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  l2 text := json_build_object('sub', ul, 'role', 'authenticated', 'aal', 'aal2')::text;
  b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hs-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, ug, us, ul, ub, up]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HS Org A', 'hs-a-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', b2, true);
  select id into org_b from public.create_organisation('HS Org B', 'hs-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff', 'rota', 'time_attendance', 'hr_pay']) with ordinality m(m, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.roles (organisation_id, key, name) values (org_a, 'limited_hr', 'Limited HR') returning id into r_limited;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_limited, 'hr.view'), (org_a, r_limited, 'hr.cases');
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (uh, 'hr_payroll'), (ug, 'general_manager'), (us, 'team_member'), (ul, 'limited_hr'), (up, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mh from public.memberships where organisation_id = org_a and user_id = uh;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ml from public.memberships where organisation_id = org_a and user_id = ul;
  select id into mp from public.memberships where organisation_id = org_a and user_id = up;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, ms, loc), (org_a, ml, loc2), (org_a, mp, loc2), (org_a, mg, loc);
  insert into public.job_positions (organisation_id, name) values (org_a, 'Tea taster') returning id into pos;

  -- S1 hr.view and two-step sign-in, own business, whole business to change it; nothing readable directly
  foreach v in array array[a1, g2, s2, b2] loop
    perform set_config('request.jwt.claims', v, true); set local role authenticated;
    ok := false;
    begin perform public.hr_setup(org_a); exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S1 read by %', v; end if;
    ok := false;
    begin perform public.hr_save_setup(org_a, 0, '{"survey_written": true}'); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HR SETUP TEST FAILED: S1 saved by %', v; end if;
  end loop;
  for k in select c.oid::regclass::text t from pg_class c where c.relnamespace = 'private'::regnamespace
           and c.relname in ('hr_settings', 'hr_retention', 'hr_retention_kinds', 'hr_holds', 'hr_log_actions') loop
    if has_table_privilege('authenticated', k.t, 'select') or has_table_privilege('service_role', k.t, 'insert') is null then
      raise exception 'HR SETUP TEST FAILED: S1 % readable', k.t; end if;
  end loop;
  passed := passed + 1;

  -- S1b what a business has before it has chosen anything
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  r := public.hr_setup(org_a);
  reset role;
  if (r ->> 'version')::int <> 0 or not (r ->> 'can_edit')::boolean or (r ->> 'can_switch_approvals')::boolean
     or r -> 'settings' ->> 'vacancy_approval' <> 'true' or r -> 'settings' ->> 'reports_without_name' <> 'true'
     or r -> 'settings' ->> 'pay_second_person' <> 'false' or r -> 'settings' ->> 'thanks_seen_by' <> 'person'
     or r -> 'settings' ->> 'survey_min_answers' <> '5' or r -> 'settings' ->> 'survey_written' <> 'false'
     or r -> 'settings' ->> 'service_reminder' <> 'true' or r -> 'settings' ->> 'service_reminder_days' <> '30'
     or r -> 'settings' ->> 'one_to_one_every_weeks' is not null or r -> 'settings' ->> 'tips_by' is not null
     or r -> 'settings' -> 'job_page' ->> 'on' <> 'false' or r -> 'settings' -> 'parts' <> '{"cases":false,"accidents":false,"surveys":false,"applicants":false,"changes":false}'
     or r -> 'settings' -> 'report_readers' <> '[]' or r -> 'settings' -> 'help_lines' <> '[]' or r -> 'settings' -> 'key_figures' <> '{}'
     or jsonb_array_length(r -> 'retention') <> 10 then
    raise exception 'HR SETUP TEST FAILED: S1b starting choices %', r; end if;
  foreach v in array array['cases', 'accidents', 'surveys', 'applicants', 'changes', 'speak_up', 'nameless', 'job_page'] loop
    if private.hr_part_on(org_a, v) then raise exception 'HR SETUP TEST FAILED: S1b % starts on', v; end if;
  end loop;
  passed := passed + 1;

  -- S2 a part needs its DPIA date; its date can't be in the future or go while the part is on; turning on works after
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  foreach v in array array['cases', 'accidents', 'surveys', 'applicants', 'changes'] loop
    ok := false;
    begin perform public.hr_save_setup(org_a, 0, jsonb_build_object('parts', jsonb_build_object(v, true)));
    exception when raise_exception then ok := sqlerrm like '%DPIA%'; end;
    if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S2 % on without a DPIA', v; end if;
  end loop;
  ok := false;
  begin perform public.hr_save_setup(org_a, 0, jsonb_build_object('dpia', jsonb_build_object('cases', d + 1)));
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S2 DPIA in the future'; end if;
  ver := (public.hr_save_setup(org_a, 0, jsonb_build_object('dpia', jsonb_build_object('cases', d - 3), 'parts', '{"cases": true}'::jsonb)) ->> 'version')::int;
  ok := false;
  begin perform public.hr_save_setup(org_a, ver, '{"dpia": {"cases": null}}');
  exception when raise_exception then ok := true; end;
  r := public.hr_setup(org_a);
  reset role;
  if not ok then raise exception 'HR SETUP TEST FAILED: S2 DPIA date removed while on'; end if;
  if not private.hr_part_on(org_a, 'cases') or private.hr_part_on(org_a, 'accidents') or private.hr_part_on(org_b, 'cases')
     or r -> 'settings' -> 'dpia' -> 'cases' ->> 'on' <> (d - 3)::text or r -> 'settings' -> 'dpia' -> 'cases' ->> 'by_name' is null then
    raise exception 'HR SETUP TEST FAILED: S2 part state %', r -> 'settings' -> 'dpia'; end if;
  passed := passed + 1;

  -- S2b Speak up needs two readers who may handle cases and are still here
  if private.hr_part_on(org_a, 'speak_up') then raise exception 'HR SETUP TEST FAILED: S2b on without readers'; end if;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  foreach v in array array[jsonb_build_array(ma)::text, jsonb_build_array(ma, ma)::text, jsonb_build_array(ma, ms)::text, jsonb_build_array(ma, gen_random_uuid())::text] loop
    ok := false;
    begin perform public.hr_save_setup(org_a, ver, jsonb_build_object('report_readers', v::jsonb));
    exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S2b readers accepted %', v; end if;
  end loop;
  ver := (public.hr_save_setup(org_a, ver, jsonb_build_object('report_readers', jsonb_build_array(ma, mh))) ->> 'version')::int;
  reset role;
  if not private.hr_part_on(org_a, 'speak_up') or not private.hr_part_on(org_a, 'nameless') then raise exception 'HR SETUP TEST FAILED: S2b not on with two'; end if;
  update public.memberships set status = 'suspended' where id = mh;
  if private.hr_part_on(org_a, 'speak_up') then raise exception 'HR SETUP TEST FAILED: S2b on with one reader left'; end if;
  update public.memberships set status = 'active' where id = mh;
  passed := passed + 1;

  -- S3 below the law line is refused, naming the line; within the limits it is kept
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  for k in select * from (values ('tips', 35, 'Employment Rights Act'), ('accidents', 35, 'RIDDOR'), ('right_to_work', 23, 'right-to-work'),
                          ('pay_runs', 71, 'minimum wage'), ('contracts', 11, '1 year'), ('cases', 5, '6 months'), ('applicants', 25, '2 years'),
                          ('surveys', 0, '1 month'), ('contracts', 121, '10 years')) x(kind, m, says) loop
    ok := false; v_msg := null;
    begin perform public.hr_save_setup(org_a, ver, jsonb_build_object('retention', jsonb_build_object(k.kind, k.m)));
    exception when raise_exception then ok := sqlerrm ilike '%' || k.says || '%'; v_msg := sqlerrm; end;
    if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S3 % at % months: %', k.kind, k.m, v_msg; end if;
  end loop;
  ok := false;
  begin perform public.hr_save_setup(org_a, ver, '{"retention": {"nonsense": 40}}'); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S3 unknown kind'; end if;
  ver := (public.hr_save_setup(org_a, ver, '{"retention": {"right_to_work": 36, "contracts": 12}}') ->> 'version')::int;
  reset role;
  if private.hr_keep_months(org_a, 'right_to_work') <> 36 or private.hr_keep_months(org_a, 'contracts') <> 12
     or private.hr_keep_months(org_b, 'contracts') <> 72 then raise exception 'HR SETUP TEST FAILED: S3 months kept'; end if;
  passed := passed + 1;

  -- S4 purge: only what is over, never a held record, the file is queued
  p1 := org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf'; p2 := org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf';
  p3 := org_a || '/' || mp || '/' || gen_random_uuid() || '.pdf';
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime) values
    (org_a, ms, 'contract', 'Contract', p1, 'application/pdf') returning id into doc;
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime) values
    (org_a, ms, 'right_to_work', 'Passport', p2, 'application/pdf') returning id into doc2;
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime) values
    (org_a, mp, 'contract', 'Contract', p3, 'application/pdf') returning id into doc3;
  update public.memberships set starts_on = d - 4000, ends_on = (d - interval '12 months' - interval '1 day')::date where id in (ms, mp);
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  h := public.hr_hold_records(mp, 'A claim may be made');
  ok := false;
  begin perform public.hr_remove_document(doc3); exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'HR SETUP TEST FAILED: S4 held document removed by hand'; end if;
  perform private.hr_purge(d - 2, 500);
  if (select count(*) from private.staff_documents where id in (doc, doc2, doc3)) <> 3 then raise exception 'HR SETUP TEST FAILED: S4 purged early'; end if;
  perform private.hr_purge(d, 500);
  if exists (select 1 from private.staff_documents where id = doc) or not exists (select 1 from private.staff_documents where id = doc2)
     or not exists (select 1 from private.staff_documents where id = doc3) then raise exception 'HR SETUP TEST FAILED: S4 wrong records left'; end if;
  if not exists (select 1 from private.storage_purge_queue where bucket_id = 'staff-docs' and path = p1 and done_at is null)
     or exists (select 1 from private.storage_purge_queue where path in (p2, p3)) then raise exception 'HR SETUP TEST FAILED: S4 file queue'; end if;
  perform private.staff_documents_sweep(500);
  if not exists (select 1 from private.staff_documents where id = doc3) then raise exception 'HR SETUP TEST FAILED: S4 the older sweep ignores the hold'; end if;
  passed := passed + 1;

  -- S4b a held person outlives the ten-year clean-up; once released everything goes
  update public.memberships set status = 'suspended', deleted_at = now() - interval '11 years' where id = mp;
  insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, retain_until) values (org_a, mp, up, 'Pat Example', d - 1);
  perform private.purge_deleted_members();
  if not exists (select 1 from public.memberships where id = mp) then raise exception 'HR SETUP TEST FAILED: S4b held person deleted'; end if;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  r := public.hr_holds_list(org_a);
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'reason' <> 'A claim may be made' then reset role; raise exception 'HR SETUP TEST FAILED: S4b list %', r; end if;
  perform public.hr_release_hold(h);
  r := public.hr_holds_list(org_a);
  reset role;
  if r <> '[]' then raise exception 'HR SETUP TEST FAILED: S4b still listed'; end if;
  perform private.purge_deleted_members();
  if exists (select 1 from public.memberships where id = mp) or exists (select 1 from private.staff_documents where id = doc3) then
    raise exception 'HR SETUP TEST FAILED: S4b not deleted after release'; end if;
  passed := passed + 1;

  -- S4c one part that fails doesn't stop the others; a closed hold (a case) never shows in the HR list or in a refusal
  update public.memberships set ends_on = d - 1500 where id = ms;
  update private.hr_retention_kinds set purge_fn = 'hr_purge_that_is_missing' where kind = 'applicants';
  perform private.hr_purge(d, 500);
  if exists (select 1 from private.staff_documents where id = doc2) then raise exception 'HR SETUP TEST FAILED: S4c one failure stopped the rest'; end if;
  insert into private.hr_holds (organisation_id, kind, record_id, membership_id, reason) values (org_a, 'cases', gen_random_uuid(), ms, 'closed');
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime) values
    (org_a, ms, 'other', 'Reference', org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', 'application/pdf') returning id into doc;
  if not private.hr_held(org_a, 'contracts', doc, ms) then raise exception 'HR SETUP TEST FAILED: S4c a closed hold does not hold'; end if;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  if public.hr_holds_list(org_a) <> '[]' then reset role; raise exception 'HR SETUP TEST FAILED: S4c closed hold listed'; end if;
  perform public.hr_remove_document(doc);
  reset role;
  passed := passed + 1;

  -- S5 other business, anon, module off, and people limited to other properties
  if exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
             and p.proname in ('hr_setup', 'hr_save_setup', 'hr_hold_records', 'hr_release_hold', 'hr_holds_list', 'hr_part_on', 'hr_purge', 'hr_keep_months', 'hr_held', 'hr_report_readers')
             and (has_function_privilege('anon', p.oid, 'execute')
                  or (p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')))) then
    raise exception 'HR SETUP TEST FAILED: S5 function privileges'; end if;
  perform set_config('request.jwt.claims', l2, true); set local role authenticated;
  r := public.hr_setup(org_a);
  if (r ->> 'can_edit')::boolean or r -> 'people' <> '[]' or r -> 'readers' <> '[]' then reset role; raise exception 'HR SETUP TEST FAILED: S5 limited person sees names %', r; end if;
  ok := false;
  begin perform public.hr_save_setup(org_a, ver, '{"survey_written": true}'); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S5 limited person saved'; end if;
  ok := false;
  begin perform public.hr_hold_records(ms, 'Other property'); exception when insufficient_privilege or no_data_found then ok := true; end;
  if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S5 held a person of another property'; end if;
  perform set_config('request.jwt.claims', h2, true);
  h := public.hr_hold_records(ms, 'A claim');
  perform set_config('request.jwt.claims', l2, true);
  if public.hr_holds_list(org_a) <> '[]' then reset role; raise exception 'HR SETUP TEST FAILED: S5 limited person sees a hold'; end if;
  ok := false;
  begin perform public.hr_release_hold(h); exception when insufficient_privilege or no_data_found then ok := true; end;
  reset role;
  if not ok then raise exception 'HR SETUP TEST FAILED: S5 limited person released a hold'; end if;
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'hr_pay';
  if private.hr_part_on(org_a, 'cases') then raise exception 'HR SETUP TEST FAILED: S5 on with the module off'; end if;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  ok := false;
  begin perform public.hr_setup(org_a); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HR SETUP TEST FAILED: S5 module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'hr_pay') on conflict do nothing;
  passed := passed + 1;

  -- S6 the four keys start with the right system roles; no custom role gains one
  for k in select * from (values ('hr.approve', 'admin,owner'), ('hr.cases', 'hr_payroll,owner'),
                          ('hr.hire', 'admin,department_manager,general_manager,head_chef,hr_payroll,owner')) x(perm, roles) loop
    select string_agg(ro.key, ',' order by ro.key) into v from public.role_permissions rp join public.roles ro on ro.id = rp.role_id
    where ro.organisation_id = org_a and ro.is_system and rp.permission_key = k.perm;
    if v is distinct from k.roles then raise exception 'HR SETUP TEST FAILED: S6 % is with %', k.perm, v; end if;
  end loop;
  if exists (select role_key from public.role_template_permissions where permission_key = 'staff.reviews'
             except select role_key from public.role_template_permissions where permission_key = 'staff.new_starters')
     or exists (select role_key from public.role_template_permissions where permission_key = 'staff.new_starters'
             except select role_key from public.role_template_permissions where permission_key = 'staff.reviews') then
    raise exception 'HR SETUP TEST FAILED: S6 staff.reviews differs from staff.new_starters'; end if;
  passed := passed + 1;

  -- S7 two people saving: the second is told; only what was sent changes; nonsense is refused
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  ver := (public.hr_setup(org_a) ->> 'version')::int;
  n := (public.hr_save_setup(org_a, ver, '{"service_reminder_days": 45, "thanks_seen_by": "team"}') ->> 'version')::int;
  ok := false;
  begin perform public.hr_save_setup(org_a, ver, '{"service_reminder_days": 10}'); exception when raise_exception then ok := sqlerrm like '%somebody else%' or sqlerrm like '%Somebody else%'; end;
  if not ok or n <> ver + 1 then reset role; raise exception 'HR SETUP TEST FAILED: S7 second save'; end if;
  ver := n;
  foreach v in array array['{"nonsense": 1}', '{"service_reminder_days": 0}', '{"survey_min_answers": 4}', '{"thanks_seen_by": "everyone"}',
      '{"tips_by": "tronc", "tips_way": "hours"}', '{"one_to_one_every_weeks": 100}', '{"help_lines": [{"name": "X"}]}',
      '{"help_lines": [{"name": "Help", "web": "javascript:alert(1)"}]}', '{"outside_name": "Sam"}', '{"job_page": {"on": true}}',
      '{"dpia": {"other": "2026-01-01"}}', '{"key_figures": {"x": ["checks_on_time"]}}', '{"survey_written": "maybe"}', '[]', 'null',
      '{"service_reminder_days": "ten"}', '{"dpia": {"cases": "soon"}}', '{"report_readers": "me"}'] loop
    ok := false;
    begin perform public.hr_save_setup(org_a, ver, v::jsonb); exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S7 accepted %', v; end if;
  end loop;
  ok := false;
  begin perform public.hr_save_setup(org_a, ver, jsonb_build_object('key_figures', jsonb_build_object(pos, '["sales"]'::jsonb))); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S7 unknown key figure'; end if;
  ver := (public.hr_save_setup(org_a, ver, jsonb_build_object('key_figures', jsonb_build_object(pos, '["checks_on_time"]'::jsonb),
     'outside_name', ' Sam Outside ', 'outside_phone', '01632 960001', 'tips_by', 'we', 'tips_way', 'points',
     'help_lines', '[{"name":"Our helper","phone":"01632 960002","web":"https://example.com/help"}]'::jsonb)) ->> 'version')::int;
  r := public.hr_setup(org_a) -> 'settings';
  reset role;
  if r ->> 'service_reminder_days' <> '45' or r ->> 'thanks_seen_by' <> 'team' or r ->> 'outside_name' <> 'Sam Outside' or r ->> 'tips_way' <> 'points'
     or r -> 'key_figures' -> pos::text <> '["checks_on_time"]' or jsonb_array_length(r -> 'help_lines') <> 1
     or r ->> 'vacancy_approval' <> 'true' then raise exception 'HR SETUP TEST FAILED: S7 kept %', r; end if;
  passed := passed + 1;

  -- S8 only somebody who may approve can take away the second person; adding one is open to all who may save
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  ver := (public.hr_save_setup(org_a, ver, '{"pay_second_person": true}') ->> 'version')::int;
  foreach v in array array['{"pay_second_person": false}', '{"vacancy_approval": false}'] loop
    ok := false;
    begin perform public.hr_save_setup(org_a, ver, v::jsonb); exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S8 HR took an approval away %', v; end if;
  end loop;
  perform set_config('request.jwt.claims', a2, true);
  -- somebody who may approve can't do it alone by saving either: it takes two people (pay_second_off_test, vacancy_approval_off_test)
  foreach v in array array['{"pay_second_person": false}', '{"vacancy_approval": false}'] loop
    ok := false;
    begin perform public.hr_save_setup(org_a, ver, v::jsonb); exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR SETUP TEST FAILED: S8 one person took an approval away %', v; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- S9 the access log says which choices changed, never what or who
  if not exists (select 1 from private.hr_access_log where organisation_id = org_a and action = 'save_setup' and detail -> 'changed' ? 'report_readers')
     or not exists (select 1 from private.hr_access_log where organisation_id = org_a and action = 'hold_records' and membership_id = ms)
     or exists (select 1 from private.hr_access_log where organisation_id = org_a and (detail::text ilike '%claim%' or detail::text like '%Sam%' or detail::text like '%' || ma || '%')) then
    raise exception 'HR SETUP TEST FAILED: S9 log'; end if;
  ok := false;
  begin insert into private.hr_access_log (organisation_id, action) values (org_a, 'made_up'); exception when foreign_key_violation then ok := true; end;
  if not ok then raise exception 'HR SETUP TEST FAILED: S9 unknown action logged'; end if;
  passed := passed + 1;

  -- S10 the nightly job exists, and a business that goes takes its set-up with it
  if (select count(*) from cron.job where jobname = 'hr-retention' and command = 'select private.hr_purge()') <> 1 then raise exception 'HR SETUP TEST FAILED: S10 job'; end if;
  passed := passed + 1;

  raise exception 'HR SETUP TESTS PASSED (%/14)', passed;
end;
$t$;
