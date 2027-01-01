-- Taventra Hub · Letters and contracts to sign (plan "HR: the 7 pillars", task 2).
-- Self-rolling-back. success → "HR LETTERS TESTS PASSED (11/11)".
do $t$
declare
  ua uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; dep uuid;
  ma uuid; mh uuid; mg uuid; ms uuid; ml uuid; mp uuid; pos uuid; r_custom uuid; r_limited uuid;
  r jsonb; n int; v text; v_msg text; ok boolean; passed int := 0; h uuid; 
  a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  h2 text := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text;
  g2 text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text;
  s2 text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  l2 text := json_build_object('sub', ul, 'role', 'authenticated', 'aal', 'aal2')::text;
  b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  s_new text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text;
  s_old text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 660)))::text;
  p_new text := json_build_object('sub', up, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text;
  h_new text := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text;
  c jsonb; l1 uuid; l2x uuid; fp text; q jsonb;
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hl-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, ug, us, ul, ub, up]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HL Org A', 'hl-a-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', b2, true);
  select id into org_b from public.create_organisation('HL Org B', 'hl-b-' || sfx, '{restaurant}', 'Site B');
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

  c := jsonb_build_object('title', 'Contract of employment', 'employer', 'HL Org A', 'employer_address', '1 Test Street', 'items',
    jsonb_build_array(jsonb_build_object('key', 'job', 'label', 'Job', 'value', 'Chef'), jsonb_build_object('key', 'pay', 'label', 'Pay', 'value', '£98.76 an hour')),
    'sections', jsonb_build_array(jsonb_build_object('heading', 'Notice', 'text', 'One week.')));

  -- L0 HR writes a draft; the person doesn't see it; nonsense and somebody's own letter are refused
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  l1 := public.hr_save_letter(null, ms, 'contract', c, null);
  foreach v in array array['{}', '[]', '{"title":"x"}', '{"title":"Letter","employer":"A","items":[{"key":"job","label":"Job"}],"sections":"no"}'] loop
    ok := false;
    begin perform public.hr_save_letter(null, ms, 'contract', v::jsonb, null); exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L0 accepted %', v; end if;
  end loop;
  ok := false;
  begin perform public.hr_save_letter(null, mh, 'contract', c, null); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L0 own letter written'; end if;
  perform set_config('request.jwt.claims', s_new, true);
  if public.hr_my_letters(org_a) <> '[]' then reset role; raise exception 'HR LETTERS TEST FAILED: L0 draft shown'; end if;
  ok := false;
  begin perform public.hr_my_letter(l1); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HR LETTERS TEST FAILED: L0 draft opened'; end if;
  passed := passed + 1;

  -- L0b sending needs the version that was read
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  fp := public.hr_letter(l1) ->> 'fingerprint';
  c := jsonb_set(c, '{sections,0,text}', '"Two weeks."');
  perform public.hr_save_letter(l1, ms, 'contract', c, (public.hr_letter(l1) ->> 'updated_at')::timestamptz);
  ok := false;
  begin perform public.hr_send_letter(l1, fp); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L0b sent an older version'; end if;
  ok := false;
  begin perform public.hr_save_letter(l1, ms, 'contract', c, now() - interval '1 day'); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L0b overwrote a newer draft'; end if;
  fp := public.hr_letter(l1) ->> 'fingerprint';
  perform public.hr_send_letter(l1, fp);
  perform public.hr_send_letter(l1, fp);
  reset role;
  if (select count(*) from public.notifications where recipient_id = us and kind = 'hr.letter') <> 1 then raise exception 'HR LETTERS TEST FAILED: L0b notices'; end if;
  passed := passed + 1;

  -- L1 only the person signs their own
  foreach v in array array[h_new, p_new, a2, g2, b2] loop
    perform set_config('request.jwt.claims', v, true); set local role authenticated;
    ok := false;
    begin perform public.hr_sign_letter(l1, fp, 'Somebody Else'); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HR LETTERS TEST FAILED: L1 signed by %', v; end if;
  end loop;
  passed := passed + 1;

  -- L1b on a phone that was signed in long ago the password comes first
  perform set_config('request.jwt.claims', s_old, true); set local role authenticated;
  if public.hr_my_letter(l1) ->> 'state' <> 'sent' then reset role; raise exception 'HR LETTERS TEST FAILED: L1b cannot read'; end if;
  ok := false;
  begin perform public.hr_sign_letter(l1, fp, 'Sam Test'); exception when raise_exception then ok := sqlerrm like '%password%'; end;
  reset role;
  if not ok then raise exception 'HR LETTERS TEST FAILED: L1b signed without the password'; end if;
  passed := passed + 1;

  -- L2 a different fingerprint, or no name
  perform set_config('request.jwt.claims', s_new, true); set local role authenticated;
  ok := false;
  begin perform public.hr_sign_letter(l1, md5('x'), 'Sam Test'); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L2 other fingerprint'; end if;
  ok := false;
  begin perform public.hr_sign_letter(l1, fp, ' '); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L2 no name'; end if;
  passed := passed + 1;

  -- L4 two presses, one signature
  r := public.hr_sign_letter(l1, fp, 'Sam Test');
  q := public.hr_sign_letter(l1, fp, 'Sam Other');
  reset role;
  if r <> q or r ->> 'signed_name' <> 'Sam Test' or (select signed_name from private.hr_letters where id = l1) <> 'Sam Test' then raise exception 'HR LETTERS TEST FAILED: L4 % %', r, q; end if;
  passed := passed + 1;

  -- L3 what was sent or signed can't change, be taken back or be deleted before its time
  foreach v in array array['content = content || ''{"title":"New"}''', 'signed_name = ''X''', 'state = ''draft''', 'fingerprint = ''x''', 'membership_id = ' || quote_literal(mp)] loop
    ok := false;
    begin execute 'update private.hr_letters set ' || v || ' where id = ' || quote_literal(l1); exception when raise_exception then ok := true; end;
    if not ok then raise exception 'HR LETTERS TEST FAILED: L3 changed %', v; end if;
  end loop;
  ok := false;
  begin delete from private.hr_letters where id = l1; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'HR LETTERS TEST FAILED: L3 deleted'; end if;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  foreach v in array array['save', 'back', 'send', 'delete'] loop
    ok := false;
    begin
      case v when 'save' then perform public.hr_save_letter(l1, ms, 'contract', c, now());
             when 'back' then perform public.hr_take_back_letter(l1);
             when 'send' then perform public.hr_send_letter(l1, 'nonsense');
             else perform public.hr_delete_draft(l1); end case;
    exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L3 %', v; end if;
  end loop;
  reset role;
  update public.memberships set starts_on = d - 4000, ends_on = (d - interval '6 years')::date + (to_char(d, 'MMDD') = '0229')::int where id = ms; -- six years before 29 February is 28 February: over yesterday
  perform private.hr_purge(d, 500);
  if not exists (select 1 from private.hr_letters where id = l1) then raise exception 'HR LETTERS TEST FAILED: L3 purged early'; end if;
  perform private.hr_purge(d + 1 + (to_char(d, 'MMDD') = '0229')::int, 500);
  if exists (select 1 from private.hr_letters where id = l1) then raise exception 'HR LETTERS TEST FAILED: L3 kept for ever'; end if;
  update public.memberships set ends_on = null, status = 'active' where id = ms;
  passed := passed + 1;

  -- L5 who has no signed contract and no file; leavers and agency workers are left out
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  r := public.hr_unsigned(org_a);
  if not r @> jsonb_build_array(jsonb_build_object('membership_id', ms)) or not r @> jsonb_build_array(jsonb_build_object('membership_id', mp)) then reset role; raise exception 'HR LETTERS TEST FAILED: L5 list %', r; end if;
  l1 := public.hr_save_letter(null, ms, 'contract', c, null);
  fp := public.hr_letter(l1) ->> 'fingerprint';
  perform public.hr_send_letter(l1, fp);
  if not public.hr_unsigned(org_a) @> jsonb_build_array(jsonb_build_object('membership_id', ms, 'waiting', true)) then reset role; raise exception 'HR LETTERS TEST FAILED: L5 waiting'; end if;
  perform set_config('request.jwt.claims', s_new, true);
  perform public.hr_sign_letter(l1, fp, 'Sam Test');
  reset role;
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime) values (org_a, mg, 'contract', 'Paper', org_a || '/' || mg || '/' || gen_random_uuid() || '.pdf', 'application/pdf');
  insert into public.staff_profiles (organisation_id, membership_id, employment_type) values (org_a, ml, 'agency') on conflict (membership_id) do update set employment_type = 'agency';
  update public.memberships set starts_on = d - 30, ends_on = d - 1 where id = mp;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  r := public.hr_unsigned(org_a);
  q := public.hr_documents_overview(org_a);
  reset role;
  if (select array_agg(x ->> 'membership_id' order by x ->> 'membership_id') from jsonb_array_elements(r) x)
     is distinct from (select array_agg(x::text order by x::text) from unnest(array[ma, mh]) x) then raise exception 'HR LETTERS TEST FAILED: L5 left out %', r; end if;
  if not exists (select 1 from jsonb_array_elements(q) x where x ->> 'membership_id' = ms::text and x -> 'documents' @> '[{"kind": "contract"}]') then raise exception 'HR LETTERS TEST FAILED: L5 the documents list misses a signed contract'; end if;
  update public.memberships set ends_on = null, status = 'active' where id = mp;
  passed := passed + 1;

  -- L6 no pay, title or name in a notice, the audit log, the access log or somebody's My work
  if exists (select 1 from public.notifications where organisation_id = org_a and (title || coalesce(body, '')) ~* 'contract|98|chef')
     or exists (select 1 from public.audit_logs where organisation_id = org_a and changes::text ~ '98\.76|Two weeks')
     or exists (select 1 from private.hr_access_log where organisation_id = org_a and detail::text ~* '98[.]76|chef|Contract of') then raise exception 'HR LETTERS TEST FAILED: L6 leaked'; end if;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  l2x := public.hr_save_letter(null, mp, 'change', c, null);
  perform public.hr_send_letter(l2x, public.hr_letter(l2x) ->> 'fingerprint');
  if exists (select 1 from public.action_items(org_a) where kind = 'letter_to_sign') then reset role; raise exception 'HR LETTERS TEST FAILED: L6 in HR''s My work'; end if;
  perform set_config('request.jwt.claims', p_new, true);
  if (select count(*) from public.action_items(org_a) i where i.kind = 'letter_to_sign' and i.ref_id = l2x and i.link = '/me/letters/' || l2x and (i.title || coalesce(i.detail, '')) !~* '98|contract|chef') <> 1 then
    reset role; raise exception 'HR LETTERS TEST FAILED: L6 not in the person''s My work'; end if;
  reset role;
  passed := passed + 1;

  -- L7 others need hr.view, two-step sign-in and the person in reach; the person needs none of it
  foreach v in array array[json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal1')::text, g2, s2, b2] loop
    perform set_config('request.jwt.claims', v, true); set local role authenticated;
    foreach h in array array[l2x] loop
      ok := false;
      begin perform public.hr_letter(h); exception when insufficient_privilege then ok := true; end;
      if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L7 opened by %', v; end if;
      ok := false;
      begin perform public.hr_letters_list(org_a); exception when insufficient_privilege then ok := true; end;
      if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L7 listed by %', v; end if;
      ok := false;
      begin perform public.hr_unsigned(org_a); exception when insufficient_privilege then ok := true; end;
      if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L7 missing list by %', v; end if;
    end loop;
    reset role;
  end loop;
  perform set_config('request.jwt.claims', l2, true); set local role authenticated;
  if public.hr_letters_list(org_a) @> jsonb_build_array(jsonb_build_object('membership_id', ms)) or not public.hr_letters_list(org_a) @> jsonb_build_array(jsonb_build_object('membership_id', mp))
     or public.hr_unsigned(org_a) @> jsonb_build_array(jsonb_build_object('membership_id', ma)) then reset role; raise exception 'HR LETTERS TEST FAILED: L7 list goes past the properties'; end if;
  foreach v in array array['open', 'write', 'back', 'say'] loop
    ok := false;
    begin
      case v when 'open' then perform public.hr_letter(l1); when 'write' then perform public.hr_save_letter(null, ms, 'other', c, null);
             when 'back' then perform public.hr_take_back_letter(l1); else perform public.hr_letter_say(l1, 'Hello there'); end case;
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L7 % at another property', v; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- L8 taking back, replacing, refusing and asking; templates keep their versions and stay in their business
  perform set_config('request.jwt.claims', p_new, true); set local role authenticated;
  perform public.hr_letter_say(l2x, 'Can I start later?');
  perform set_config('request.jwt.claims', h2, true);
  perform public.hr_letter_say(l2x, 'Yes, of course.');
  if jsonb_array_length(public.hr_letter(l2x) -> 'notes') <> 2 then reset role; raise exception 'HR LETTERS TEST FAILED: L8 notes'; end if;
  h := public.hr_save_letter(null, mp, 'change', c, null, l2x);
  perform public.hr_send_letter(h, public.hr_letter(h) ->> 'fingerprint');
  if public.hr_letter(l2x) ->> 'state' <> 'replaced' then reset role; raise exception 'HR LETTERS TEST FAILED: L8 not replaced'; end if;
  perform set_config('request.jwt.claims', p_new, true);
  ok := false;
  begin perform public.hr_sign_letter(l2x, public.hr_my_letter(l2x) ->> 'fingerprint', 'Pat'); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L8 signed a replaced letter'; end if;
  perform public.hr_refuse_letter(h);
  ok := false;
  begin perform public.hr_sign_letter(h, public.hr_my_letter(h) ->> 'fingerprint', 'Pat'); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR LETTERS TEST FAILED: L8 signed after refusing'; end if;
  perform set_config('request.jwt.claims', h2, true);
  perform public.hr_save_letter_template(org_a, 'Our contract', 'contract', c);
  perform public.hr_save_letter_template(org_a, 'our contract', 'contract', jsonb_set(c, '{title}', '"New title"'));
  q := public.hr_letter_templates(org_a);
  if jsonb_array_length(q) <> 1 or q -> 0 ->> 'version' <> '2' or q -> 0 -> 'content' ->> 'title' <> 'New title' then reset role; raise exception 'HR LETTERS TEST FAILED: L8 templates %', q; end if;
  perform set_config('request.jwt.claims', b2, true);
  if public.hr_letter_templates(org_b) <> '[]' then reset role; raise exception 'HR LETTERS TEST FAILED: L8 template of another business'; end if;
  reset role;
  if exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname ~ '^(tg_)?hr_.*(letter|unsigned|attention)'
             and (has_function_privilege('anon', p.oid, 'execute') or (p.pronamespace = 'private'::regnamespace and p.proname not in ('hr_attention', 'hr_growing_attention', 'hr_papers_attention') and has_function_privilege('authenticated', p.oid, 'execute'))))
     or has_table_privilege('authenticated', 'private.hr_letters', 'select') or has_table_privilege('authenticated', 'private.hr_letter_templates', 'select')
     or has_table_privilege('authenticated', 'private.hr_letter_notes', 'select') then raise exception 'HR LETTERS TEST FAILED: L8 privileges'; end if;
  passed := passed + 1;

  raise exception 'HR LETTERS TESTS PASSED (%/11)', passed;
end;
$t$;
