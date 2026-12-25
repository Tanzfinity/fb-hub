-- Taventra Hub · Events online enquiries tests: the form a business switches on, what a visitor may send and
-- learn, who reads and answers enquiries, the reminder, retention and the report.
-- Self-rolling-back. success → "EVENTS ENQUIRIES TESTS PASSED (14/14)". Development database only.
do $t$
declare
  -- uo: owner; um: manager in the events team at site 1; uk: department manager in the kitchen at site 1, with events.manage;
  -- us: team member in the events team; um2: manager at site 2 only; ub: owner of another business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); um2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  slug text; org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mk uuid; ms uuid; mm2 uuid;
  dep_ev uuid; dep_k uuid; q1 uuid; q2 uuid; q3 uuid; ev uuid; hall2 uuid;
  n int; ok boolean; npass int := 0; r jsonb; good jsonb; settings jsonb; bad jsonb; s text; sig text; k int; j text;
  today date := (now() at time zone 'Europe/London')::date;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m2 text := json_build_object('sub', um2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  create function pg_temp.fails(q text, state text) returns boolean language plpgsql as $f$
  begin
    execute q;
    return false;
  exception when others then
    if sqlstate <> state then raise notice 'got % (%) for %', sqlstate, sqlerrm, q; end if;
    return sqlstate = state;
  end $f$;
  -- A website form's call: a challenge from a minute ago, solved here, sent as an anonymous visitor.
  create function pg_temp.ask(p_slug text, p_payload jsonb, n int) returns jsonb language plpgsql as $f$
  declare
    ch text := 'v1.' || (floor(extract(epoch from now()))::bigint - 60) || '.' || md5(n::text || clock_timestamp()::text);
    sig text := private.access_challenge_sign(ch);
    sol int := 0;
    r jsonb;
  begin
    while not private.access_challenge_solved(ch, sol::text, 6) loop sol := sol + 1; end loop;
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    r := public.ev_public_enquire(p_slug, p_payload, ch, sig, sol::text);
    reset role;
    return r;
  exception when others then
    reset role;
    raise;
  end $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ev-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, us, um2, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('EV Org A', 'ev-a-' || sfx, '{restaurant}', 'Site A');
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
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('EV Org B', 'ev-b-' || sfx, '{restaurant}', 'Site B');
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
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (uk, 'department_manager'), (us, 'team_member'), (um2, 'manager')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  -- events.manage alone is not enough: running events also needs the events team
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r.id, 'events.manage' from public.roles r where r.organisation_id = org_a and r.key = 'department_manager'
  on conflict do nothing;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mm2 from public.memberships where organisation_id = org_a and user_id = um2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Function team', 'events') returning id into dep_ev;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Main kitchen', 'kitchen') returning id into dep_k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, dep_ev), (org_a, mk, loc, dep_k), (org_a, ms, loc, dep_ev), (org_a, mm2, loc2, null);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'events' from unnest(array[org_a, org_b]) o on conflict do nothing;

  slug := 'oak-events-' || sfx;
  settings := jsonb_build_object('enabled', true, 'slug', slug, 'phone', '020 7946 0100',
    'privacy_url', 'https://www.example.com/privacy', 'intro', 'Tell us about your day.', 'daily_limit', 30, 'retention_months', 12);
  good := jsonb_build_object('event_type', 'wedding', 'wanted_on', today + 90, 'flexible', true, 'start_time', '14:30',
    'guests', 95, 'name', 'Zzyzx Visitor', 'email', 'zzyzx@example.test', 'phone', '020 7946 0111', 'company', 'Zzyzx Ltd',
    'message', E'Two lines.\nWe would like the garden.', 'status', 'booked', 'location_id', loc2);

  -- Q1 Off at first; only someone who runs events at the property may switch it on, and it needs its details
  if public.ev_public_form(slug) is not null then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q1 open'; end if;
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    perform set_config('request.jwt.claims', j, true);
    set local role authenticated;
    ok := pg_temp.fails(format('select public.ev_save_online(%L, %L, %L)', org_a, loc, settings), '42501')
      and pg_temp.fails(format('select public.ev_save_online_sites(%L, %L, %L)', org_a, loc, '{https://a.example.com}'), '42501');
    reset role;
    if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q1 %', j; end if;
  end loop;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.ev_save_online(%L, %L, %L)', org_a, loc, settings - 'phone'), '22023')
    and pg_temp.fails(format('select public.ev_save_online(%L, %L, %L)', org_a, loc, settings || '{"privacy_url":"javascript:alert(1)"}'), '22023')
    and pg_temp.fails(format('select public.ev_save_online(%L, %L, %L)', org_a, loc, settings || '{"daily_limit":0}'), '22023')
    and pg_temp.fails(format('select public.ev_save_online_sites(%L, %L, %L)', org_a, loc, '{"https://a.example.com; script-src *"}'), '22023');
  perform public.ev_save_online(org_a, loc, settings);
  perform public.ev_save_online_sites(org_a, loc, array['https://www.oak.example.com']);
  reset role;
  if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q1 bad settings saved'; end if;
  npass := npass + 1;

  -- Q2 A visitor learns only what the form needs; closed, unknown and "module off" look the same
  set local role anon;
  r := public.ev_public_form(slug);
  ok := public.ev_public_frame(slug) = array['https://www.oak.example.com'] and public.ev_public_frame('nobody-here') = '{}'
    and (public.ev_public_challenge() ->> 'bits')::int = 18;
  reset role;
  if not ok or (select array_agg(x order by x) from jsonb_object_keys(r) x)
       <> array['accent', 'business', 'demo', 'intro', 'phone', 'privacy_url', 'theme', 'venue'] then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q2 %', r; end if;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'events';
  if public.ev_public_form(slug) is not null or public.ev_public_frame(slug) <> '{}' then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q2 module off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'events';
  npass := npass + 1;

  -- Q3 Another business cannot take a page name that has been used
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_online(org_a, loc, settings || jsonb_build_object('slug', slug || '-new'));
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.ev_save_online(%L, %L, %L)', org_b,
    (select id from public.locations where organisation_id = org_b), settings), '23505');
  reset role;
  if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q3 name taken over'; end if;
  -- a name saved with the form off has not been used, so it keeps nobody out
  set local role authenticated;
  perform public.ev_save_online(org_b, (select id from public.locations where organisation_id = org_b),
    settings || jsonb_build_object('slug', slug || '-idle', 'enabled', false));
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := not pg_temp.fails(format('select public.ev_save_online(%L, %L, %L)', org_a, loc,
    settings || jsonb_build_object('slug', slug || '-idle')), '23505');
  reset role;
  if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q3 idle name'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_save_online(org_a, loc, settings);
  reset role;
  npass := npass + 1;

  -- the check is made quick for this test only (rolled back)
  create or replace function private.access_challenge_bits() returns integer language sql immutable set search_path = '' as 'select 5';

  -- Q4 A good enquiry is stored at the form's own property, as new; anything extra in it is dropped
  r := pg_temp.ask(slug, good, 1);
  select e.id into q1 from public.ev_enquiries e where e.organisation_id = org_a and e.ref = r ->> 'ref'
    and e.location_id = loc and e.status = 'new' and e.event_type = 'wedding' and e.wanted_on = today + 90
    and e.date_flexible and e.start_time = '14:30' and e.guests = 95 and e.name = 'Zzyzx Visitor'
    and e.email = 'zzyzx@example.test' and e.company = 'Zzyzx Ltd' and e.message like E'Two lines.\n%' and e.event_id is null;
  if q1 is null or (select count(*) from jsonb_object_keys(r)) <> 1 then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q4 %', r; end if;
  if exists (select 1 from public.ev_events where organisation_id = org_a) then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q4 made a booking'; end if;
  npass := npass + 1;

  -- Q5 Bad input is refused and nothing is stored
  foreach bad in array array[
    good || '{"event_type":"rave"}', good - 'event_type', good || jsonb_build_object('wanted_on', today - 1),
    good || jsonb_build_object('wanted_on', today + 1200), good || '{"wanted_on":"soon"}', good - 'wanted_on',
    good || '{"guests":0}', good || '{"guests":10001}', good || '{"guests":"many"}', good || '{"start_time":"25:00"}',
    good || '{"name":" "}', good || jsonb_build_object('name', repeat('a', 81)), good || jsonb_build_object('name', E'A\nBcc: b'),
    good || '{"email":"nobody"}', good || '{"email":"josé@hotel.co.uk"}', good || '{"email":"jo..e@example.com"}', good || '{"phone":"12"}', good || jsonb_build_object('company', repeat('a', 121)),
    good || jsonb_build_object('message', repeat('a', 1501)), good || jsonb_build_object('flexible', 'perhaps'), '[]'::jsonb]
  loop
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L, 2)', slug, bad), '22023') then
      raise exception 'EVENTS ENQUIRIES TEST FAILED: Q5 accepted %', bad; end if;
  end loop;
  if not pg_temp.fails(format('select pg_temp.ask(%L, %L, 2)', 'nobody-here', good), 'EV404')
     or (select count(*) from public.ev_enquiries where organisation_id = org_a) <> 1 then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q5 stored'; end if;
  npass := npass + 1;

  -- Q6 Optional parts may be left out
  r := pg_temp.ask(slug, good - 'start_time' - 'company' - 'message' - 'flexible' || '{"email":"two@example.test","guests":40}', 3);
  select id into q2 from public.ev_enquiries where organisation_id = org_a and ref = r ->> 'ref'
    and start_time is null and company is null and message is null and not date_flexible;
  if q2 is null then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q6 %', r; end if;
  npass := npass + 1;

  -- Q7 A check works once, and is spent when the answer is no; limits per address and per day
  update public.ev_online_settings set daily_limit = 2 where location_id = loc;
  s := 'v1.' || (floor(extract(epoch from now()))::bigint - 60) || '.' || md5('q7' || sfx);
  sig := private.access_challenge_sign(s); k := 0;
  while not private.access_challenge_solved(s, k::text, 6) loop k := k + 1; end loop;
  if public.ev_public_enquire(slug, good, s, sig, k::text) ->> 'error' is distinct from 'EV429' then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q7 day limit'; end if;
  update public.ev_online_settings set daily_limit = 30 where location_id = loc;
  if not pg_temp.fails(format('select public.ev_public_enquire(%L, %L, %L, %L, %L)', slug, good, s, sig, k), '22023') then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q7 check used twice'; end if;
  perform pg_temp.ask(slug, good, 4);
  perform pg_temp.ask(slug, good, 5);
  if pg_temp.ask(slug, good, 6) ->> 'error' is distinct from 'EV429' then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q7 address limit'; end if;
  delete from public.ev_enquiries where organisation_id = org_a and id not in (q1, q2);
  npass := npass + 1;

  -- Q8 Only people who run events at the property read enquiries and settings; nobody writes directly
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    perform set_config('request.jwt.claims', j, true);
    set local role authenticated;
    select (select count(*) from public.ev_enquiries where organisation_id = org_a)
         + (select count(*) from public.ev_online_settings where organisation_id = org_a)
         + (select count(*) from public.ev_online_sites where organisation_id = org_a) into n;
    reset role;
    if n <> 0 then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q8 % read %', j, n; end if;
  end loop;
  foreach j in array array[c_o, c_m] loop
    perform set_config('request.jwt.claims', j, true);
    set local role authenticated;
    select count(*) into n from public.ev_enquiries where organisation_id = org_a;
    ok := pg_temp.fails(format('update public.ev_enquiries set status = %L where id = %L', 'spam', q1), '42501')
      and pg_temp.fails(format('delete from public.ev_enquiries where id = %L', q1), '42501')
      and pg_temp.fails(format('update public.ev_online_settings set enabled = false where location_id = %L', loc), '42501');
    reset role;
    if n <> 2 or not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q8 % %', n, ok; end if;
  end loop;
  set local role anon;
  ok := pg_temp.fails('select 1 from public.ev_enquiries', '42501') and pg_temp.fails('select 1 from public.ev_online_settings', '42501');
  reset role;
  if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q8 visitor'; end if;
  npass := npass + 1;

  -- Q9 Answers: declined, back to new, spam; a second answer is refused; others cannot answer
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    perform set_config('request.jwt.claims', j, true);
    set local role authenticated;
    ok := pg_temp.fails(format('select public.ev_answer_enquiry(%L, %L, %L)', org_a, q2, 'declined'), '42501');
    reset role;
    if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q9 % answered', j; end if;
  end loop;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ev_answer_enquiry(org_a, q2, 'declined');
  ok := pg_temp.fails(format('select public.ev_answer_enquiry(%L, %L, %L)', org_a, q2, 'spam'), 'P0001')
    and pg_temp.fails(format('select public.ev_answer_enquiry(%L, %L, %L)', org_a, q2, 'booked'), 'P0001');
  select ok and status = 'declined' and answered_by = um and answered_at is not null into ok from public.ev_enquiries where id = q2;
  perform public.ev_answer_enquiry(org_a, q2, 'new');
  select ok and status = 'new' and answered_by is null and answered_at is null into ok from public.ev_enquiries where id = q2;
  reset role;
  if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q9'; end if;
  npass := npass + 1;

  -- Q10 A booking from an enquiry: an enquiry-status event at the enquiry's property, once; a refusal leaves it new
  insert into public.ev_spaces (organisation_id, location_id, name) values (org_a, loc2, 'Far room') returning id into hall2;
  j := format('select public.ev_book_enquiry(%L, %L, null, %L, %L, %L, %L, 95, null, null, null, null, %L)', org_a, q1,
    'Visitor wedding', 'wedding', (today + 90 + time '14:30') at time zone 'Europe/London',
    (today + 90 + time '23:00') at time zone 'Europe/London', '{"contact_name":"Zzyzx Visitor"}');
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := pg_temp.fails(j, '42501');
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := ok and pg_temp.fails(replace(j, 'null, ''Visitor wedding''', format('%L, ''Visitor wedding''', hall2)), 'P0001')
    and (select status from public.ev_enquiries where id = q1) = 'new';
  execute j into ev;
  ok := ok and (select location_id = loc and status = 'enquiry' and hold_until is null from public.ev_events where id = ev)
    and (select status = 'booked' and event_id = ev and answered_by = um from public.ev_enquiries where id = q1)
    and pg_temp.fails(j, 'P0001')
    and pg_temp.fails(format('select public.ev_answer_enquiry(%L, %L, %L)', org_a, q1, 'new'), 'P0001');
  reset role;
  if not ok or (select count(*) from public.ev_events where organisation_id = org_a) <> 1 then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q10'; end if;
  npass := npass + 1;

  -- Q11 A reminder after 24 hours, only for those who run events there, and with nothing personal in it
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.action_centre(org_a) a where a.kind = 'event_enquiry_waiting';
  reset role;
  if n <> 0 then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q11 too early'; end if;
  update public.ev_enquiries set created_at = now() - interval '25 hours' where id in (q1, q2);
  foreach j in array array[c_m, c_k, c_s, c_m2] loop
    perform set_config('request.jwt.claims', j, true);
    set local role authenticated;
    select count(*) filter (where a.ref_id = q2 and a.link = '/events/enquiries?at=' || loc and a.location_id = loc
             and a.title = (select ref from public.ev_enquiries where id = q2) and a::text not ilike '%zzyzx%')
           + 10 * count(*) filter (where a.ref_id is distinct from q2) into n
    from public.action_centre(org_a) a where a.kind = 'event_enquiry_waiting';
    reset role;
    if n <> (case when j = c_m then 1 else 0 end) then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q11 % %', j, n; end if;
  end loop;
  npass := npass + 1;

  -- Q12 The audit log records what happened, never who asked or what they wrote
  if not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'ev_enquiries' and entity_id = q1)
     or exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'ev_enquiries'
                and (changes::text ilike '%zzyzx%' or changes::text ilike '%garden%' or changes::text like '%7946 0111%')) then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q12'; end if;
  npass := npass + 1;

  -- Q13 (first answer) putting a declined enquiry back keeps the time it was first answered
  if (select first_answered_at from public.ev_enquiries where id = q2) is null
     or (select first_answered_at <> answered_at from public.ev_enquiries where id = q1) then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q13 first answer'; end if;

  -- Q13 The report: enquiries, answered, hours to answer and won, by month and type; spam left out; refused to others
  update public.ev_enquiries set answered_at = created_at + interval '20 days', first_answered_at = created_at + interval '5 hours' where id = q1;
  perform pg_temp.ask(slug, good || '{"email":"three@example.test"}', 7);
  update public.ev_enquiries set status = 'spam', answered_at = now() where organisation_id = org_a and email = 'three@example.test' returning id into q3;
  update public.ev_events set status = 'confirmed' where id = ev;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  r := public.report_event_enquiries(org_a, today - 5, today, loc);
  reset role;
  if (select sum((x ->> 'enquiries')::int) from jsonb_array_elements(r -> 'months') x) <> 2
     or (select sum((x ->> 'won')::int) from jsonb_array_elements(r -> 'types') x) <> 1
     or (select sum((x ->> 'answered')::int) from jsonb_array_elements(r -> 'months') x) <> 1
     or (r -> 'months' -> 0 ->> 'hours')::numeric <> 5 or r::text ilike '%zzyzx%' then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q13 %', r; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.report_event_enquiries(%L, %L, %L, %L)', org_a, today - 5, today, loc), '42501');
  reset role;
  if not ok then raise exception 'EVENTS ENQUIRIES TEST FAILED: Q13 kitchen'; end if;
  npass := npass + 1;

  -- Q14 Retention: past the business's period every enquiry goes and its booking stays; spam goes 30 days after it was marked
  update public.ev_enquiries set created_at = now() - interval '13 months' where id = q1;
  update public.ev_enquiries set created_at = now() - interval '11 months' where id = q2;
  update public.ev_enquiries set created_at = now() - interval '31 days' where id = q3;
  perform private.ev_enquiries_purge();
  if not exists (select 1 from public.ev_enquiries where id = q3) then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q14 spam deleted the night it was marked'; end if;
  update public.ev_enquiries set answered_at = now() - interval '31 days' where id = q3;
  perform private.ev_enquiries_purge();
  if (select array_agg(id) from public.ev_enquiries where organisation_id = org_a) is distinct from array[q2]
     or not exists (select 1 from public.ev_events where id = ev)
     or has_function_privilege('authenticated', 'private.ev_enquiries_purge()', 'execute')
     or not exists (select 1 from cron.job where command like '%ev_enquiries_purge%') then
    raise exception 'EVENTS ENQUIRIES TEST FAILED: Q14'; end if;
  npass := npass + 1;

  raise exception 'EVENTS ENQUIRIES TESTS PASSED (%/14)', npass;
end;
$t$;
