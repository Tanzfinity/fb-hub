-- Taventra Hub · right-to-work checks and the HR documents list (29/12/2026).
-- Self-rolling-back. success → "HR DOCUMENTS OVERVIEW TESTS PASSED (8/8)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; ma uuid; mg uuid; ms uuid; mt uuid; mb uuid;
  r jsonb; doc uuid; v text; n int; ok boolean; passed int := 0;
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_g2 text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s2 text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hd-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ug, us, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HR Org A', 'hd-a-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', c_b2, true);
  select id into org_b from public.create_organisation('HR Org B', 'hd-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, mk.k from unnest(array[org_a, org_b]) o cross join unnest(array['staff', 'hr_pay']) with ordinality mk(k, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ug, 'general_manager'), (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  -- The general manager and S work at site A, T at site A2.
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mg, loc), (org_a, ms, loc), (org_a, mt, loc2);
  d := private.org_today(org_a);

  -- O1 Nobody reaches the list without signing in
  if has_function_privilege('anon', 'public.hr_documents_overview(uuid)', 'execute')
     or has_function_privilege('anon', 'public.hr_add_document(uuid, text, text, text, date, date, text, uuid)', 'execute') then
    raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O1 anon';
  end if;
  passed := passed + 1;

  -- O2 A new right-to-work document needs the date, the method and who checked, all sensible
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  for v in select x from unnest(array[
      format('null, null, null'), format('null, %L, %L', 'original', ma), format('%L, null, %L', d, ma),
      format('%L, %L, null', d, 'original'), format('%L, %L, %L', d + 1, 'original', ma),
      format('%L, %L, %L', d, 'phone', ma), format('%L, %L, %L', d, 'online', mb)]) x loop
    ok := false;
    begin
      execute format('select public.hr_add_document(%L, ''right_to_work'', ''Check'', %L, null, %s)',
                     ms, org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', v);
    exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O2 accepted %', v; end if;
  end loop;
  -- Other documents carry no check
  ok := false;
  begin perform public.hr_add_document(ms, 'contract', 'Contract', org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', null, d, 'original', ma);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O2 a contract took a check'; end if;
  doc := public.hr_add_document(ms, 'right_to_work', 'Share code', org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', d + 20, d - 1, 'online', ma);
  perform public.hr_add_document(ms, 'right_to_work', 'Passport', org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', null, d, 'original', ma);
  perform public.hr_add_document(ms, 'right_to_work', 'Provider', org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', null, d, 'provider', ma);
  passed := passed + 1;

  -- O3 The record is read back; one from before says nothing instead of guessing
  r := public.hr_documents_list(ms);
  reset role;
  select x into r from jsonb_array_elements(r) x where (x ->> 'id')::uuid = doc;
  if r ->> 'checked_on' <> (d - 1)::text or r ->> 'check_method' <> 'online' or coalesce(r ->> 'checked_by_name', '') = '' then
    raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O3 %', r;
  end if;
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime)
  values (org_a, mt, 'right_to_work', 'Old copy', org_a || '/' || mt || '/' || gen_random_uuid() || '.pdf', 'application/pdf');
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  r := public.hr_documents_list(mt) -> 0;
  reset role;
  if jsonb_typeof(r -> 'checked_on') <> 'null' or jsonb_typeof(r -> 'check_method') <> 'null'
     or jsonb_typeof(r -> 'checked_by_name') <> 'null' then
    raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O3 old record %', r;
  end if;
  passed := passed + 1;

  -- O4 The list: refused without two-step sign-in, without hr.view and for another business
  foreach v in array array[c_a1, c_g2, c_s2, c_b2] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin perform public.hr_documents_overview(org_a); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O4 answered %', v; end if;
  end loop;
  passed := passed + 1;

  -- O5 Everybody still employed is on it, with kinds and dates and no title, path or file type
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  r := public.hr_documents_overview(org_a);
  reset role;
  if jsonb_array_length(r) <> 4 or r::text ilike '%share code%' or r::text like '%.pdf%' or r::text like '%application/%' then
    raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O5 %', r;
  end if;
  select jsonb_array_length(x -> 'documents') into n from jsonb_array_elements(r) x where (x ->> 'membership_id')::uuid = ms;
  if n <> 3 then raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O5 S has % documents', n; end if;
  select jsonb_array_length(x -> 'documents') into n from jsonb_array_elements(r) x where (x ->> 'membership_id')::uuid = mg;
  if n <> 0 then raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O5 GM has % documents', n; end if;
  passed := passed + 1;

  -- O6 Looking is recorded once, with no names or titles
  select count(*) into n from private.hr_access_log
  where organisation_id = org_a and action = 'view_document_list' and membership_id is null and actor_id = ua;
  if n <> 1 then raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O6 logged % times', n; end if;
  passed := passed + 1;

  -- O7 People who left or were deleted are not on it
  update public.memberships set starts_on = d - 30, ends_on = d - 1, status = 'suspended' where id = ms;
  update public.memberships set deleted_at = now(), status = 'suspended' where id = mt;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  r := public.hr_documents_overview(org_a);
  reset role;
  if jsonb_array_length(r) <> 2 then raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O7 % people', jsonb_array_length(r); end if;
  update public.memberships set ends_on = null, status = 'active' where id = ms;
  update public.memberships set deleted_at = null, status = 'active' where id = mt;
  passed := passed + 1;

  -- O8 Somebody with hr.view at one property gets the people of that property only
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r2.id, 'hr.view' from public.roles r2 where r2.organisation_id = org_a and r2.key = 'general_manager';
  perform set_config('request.jwt.claims', c_g2, true);
  set local role authenticated;
  r := public.hr_documents_overview(org_a);
  reset role;
  if (select count(*) from jsonb_array_elements(r) x where (x ->> 'membership_id')::uuid in (mg, ms)) <> 2
     or jsonb_array_length(r) <> 2 then
    raise exception 'HR DOCUMENTS OVERVIEW TEST FAILED: O8 %', r;
  end if;
  passed := passed + 1;

  raise exception 'HR DOCUMENTS OVERVIEW TESTS PASSED (%/8)', passed;
end
$t$;
