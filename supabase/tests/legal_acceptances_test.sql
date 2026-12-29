-- Taventra Hub · Phase 8E follow-up tests: recording acceptance of the legal pages.
-- Own acceptances only, owners accept for their business, staff cannot accept for it,
-- demo sessions are refused, no direct writes, repeat acceptances are ignored, and other
-- organisations cannot see a business's acceptances.
-- Self-rolling-back. success → "LEGAL ACCEPTANCE TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner; us: team member; ub: owner of another organisation; ua: demo (anonymous)
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  ua uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid;
  n int; ok boolean; npass int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'la-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us, ub]) as x;
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at)
  values (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, true, now(), now());
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Legal Org A', 'la-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Legal Org B', 'la-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';

  -- L1 The owner accepts the terms, DPA and AUP for the business; a repeat is ignored
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.accept_legal_documents(array['terms-of-service','data-processing-agreement','acceptable-use-policy'], '1.0', org_a);
  perform public.accept_legal_documents(array['terms-of-service','terms-of-service'], '1.0', org_a);
  select count(*) into n from public.legal_acceptances where organisation_id = org_a;
  if n <> 3 then raise exception 'LEGAL TEST FAILED: L1 expected 3 rows, got %', n; end if;
  select count(*) into n from public.legal_acceptances where organisation_id = org_a and user_id = uo;
  if n <> 3 then raise exception 'LEGAL TEST FAILED: L1 rows not recorded against the owner'; end if;
  npass := npass + 1;

  -- L2 A team member cannot accept the terms for the business
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.accept_legal_documents(array['terms-of-service'], '1.0', org_a);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L2 team member accepted for the business'; end if;
  npass := npass + 1;

  -- L3 A team member accepts the AUP for themselves; the terms cannot be accepted without a business
  perform public.accept_legal_documents(array['acceptable-use-policy'], '1.0');
  ok := false;
  begin perform public.accept_legal_documents(array['terms-of-service'], '1.0');
  exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L3 terms accepted without a business'; end if;
  npass := npass + 1;

  -- L4 A team member sees only their own acceptance, not the business's
  select count(*) into n from public.legal_acceptances;
  if n <> 1 then raise exception 'LEGAL TEST FAILED: L4 team member sees % rows', n; end if;
  npass := npass + 1;

  -- L5 The owner sees the business's acceptances; another owner sees none of them
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.legal_acceptances where organisation_id = org_a;
  if n <> 3 then raise exception 'LEGAL TEST FAILED: L5 owner sees % business rows', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.legal_acceptances where organisation_id = org_a or user_id in (uo, us);
  if n <> 0 then raise exception 'LEGAL TEST FAILED: L5 another organisation sees % rows', n; end if;
  ok := false;
  begin perform public.accept_legal_documents(array['terms-of-service'], '1.0', org_a);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L5 another owner accepted for org A'; end if;
  npass := npass + 1;

  -- L6 No direct writes: insert, update and delete are refused
  ok := false;
  begin insert into public.legal_acceptances (user_id, document, version) values (ub, 'acceptable-use-policy', '1.0');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L6 direct insert allowed'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin update public.legal_acceptances set version = '9.9' where organisation_id = org_a;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L6 update allowed'; end if;
  ok := false;
  begin delete from public.legal_acceptances where organisation_id = org_a;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L6 delete allowed'; end if;
  npass := npass + 1;

  -- L7 Demo (anonymous) sessions cannot accept; bad documents and versions are refused
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.accept_legal_documents(array['acceptable-use-policy'], '1.0');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L7 demo session accepted'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.accept_legal_documents(array['acceptable-use-policy'], 'v1');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L7 bad version accepted'; end if;
  ok := false;
  begin perform public.accept_legal_documents(array['cookie-notice'], '1.0', org_a);
  exception when insufficient_privilege or check_violation then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L7 unknown document accepted'; end if;
  ok := false;
  begin perform public.accept_legal_documents(array[]::text[], '1.0');
  exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L7 empty list accepted'; end if;
  npass := npass + 1;

  -- L8 anon has no access to the table or the function
  reset role;
  if has_table_privilege('anon', 'public.legal_acceptances', 'select')
     or has_function_privilege('anon', 'public.accept_legal_documents(text[], text, uuid)', 'execute') then
    raise exception 'LEGAL TEST FAILED: L8 anon has access';
  end if;
  npass := npass + 1;

  -- L9 Two people who accepted the same version can both be erased: the acceptances stay, without a name
  insert into public.legal_acceptances (user_id, document, version) values (us, 'acceptable-use-policy', '9.9'), (ua, 'acceptable-use-policy', '9.9');
  ok := false;
  begin
    delete from public.memberships where user_id = us;
    delete from auth.users where id in (us, ua);
    ok := true;
  exception when unique_violation then null; end;
  if not ok then raise exception 'LEGAL TEST FAILED: L9 a second erased person is refused'; end if;
  select count(*) into n from public.legal_acceptances where version = '9.9' and user_id is null;
  if n <> 2 then raise exception 'LEGAL TEST FAILED: L9 expected 2 nameless rows, got %', n; end if;
  npass := npass + 1;

  raise exception 'LEGAL ACCEPTANCE TESTS PASSED (%/9)', npass;
end
$t$;
