-- Taventra Hub · The Statement of Trade Union Rights (plan "HR: the 7 pillars", task 3).
-- Self-rolling-back. success → "HR STATEMENTS TESTS PASSED (8/8)".
-- The days people are given it are tested with private.hr_statement_people(org, day), so the suite runs on any date.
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
  q jsonb; t text; e uuid; none jsonb := '[]'; un jsonb := '[{"name":"Test Union","covers":"Kitchen staff in Bath","email":"office@union.test","phone":"01234 567890"}]';
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hu-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uh, ug, us, ul, ub, up]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HU Org A', 'hu-a-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', b2, true);
  select id into org_b from public.create_organisation('HU Org B', 'hu-b-' || sfx, '{restaurant}', 'Site B');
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

  update public.memberships set starts_on = '2020-01-01' where organisation_id = org_a;
  update public.memberships set starts_on = '2027-02-01' where id = mp;                     -- new
  insert into public.staff_profiles (organisation_id, membership_id, employment_type) values (org_a, ml, 'agency') on conflict (membership_id) do update set employment_type = 'agency';

  -- U1 the official words are stored as published: the same code as the text compared with gov.uk on 29/12/2026, and nobody can change them
  select encode(extensions.digest(string_agg(x.b ->> 'text', E'\n' order by x.i), 'sha256'), 'hex') into t
  from private.hr_statements s cross join lateral jsonb_array_elements(s.blocks) with ordinality x(b, i) where s.version = 1;
  if t <> '1b00bbb698d0e6ce39a30b6ddea76b587b13ccda2c13dd8d93238375ccf54ee2' then raise exception 'HR STATEMENTS TEST FAILED: U1 words %', t; end if;
  ok := false;
  begin update private.hr_statements set blocks = '[]' where version = 1; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'HR STATEMENTS TEST FAILED: U1 changed'; end if;
  passed := passed + 1;

  -- U2 the business's own details: who may, the newest page, and the contact rule
  foreach v in array array[g2, s2, b2, l2, json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal1')::text] loop
    perform set_config('request.jwt.claims', v, true); set local role authenticated;
    ok := false;
    begin perform public.hr_save_union_details(org_a, 0, 'HU Org A', none, none); exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HR STATEMENTS TEST FAILED: U2 saved by %', v; end if;
  end loop;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  ok := false;
  begin perform public.hr_give_statement(org_a, array[mp], 'app'); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR STATEMENTS TEST FAILED: U2 given before the details were checked'; end if;
  foreach v in array array['[{"name":"Test Union","covers":"All staff","phone":"01234 567890"}]', '[{"name":"Test Union"}]', '[{"covers":"All staff"}]', '{}', '[1]'] loop
    ok := false;
    begin perform public.hr_save_union_details(org_a, 0, 'HU Org A', v::jsonb, none); exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR STATEMENTS TEST FAILED: U2 accepted %', v; end if;
  end loop;
  perform public.hr_save_union_details(org_a, 0, 'HU Org A', none, none);
  ok := false;
  begin perform public.hr_save_union_details(org_a, 0, 'HU Org A', un, none); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'HR STATEMENTS TEST FAILED: U2 old page saved'; end if;
  reset role;
  passed := passed + 1;

  -- U3 what a person reads: no instructions, the right option, the list's address, and otherwise the published words
  select content into q from private.hr_statement_editions where organisation_id = org_a;
  if q::text ~ '\[(Insert|Use|Either|Or|For|Where|And|Instr)' or q::text not like '%HU Org A does not currently recognise any trade union for the purposes of collective bargaining.%'
     or q::text not like '%HU Org A does not currently have a statutory access agreement with any trade union.%' or q::text like '%recognises and works with%'
     or q::text like '%alongside this statement%' or not q @> '[{"t":"link","text":"https://www.gov.uk/certification-officer-list-of-trade-unions"}]' then raise exception 'HR STATEMENTS TEST FAILED: U3 none %', q; end if;
  q := private.hr_statement_text(1, 'HU Org A', un, '[{"name":"Other Union","email":"","phone":"","address":""}]');
  if q::text like '%does not currently%' or q::text ~ '\[(Insert|Use|Either|Or|For)' or not q @> '[{"t":"union","name":"Test Union","covers":"Kitchen staff in Bath"}]' or not q @> '[{"t":"union","name":"Other Union"}]'
     or q::text not like '%HU Org A recognises and works with the following trade union(s)%' or q::text not like '%HU Org A has a statutory access agreement with%' then raise exception 'HR STATEMENTS TEST FAILED: U3 both %', q; end if;
  if exists (select 1 from jsonb_array_elements(q) x where x ->> 't' in ('h2', 'h3', 'p', 'li') and not exists (
       select 1 from private.hr_statements s, jsonb_array_elements(s.blocks) o where replace(o ->> 'text', '[Insert name of employer]', 'HU Org A') = x ->> 'text')) then raise exception 'HR STATEMENTS TEST FAILED: U3 other words'; end if;
  passed := passed + 1;

  -- U4 who is due when: new people on their first day; everybody else by 5 April; again every year
  if (select count(*) from private.hr_statement_people(org_a, '2026-12-30') where can_give) <> 1
     or exists (select 1 from private.hr_statement_people(org_a, '2026-12-30') where membership_id = ml)
     or (select due_on from private.hr_statement_people(org_a, '2026-12-30') where membership_id = mp) <> '2027-02-01'
     or (select due_on from private.hr_statement_people(org_a, '2027-01-15') where membership_id = ms) <> '2027-04-05' then raise exception 'HR STATEMENTS TEST FAILED: U4 first dates'; end if;
  select id into e from private.hr_statement_editions where organisation_id = org_a and number = 1;
  ok := false;
  begin perform private.hr_give_statement_to(org_a, array[ms], 'paper', '2026-12-30', '2027-01-15'); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'HR STATEMENTS TEST FAILED: U4 given too early counts'; end if;
  perform private.hr_give_statement_to(org_a, array[mp], 'app', '2026-12-30', '2026-12-30');       -- with the contract, before the first day
  perform private.hr_give_statement_to(org_a, array[ms], 'paper', '2027-04-05', '2027-04-05');
  if exists (select 1 from private.hr_statement_people(org_a, '2027-04-05') where membership_id in (ms, mp) and needs)
     or (select count(*) from private.hr_statement_people(org_a, '2027-04-06') where membership_id in (ms, mp) and needs and due_on = '2028-04-05') <> 2
     or (select due_on from private.hr_statement_people(org_a, '2028-03-01') where membership_id = ms) <> '2028-04-05' then raise exception 'HR STATEMENTS TEST FAILED: U4 yearly'; end if;
  perform private.hr_give_statement_to(org_a, array[ms], 'app', '2028-04-05', '2028-04-05');
  if exists (select 1 from private.hr_statement_people(org_a, '2028-04-05') where membership_id = ms and needs)
     or not exists (select 1 from private.hr_statement_people(org_a, '2028-04-06') where membership_id = ms and needs) then raise exception 'HR STATEMENTS TEST FAILED: U4 the year'; end if;
  passed := passed + 1;

  -- U5 a change of union: a new edition, the old one stays with whom it was given to, and everybody gets the new one within a month
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  perform public.hr_save_union_details(org_a, 1, 'HU Org A Ltd', none, none);
  perform public.hr_save_union_details(org_a, 2, 'HU Org A Ltd', un, none, d - 1);
  reset role;
  if (select array_agg(give_again order by number) from private.hr_statement_editions where organisation_id = org_a) <> array[false, false, true] then raise exception 'HR STATEMENTS TEST FAILED: U5 again'; end if;
  if (select due_on from private.hr_statement_people(org_a, d) where membership_id = ms) is distinct from least((d - 1 + interval '1 month')::date - 1,
       case when d <= '2027-04-05' then '2027-04-05' when to_char(d, 'MMDD') >= '0406' then make_date(extract(year from d)::int + 1, 4, 5) else make_date(extract(year from d)::int, 4, 5) end) then
    raise exception 'HR STATEMENTS TEST FAILED: U5 a month'; end if;
  ok := false;
  begin update private.hr_statement_editions set content = '[]' where id = e; exception when raise_exception then ok := true; end;
  if not ok or (select content::text from private.hr_statement_editions where id = e) not like '%HU Org A does not%' then raise exception 'HR STATEMENTS TEST FAILED: U5 old edition'; end if;
  passed := passed + 1;

  -- U6 with a contract, in the same step; twice gives it once
  delete from private.hr_statement_given where membership_id = mp;   -- the days tried above may lie ahead of today
  update public.memberships set starts_on = greatest(d, '2027-01-01') where id = mp;
  perform set_config('request.jwt.claims', h2, true); set local role authenticated;
  h := public.hr_save_letter(null, mp, 'contract', '{"title":"Contract","employer":"HU Org A","items":[],"sections":[]}', null);
  r := public.hr_send_letter(h, public.hr_letter(h) ->> 'fingerprint');
  reset role;
  if r ->> 'statement' <> 'given' or (select count(*) from private.hr_statement_given where membership_id = mp and given_on = d and how = 'app') <> 1 then raise exception 'HR STATEMENTS TEST FAILED: U6 %', r; end if;
  passed := passed + 1;

  -- U7 a person reads their own and opening is remembered; others see nothing of it; the list keeps to the properties
  perform set_config('request.jwt.claims', p_new, true); set local role authenticated;
  q := public.hr_my_statement(org_a);
  if q -> 'content' is null or q ->> 'employer' <> 'HU Org A Ltd' or public.hr_my_statement(org_b) is not null then reset role; raise exception 'HR STATEMENTS TEST FAILED: U7 own'; end if;
  reset role;
  if not exists (select 1 from private.hr_statement_given where membership_id = mp and opened_at is not null) then raise exception 'HR STATEMENTS TEST FAILED: U7 opened'; end if;
  foreach v in array array[g2, s2, b2, json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal1')::text] loop
    perform set_config('request.jwt.claims', v, true); set local role authenticated;
    ok := false;
    begin perform public.hr_statement_list(org_a); exception when insufficient_privilege then ok := true; end;
    if ok then ok := false; begin perform public.hr_give_statement(org_a, array[mp], 'app'); exception when insufficient_privilege then ok := true; end; end if;
    reset role;
    if not ok then raise exception 'HR STATEMENTS TEST FAILED: U7 %', v; end if;
  end loop;
  perform set_config('request.jwt.claims', l2, true); set local role authenticated;
  q := public.hr_statement_list(org_a) -> 'people';
  if q @> jsonb_build_array(jsonb_build_object('membership_id', ms)) or not q @> jsonb_build_array(jsonb_build_object('membership_id', mp)) then reset role; raise exception 'HR STATEMENTS TEST FAILED: U7 properties %', q; end if;
  ok := false;
  begin perform public.hr_give_statement(org_a, array[mp, ms], 'app'); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HR STATEMENTS TEST FAILED: U7 gave at another property'; end if;
  passed := passed + 1;

  -- U8 paper needs its day; nothing is open to the tables or to strangers
  foreach v in array array[null, (d + 1)::text, (d - 500)::text] loop
    ok := false;
    begin perform public.hr_give_statement(org_a, array[mp], 'paper', v::date); exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'HR STATEMENTS TEST FAILED: U8 day %', v; end if;
  end loop;
  reset role;
  if exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname ~ '(statement|union)' and p.proname ~ 'hr_'
             and (has_function_privilege('anon', p.oid, 'execute') or (p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute'))))
     or has_table_privilege('authenticated', 'private.hr_statements', 'select') or has_table_privilege('authenticated', 'private.hr_statement_given', 'select')
     or has_table_privilege('authenticated', 'private.hr_statement_editions', 'select') then raise exception 'HR STATEMENTS TEST FAILED: U8 privileges'; end if;
  passed := passed + 1;

  raise exception 'HR STATEMENTS TESTS PASSED (%/8)', passed;
end;
$t$;
