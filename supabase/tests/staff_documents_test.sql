-- Taventra Hub · Staff documents (HR) tests
-- Self-rolling-back. success → "STAFF DOCUMENTS TESTS PASSED (n/n)". Development database only.
-- Owner A is the HR manager (hr.view); S and T are team members; owner B is another business.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  um uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ma uuid; ms uuid; mt uuid; mm uuid; mb uuid;
  doc uuid; doc2 uuid; doc3 uuid; doc4 uuid; p1 text; p2 text; p3 text; p4 text; p5 text;
  r jsonb; v text; n int; ok boolean; passed int := 0; ids bigint[];
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t2 text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sd-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut, um, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- Fixture: org A (owner A, staff S and T, manager M); org B (owner B)
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('SD Org A', 'sd-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('SD Org B', 'sd-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality m(m, i)
  order by i
  on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us, 'team_member'), (ut, 'team_member'), (um, 'manager')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, ms, loc), (org_a, mt, loc), (org_a, mm, loc);
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  p1 := org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf';
  p2 := org_a || '/' || ms || '/' || gen_random_uuid() || '.jpg';
  p3 := org_a || '/' || mt || '/' || gen_random_uuid() || '.png';
  p4 := org_a || '/' || mt || '/' || gen_random_uuid() || '.pdf';

  -- D1 Not reachable directly; purge functions are service-role only; nothing for anon
  if has_table_privilege('authenticated', 'private.staff_documents', 'select')
     or has_table_privilege('authenticated', 'private.storage_purge_queue', 'select')
     or has_function_privilege('anon', 'public.hr_documents_list(uuid)', 'execute')
     or has_function_privilege('anon', 'public.hr_add_document(uuid, text, text, text, date, date, text, uuid)', 'execute')
     or has_function_privilege('anon', 'public.hr_open_document(uuid)', 'execute')
     or has_function_privilege('anon', 'public.hr_remove_document(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.storage_purge_due(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.storage_purge_done(bigint[])', 'execute')
     or has_function_privilege('authenticated', 'private.staff_documents_sweep(integer)', 'execute')
     or not has_function_privilege('service_role', 'public.storage_purge_due(integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.hr_add_document(uuid, text, text, text, date, date, text, uuid)', 'execute') then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D1 privileges';
  end if;
  select count(*) into n from storage.buckets where id = 'staff-docs' and public = false and file_size_limit = 10485760;
  if n <> 1 then raise exception 'STAFF DOCUMENTS TEST FAILED: D1 bucket missing or public'; end if;
  passed := passed + 1;

  -- D2 HR manager without two-step sign-in is refused; team members and other businesses too
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform public.hr_add_document(ms, 'right_to_work', 'Passport check', p1, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D2 aal1 manager added a document'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hr_add_document(ms, 'other', 'My own upload', p1, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D2 person added their own document'; end if;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := false;
  begin perform public.hr_add_document(ms, 'other', 'Cross business', p1, null);
  exception when no_data_found then ok := true; end;
  reset role;
  if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D2 other business added a document'; end if;
  passed := passed + 1;

  -- D3 HR manager adds documents; folder, name, type and title are checked
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  doc := public.hr_add_document(ms, 'right_to_work', 'Passport check', p1, d + 20, d, 'original', ma);
  doc2 := public.hr_add_document(ms, 'contract', 'Contract of employment', p2, null);
  doc3 := public.hr_add_document(mt, 'other', 'Reference', p3, d + 40);
  foreach v in array array[
      org_a || '/' || mt || '/' || gen_random_uuid() || '.pdf',          -- another person's folder
      org_b || '/' || ms || '/' || gen_random_uuid() || '.pdf',          -- another business
      org_a || '/' || ms || '/notes.pdf',                                -- not a generated name
      org_a || '/' || ms || '/' || gen_random_uuid() || '.exe'] loop     -- not an allowed type
    ok := false;
    begin perform public.hr_add_document(ms, 'other', 'Bad path', v, null);
    exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'STAFF DOCUMENTS TEST FAILED: D3 bad path accepted %', v; end if;
  end loop;
  ok := false;
  begin perform public.hr_add_document(ms, 'sick_note', 'Fit note', p4, null);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'STAFF DOCUMENTS TEST FAILED: D3 unknown type accepted'; end if;
  ok := false;
  begin perform public.hr_add_document(ms, 'other', 'x', p4, null);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'STAFF DOCUMENTS TEST FAILED: D3 one-letter title accepted'; end if;
  ok := false;
  begin perform public.hr_add_document(mb, 'other', 'Other business person', org_b || '/' || mb || '/' || gen_random_uuid() || '.pdf', null);
  exception when no_data_found then ok := true; end;
  reset role;
  if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D3 added for a person in another business'; end if;
  passed := passed + 1;

  -- D4 Lists: HR manager and the person see the documents (no file paths); colleagues and others do not
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  r := public.hr_documents_list(ms);
  reset role;
  if jsonb_array_length(r) <> 2 or r->0 ? 'path' or not (r->0 ? 'kind' and r->0 ? 'title' and r->0 ? 'check_again_on') then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D4 manager list wrong: %', r;
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  r := public.hr_documents_list(ms);
  reset role;
  if jsonb_array_length(r) <> 2 then raise exception 'STAFF DOCUMENTS TEST FAILED: D4 person cannot list own documents'; end if;
  foreach v in array array[c_t2, c_b2, c_a1] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin perform public.hr_documents_list(ms);
    exception when insufficient_privilege then ok := v <> c_b2; when no_data_found then ok := v = c_b2; end;
    reset role;
    if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D4 list reachable by %', v::jsonb->>'sub'; end if;
  end loop;
  passed := passed + 1;

  -- D5 Opening returns the path to the manager and the person only
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  v := public.hr_open_document(doc);
  reset role;
  if v is distinct from p1 then raise exception 'STAFF DOCUMENTS TEST FAILED: D5 manager open returned %', v; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  v := public.hr_open_document(doc);
  ok := false;
  begin perform public.hr_open_document(doc3);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if v is distinct from p1 or not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D5 person open wrong (own %, colleague refused %)', v, ok; end if;
  foreach v in array array[c_t2, c_b2, c_a1] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin perform public.hr_open_document(doc);
    exception when insufficient_privilege then ok := v <> c_b2; when no_data_found then ok := v = c_b2; end;
    reset role;
    if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D5 open reachable by %', v::jsonb->>'sub'; end if;
  end loop;
  passed := passed + 1;

  -- D6 Storage reading: manager (aal2) sees all, the person their own folder only, nobody else
  insert into storage.objects (bucket_id, name, owner) values
    ('staff-docs', p1, ua), ('staff-docs', p2, ua), ('staff-docs', p3, ua);
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'staff-docs';
  reset role;
  if n <> 3 then raise exception 'STAFF DOCUMENTS TEST FAILED: D6 manager sees % files', n; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'staff-docs';
  reset role;
  if n <> 2 then raise exception 'STAFF DOCUMENTS TEST FAILED: D6 person sees % files', n; end if;
  foreach v in array array[c_a1, c_b2] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    select count(*) into n from storage.objects where bucket_id = 'staff-docs';
    reset role;
    if n <> 0 then raise exception 'STAFF DOCUMENTS TEST FAILED: D6 % sees % files', v::jsonb->>'sub', n; end if;
  end loop;
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'staff-docs';
  reset role;
  if n <> 1 then raise exception 'STAFF DOCUMENTS TEST FAILED: D6 colleague sees % files (own only expected)', n; end if;
  passed := passed + 1;

  -- D7 Storage writing: only an aal2 HR manager uploads, only into a person of their business
  p5 := org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf';
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  insert into storage.objects (bucket_id, name, owner) values ('staff-docs', p5, ua);
  ok := false;
  begin insert into storage.objects (bucket_id, name, owner) values ('staff-docs', org_a || '/' || mb || '/' || gen_random_uuid() || '.pdf', ua);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D7 upload into a person of another business'; end if;
  foreach v in array array[c_s, c_a1, c_b2] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin insert into storage.objects (bucket_id, name, owner) values ('staff-docs', org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', ua);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D7 upload allowed for %', v::jsonb->>'sub'; end if;
  end loop;
  passed := passed + 1;

  -- D8 Storage deleting: referenced files stay; an unreferenced (abandoned) upload can go
  perform set_config('storage.allow_delete_query', 'true', true);  -- as the Storage API does
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  delete from storage.objects where bucket_id = 'staff-docs' and name = p1;
  delete from storage.objects where bucket_id = 'staff-docs' and name = p5;
  reset role;
  select count(*) into n from storage.objects where bucket_id = 'staff-docs' and name in (p1, p5);
  if n <> 1 or not exists (select 1 from storage.objects where name = p1) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D8 delete rule wrong (% left)', n;
  end if;
  passed := passed + 1;

  -- D9 The HR access log records adding, viewing (not by the person) and opening, with no titles
  select count(*) into n from private.hr_access_log where organisation_id = org_a and action = 'add_document';
  if n <> 3 then raise exception 'STAFF DOCUMENTS TEST FAILED: D9 add_document logged % times', n; end if;
  select count(*) into n from private.hr_access_log where organisation_id = org_a and action = 'view_documents';
  if n <> 1 then raise exception 'STAFF DOCUMENTS TEST FAILED: D9 view_documents logged % times (manager only)', n; end if;
  select count(*) into n from private.hr_access_log where organisation_id = org_a and action = 'open_document';
  if n <> 1 then raise exception 'STAFF DOCUMENTS TEST FAILED: D9 open_document logged % times (manager only)', n; end if;
  if exists (select 1 from private.hr_access_log where organisation_id = org_a
             and (detail::text ilike '%passport%' or detail::text ilike '%' || ms::text || '/%')) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D9 log holds a title or path';
  end if;
  passed := passed + 1;

  -- D10 Removing: the person cannot; the manager can; the file is queued for deletion
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hr_remove_document(doc2);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STAFF DOCUMENTS TEST FAILED: D10 person removed a document'; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.hr_remove_document(doc2);
  reset role;
  if exists (select 1 from private.staff_documents where id = doc2)
     or not exists (select 1 from private.storage_purge_queue where bucket_id = 'staff-docs' and path = p2 and done_at is null)
     or not exists (select 1 from private.hr_access_log where organisation_id = org_a and action = 'remove_document') then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D10 removal not recorded or not queued';
  end if;
  passed := passed + 1;

  -- D11 Retention: right to work goes 2 years after employment ends, contracts after 6; none early
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  doc2 := public.hr_add_document(ms, 'contract', 'Contract of employment', p2, null);
  doc4 := public.hr_add_document(mt, 'right_to_work', 'Share code check', p4, null, d, 'online', ma);
  reset role;
  update public.memberships set starts_on = d - interval '10 years' where id in (ms, mt);
  update public.memberships set ends_on = d - interval '2 years' - interval '1 day' where id = ms;  -- RTW due, contract not
  update public.memberships set ends_on = d - interval '2 years' + interval '1 day' where id = mt;  -- not yet
  r := private.staff_documents_sweep(500);
  if exists (select 1 from private.staff_documents where id = doc)
     or not exists (select 1 from private.staff_documents where id = doc2)
     or not exists (select 1 from private.staff_documents where id = doc4)
     or not exists (select 1 from private.staff_documents where id = doc3) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D11 retention boundaries wrong (%)', r;
  end if;
  if not exists (select 1 from private.storage_purge_queue where path = p1 and done_at is null)
     or not exists (select 1 from private.hr_access_log where organisation_id = org_a and action = 'purge_document' and actor_id is null) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D11 purge not queued or not logged';
  end if;
  update public.memberships set ends_on = d - interval '6 years' - interval '1 day' where id = ms;
  perform private.staff_documents_sweep(500);
  if exists (select 1 from private.staff_documents where id = doc2) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D11 contract kept past 6 years';
  end if;
  passed := passed + 1;

  -- D12 A deleted person with no end date counts from the day they were deleted
  update public.memberships set ends_on = null, deleted_at = now() - interval '2 years' - interval '2 days', status = 'suspended' where id = mt;
  perform private.staff_documents_sweep(500);
  if exists (select 1 from private.staff_documents where id = doc4) or not exists (select 1 from private.staff_documents where id = doc3) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D12 deleted-person retention wrong';
  end if;
  passed := passed + 1;

  -- D13 "Check again" reminder: HR managers once, 28 days ahead; not for later dates
  update public.memberships set ends_on = null, deleted_at = null, status = 'active' where id in (ms, mt);
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  doc := public.hr_add_document(ms, 'right_to_work', 'Visa check', org_a || '/' || ms || '/' || gen_random_uuid() || '.pdf', d + 20, d, 'online', ma);
  reset role;
  delete from public.notifications where organisation_id = org_a;
  perform private.staff_documents_sweep(500);
  perform private.staff_documents_sweep(500);
  select count(*) into n from public.notifications where organisation_id = org_a and kind = 'hr.document_check_due';
  if n <> 1 or not exists (select 1 from public.notifications where organisation_id = org_a and kind = 'hr.document_check_due' and recipient_id = ua) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D13 % reminders (one to the HR manager expected)', n;
  end if;
  if exists (select 1 from public.notifications where kind = 'hr.document_check_due' and recipient_id in (us, ut)) then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D13 reminder went to a team member';
  end if;
  passed := passed + 1;

  -- D14 Purge queue: due items are listed and marked done (the Edge Function's two calls)
  select count(*) into n from public.storage_purge_due(1000) q where q.path in (p1, p2, p4);
  if n <> 3 then raise exception 'STAFF DOCUMENTS TEST FAILED: D14 due list has % of 3', n; end if;
  select array_agg(q.id) into ids from public.storage_purge_due(1000) q where q.path in (p1, p2, p4);
  perform public.storage_purge_done(ids);
  select count(*) into n from public.storage_purge_due(1000) q where q.path in (p1, p2, p4);
  if n <> 0 then raise exception 'STAFF DOCUMENTS TEST FAILED: D14 done items still due'; end if;
  passed := passed + 1;

  -- D15 The daily sweep is scheduled
  select count(*) into n from cron.job where jobname = 'staff-documents-sweep';
  if n <> 1 then raise exception 'STAFF DOCUMENTS TEST FAILED: D15 sweep not scheduled'; end if;
  passed := passed + 1;

  -- D16 The file clean-up job is scheduled and not callable by users
  select count(*) into n from cron.job where jobname = 'storage-purge';
  if n <> 1 or has_function_privilege('authenticated', 'private.storage_purge()', 'execute') then
    raise exception 'STAFF DOCUMENTS TEST FAILED: D16 storage purge job missing or reachable';
  end if;
  perform private.storage_purge();  -- no functions_base_url locally: does nothing
  passed := passed + 1;

  raise exception 'STAFF DOCUMENTS TESTS PASSED (%/16)', passed;
end
$t$;
