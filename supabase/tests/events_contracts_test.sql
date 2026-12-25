-- Taventra Hub · Events proposals and contracts tests: price list, business details and terms, drafts, the sums, issuing,
-- the organiser's link, accepting, signatures on paper, copying to the function sheet, who sees what, and retention.
-- Self-rolling-back. success → "EVENTS CONTRACTS TESTS PASSED (24/24)". Development database only.
do $t$
declare
  -- uo: owner; um: manager in the events team at site 1; uk: department manager in the kitchen at site 1, with events.manage;
  -- us: team member in the events team; um2: manager at site 2 only; ub: owner of another business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); um2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mk uuid; ms uuid; mm2 uuid;
  dep_ev uuid; dep_k uuid; hall uuid; ev uuid; ev2 uuid; item uuid; d1 uuid; d2 uuid; d3 uuid; d4 uuid;
  n int; ok boolean; npass int := 0; r jsonb; s jsonb; j text; q text; tok text; tok2 text; tok3 text; f text;
  seller jsonb; terms jsonb; draft jsonb; bad jsonb; before jsonb;
  today date := (now() at time zone 'Europe/London')::date;
  starts timestamptz := date_trunc('day', now()) + interval '90 days 14 hours';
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
  -- What the organiser's page calls: as a visitor with no session.
  create function pg_temp.see(p_token text) returns jsonb language plpgsql as $f$
  declare r jsonb;
  begin
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    r := public.ev_public_document(p_token);
    reset role;
    return r;
  end $f$;
  create function pg_temp.accept(p_token text, p_name text) returns jsonb language plpgsql as $f$
  declare
    ch text := 'v1.' || (floor(extract(epoch from now()))::bigint - 60) || '.' || md5(random()::text || clock_timestamp()::text);
    sig text := private.access_challenge_sign(ch);
    sol int := 0;
    r jsonb;
  begin
    while not private.access_challenge_solved(ch, sol::text, 6) loop sol := sol + 1; end loop;
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    r := public.ev_public_accept(p_token, p_name, ch, sig, sol::text);
    reset role;
    return r;
  exception when others then
    reset role;
    raise;
  end $f$;
  -- a call as somebody signed in
  create function pg_temp.run(p_claims text, q text) returns text language plpgsql as $f$
  declare r text;
  begin
    perform set_config('request.jwt.claims', p_claims, true);
    set local role authenticated;
    execute q into r;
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


  insert into public.ev_spaces (organisation_id, location_id, name) values (org_a, loc, 'Garden Room') returning id into hall;
  ev := pg_temp.run(c_m, format('select public.ev_save_event(%L, null, %L, %L, %L, %L, %L, %L, 80, null, null, null, null, %L)',
    org_a, loc, hall, 'Zzyzx wedding', 'wedding', starts, starts + interval '8 hours',
    '{"contact_name":"Zzyzx Client","email":"zzyzx@example.test"}'))::uuid;
  ev2 := pg_temp.run(c_m, format('select public.ev_save_event(%L, null, %L, null, %L, %L, %L, %L, 20, null, null, null, null, %L)',
    org_a, loc, 'Zzyzx meeting', 'meeting', starts + interval '10 days', starts + interval '10 days 8 hours', '{}'))::uuid;
  seller := '{"name":"The Oak Hotel","address":"1 High Street\nLondon","phone":"020 7946 0100","email":"events@oak.example.com","vat_registered":true,"show_ex_vat":false,"privacy_url":"https://www.example.com/privacy"}';
  terms := '[{"heading":"Cancellation","text":"Our own words about cancelling."},{"heading":"Damage","text":"Our own words about damage."}]';
  draft := jsonb_build_object('client_name', 'Zzyzx Client', 'client_company', '', 'client_address', '', 'guests', 80, 'minimum', 70,
    'valid_until', today + 14, 'notes', 'Music until 23:00.',
    'deposit_pence', 50000, 'deposit_due_on', today + 14,
    'payments', jsonb_build_array(jsonb_build_object('due_on', today + 60, 'amount_pence', 100000)),
    'lines', '[{"name":"Wedding menu","note":"Three courses","section":"food","per_person":true,"price_pence":4500,"vat_bp":2000},
      {"name":"House wine","note":"","section":"drinks","per_person":false,"quantity":10,"price_pence":2499,"vat_bp":2000},
      {"name":"Room hire","note":"","section":"room","per_person":false,"quantity":1,"price_pence":50000,"vat_bp":null},
      {"name":"Cake","note":"","section":"food","per_person":false,"quantity":1,"price_pence":9999,"vat_bp":0},
      {"name":"Midweek discount","note":"","section":"other","per_person":false,"quantity":1,"price_pence":-10000,"vat_bp":2000}]'::jsonb);

  create or replace function private.access_challenge_bits() returns integer language sql immutable set search_path = '' as 'select 5';

  -- C1 The business's details: only someone who runs events at the property, and only sensible values
  q := format('select public.ev_save_seller(%L, %L, %L)', org_a, loc, seller);
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, q), '42501') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C1 %', j; end if;
  end loop;
  foreach bad in array array['{"name":""}', '{"address":""}', '{"privacy_url":"javascript:alert(1)"}', '{"phone":"call me"}',
      '{"email":"nobody"}', '{"vat_registered":"perhaps"}']::jsonb[] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m,
        format('select public.ev_save_seller(%L, %L, %L)', org_a, loc, seller || bad)), '22023') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C1 bad %', bad; end if;
  end loop;
  npass := npass + 1;

  -- C2 The price list
  bad := '{"name":"Wedding menu","note":"Three courses","section":"food","per_person":true,"price_pence":4500,"vat_bp":2000}';
  q := format('select public.ev_save_price(%L, %L, null, %L)', org_a, loc, bad);
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, q), '42501') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C2 %', j; end if;
  end loop;
  item := pg_temp.run(c_m, q)::uuid;
  perform pg_temp.run(c_m, format('select public.ev_save_price(%L, %L, %L, %L)', org_a, loc, item, bad || '{"price_pence":4700}'));
  foreach s in array array['{"name":" "}', '{"price_pence":-1}', '{"price_pence":10000001}', '{"price_pence":12.5}', '{"vat_bp":10001}',
      '{"section":"garden"}', '{"price_pence":null}', '{"per_person":null}']::jsonb[] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m,
        format('select public.ev_save_price(%L, %L, null, %L)', org_a, loc, bad || s)), '22023') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C2 bad %', s; end if;
  end loop;
  -- an item cannot be moved to another property by editing it
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_o,
      format('select public.ev_save_price(%L, %L, %L, %L)', org_a, loc2, item, bad)), '42501')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m2, format('select public.ev_archive_price(%L, %L, true)', org_a, item)), '42501') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C2 other property'; end if;
  perform pg_temp.run(c_m, format('select public.ev_archive_price(%L, %L, true)', org_a, item));
  if (select count(*) from public.ev_price_items where organisation_id = org_a) <> 1
     or not exists (select 1 from public.ev_price_items where id = item and price_pence = 4700 and archived_at is not null) then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C2 saved'; end if;
  npass := npass + 1;

  -- C3 Drafts: who may save one and what it may hold
  q := format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'contract', draft);
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, q), '42501') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C3 %', j; end if;
  end loop;
  foreach bad in array array['{"guests":0}', '{"guests":"many"}', '{"minimum":81}', '{"valid_until":"soon"}', '{"deposit_pence":-1}',
      '{"lines":{}}', '{"payments":[{"due_on":null,"amount_pence":5}]}', '{"lines":[{"name":"X","section":"food","per_person":false,"price_pence":1}]}',
      '{"lines":[{"name":"X","section":"garden","per_person":true,"price_pence":1}]}', '{"lines":["X"]}']::jsonb[]
      || jsonb_build_object('notes', repeat('x', 3001)) || jsonb_build_object('client_name', repeat('x', 121))
      || jsonb_build_object('lines', (select jsonb_agg('{"name":"X","section":"food","per_person":true,"price_pence":1}'::jsonb) from generate_series(1, 61))) loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m,
        format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'contract', draft || bad)), '22023') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C3 bad %', left(bad::text, 100); end if;
  end loop;
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'invoice', draft)), '22023') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C3 kind'; end if;
  perform pg_temp.run(c_m, q);
  perform pg_temp.run(c_m, q);
  if (select count(*) from public.ev_document_drafts where event_id = ev) <> 1 then raise exception 'EVENTS CONTRACTS TEST FAILED: C3 twice'; end if;
  npass := npass + 1;

  -- C4 Nothing can be sent until it is complete
  q := format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev, 'contract');
  r := pg_temp.run(c_m, format('select public.ev_preview_document(%L, %L, %L)', org_a, ev, 'contract'))::jsonb;
  if r -> 'missing' <> '["seller", "terms"]' or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, q), 'P0001') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C4 %', r -> 'missing'; end if;
  perform pg_temp.run(c_m, format('select public.ev_save_seller(%L, %L, %L)', org_a, loc, seller));
  -- the business's terms: versions, and the same words again make no new one
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_k, format('select public.ev_save_terms(%L, %L, %L)', org_a, loc, terms)), '42501')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_save_terms(%L, %L, %L)', org_a, loc, '[]')), '22023')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_save_terms(%L, %L, %L)', org_a, loc, '[{"heading":"Damage","text":" "}]')), '22023')
     or pg_temp.run(c_m, format('select public.ev_save_terms(%L, %L, %L)', org_a, loc, terms)) <> '1'
     or pg_temp.run(c_m, format('select public.ev_save_terms(%L, %L, %L)', org_a, loc, terms)) <> '1'
     or not pg_temp.fails('update public.ev_terms_versions set sections = ''[]''', '42501') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C4 terms'; end if;
  foreach s in array array[jsonb_build_object('p', jsonb_build_object('deposit_due_on', today - 1), 'm', '["dates"]'::jsonb),
      jsonb_build_object('p', jsonb_build_object('payments', jsonb_build_array(jsonb_build_object('due_on', today - 1, 'amount_pence', 5))), 'm', '["dates"]'::jsonb),
      jsonb_build_object('p', jsonb_build_object('valid_until', today + 92), 'm', '["valid_until"]'::jsonb)] || array['{"p":{"client_name":""},"m":["client"]}', '{"p":{"lines":[]},"m":["lines"]}', '{"p":{"valid_until":null},"m":["valid_until"]}',
      '{"p":{"deposit_pence":400000},"m":["payments"]}',
      '{"p":{"deposit_pence":null,"payments":[],"lines":[{"name":"A","section":"food","per_person":false,"quantity":1,"price_pence":100,"vat_bp":0},{"name":"B","section":"other","per_person":false,"quantity":1,"price_pence":-50,"vat_bp":2000}]},"m":["total"]}']::jsonb[]
      || jsonb_build_object('p', jsonb_build_object('valid_until', today - 1), 'm', '["valid_until"]'::jsonb) loop
    perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'contract', draft || (s -> 'p')));
    r := pg_temp.run(c_m, format('select public.ev_preview_document(%L, %L, %L)', org_a, ev, 'contract'))::jsonb;
    if r -> 'missing' <> s -> 'm' or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, q), 'P0001') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C4 % gave %', s, r -> 'missing'; end if;
  end loop;
  npass := npass + 1;

  -- C5 The sums: VAT is worked out for each rate on the total and rounded once
  perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'contract', draft));
  r := pg_temp.run(c_m, format('select public.ev_preview_document(%L, %L, %L)', org_a, ev, 'contract'))::jsonb;
  -- 80 x 45.00 + 10 x 24.99 - 100.00 = 3,749.90 at 20%; 500.00 exempt; 99.99 at 0%
  if r -> 'missing' <> '[]' or (r ->> 'total_pence')::int <> 434989 or (r #>> '{vat,vat_pence}')::int <> 62498
     or (r #>> '{vat,net_pence}')::int <> 372491 or jsonb_array_length(r #> '{vat,rates}') <> 3
     or not (r #> '{vat,rates}') @> '[{"vat_bp":2000,"gross_pence":374990,"net_pence":312492,"vat_pence":62498}]'
     or (r ->> 'balance_pence')::int <> 284989 or r #>> '{lines,0,total_pence}' <> '360000' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C5 %', r; end if;
  perform pg_temp.run(c_m, format('select public.ev_save_seller(%L, %L, %L)', org_a, loc, seller || '{"vat_registered":false,"show_ex_vat":true}'));
  s := pg_temp.run(c_m, format('select public.ev_preview_document(%L, %L, %L)', org_a, ev, 'contract'))::jsonb;
  if s -> 'vat' <> 'null' or s ->> 'total_pence' <> '434989' or s #> '{lines,0,vat_bp}' <> 'null' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C5 not registered %', s; end if;
  perform pg_temp.run(c_m, format('select public.ev_save_seller(%L, %L, %L)', org_a, loc, seller));
  npass := npass + 1;

  -- C6 Issuing: a numbered version that nothing can change
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, q), '42501')
       or not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, format('select public.ev_preview_document(%L, %L, %L)', org_a, ev, 'contract')), '42501') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C6 %', j; end if;
  end loop;
  r := pg_temp.run(c_m, q)::jsonb;
  d1 := (r ->> 'id')::uuid; tok := r ->> 'token';
  if r ->> 'version' <> '1' or tok !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'EVENTS CONTRACTS TEST FAILED: C6 %', r; end if;
  select content into before from public.ev_documents where id = d1;
  perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'contract', draft || '{"guests":90}'));
  perform pg_temp.run(c_m, format('select public.ev_save_seller(%L, %L, %L)', org_a, loc, seller || '{"name":"Another name"}'));
  if pg_temp.run(c_m, format('select public.ev_save_terms(%L, %L, %L)', org_a, loc, '[{"heading":"Damage","text":"New words."}]')) <> '2' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C6 terms version'; end if;
  if (select content from public.ev_documents where id = d1) <> before
     or before #>> '{terms,sections,0,text}' <> 'Our own words about cancelling.' or before ? 'missing'
     or (select fingerprint from public.ev_documents where id = d1) <> encode(extensions.digest(before::text, 'sha256'), 'hex')
     or not pg_temp.fails(format('update public.ev_documents set content = %L where id = %L', '{}', d1), '42501')
     or not pg_temp.fails(format('update public.ev_documents set version = 9 where id = %L', d1), '42501') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C6 frozen'; end if;
  -- the link's code is kept nowhere: only its hash, in a table nobody can read
  if exists (select 1 from public.ev_documents x where x::text like '%' || tok || '%')
     or not exists (select 1 from private.ev_document_links l where l.document_id = d1 and l.token_hash = encode(extensions.digest(tok, 'sha256'), 'hex'))
     or has_table_privilege('authenticated', 'private.ev_document_links', 'select') or has_table_privilege('anon', 'private.ev_document_links', 'select') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C6 link'; end if;
  npass := npass + 1;

  -- C7 The organiser's page: the whole document and nothing from the office
  r := pg_temp.see(tok);
  if r ->> 'state' <> 'open' or r ->> 'kind' <> 'contract' or r ->> 'version' <> '1' or r #>> '{content,total_pence}' <> '434989'
     or r #>> '{content,event,room}' <> 'Garden Room' or r #>> '{content,terms,version}' <> '1' or r::text like '%"section"%'
     or r::text like '%' || ev || '%' or r::text like '%' || org_a || '%' or r::text like '%' || d1 || '%' or r ->> 'demo' <> 'false' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C7 %', r; end if;
  if pg_temp.see(repeat('A', 43)) is not null or pg_temp.see('') is not null or pg_temp.see(null) is not null
     or pg_temp.see(d1::text) is not null then raise exception 'EVENTS CONTRACTS TEST FAILED: C7 unknown'; end if;
  npass := npass + 1;

  -- C8 A new version: the older link says it has been replaced, shows nothing else, and cannot be accepted
  r := pg_temp.run(c_m, q)::jsonb;
  d2 := (r ->> 'id')::uuid; tok2 := r ->> 'token';
  s := pg_temp.see(tok);
  if r ->> 'version' <> '2' or s ->> 'state' <> 'replaced' or s ? 'content' or s ->> 'phone' <> '020 7946 0100'
     or pg_temp.accept(tok, 'Zzyzx Client') <> '{"error":"EV409"}'
     or (select accepted_at from public.ev_documents where id = d1) is not null
     or pg_temp.see(tok2) #>> '{content,guests}' <> '90' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C8 %', s; end if;
  npass := npass + 1;

  -- C9 Accepting: the form check, a full name, once
  if not pg_temp.fails(format('select public.ev_public_accept(%L, %L, %L, %L, %L)', tok2, 'Zzyzx Client', 'v1.1.1', 'x', '1'), '22023')
     or not pg_temp.fails(format('select pg_temp.accept(%L, %L)', tok2, ' Z '), '22023')
     or not pg_temp.fails(format('select pg_temp.accept(%L, %L)', tok2, repeat('z', 121)), '22023')
     or not pg_temp.fails(format('select pg_temp.accept(%L, %L)', tok2, E'Zzyzx\nClient'), '22023')
     or pg_temp.accept(repeat('A', 43), 'Zzyzx Client') <> '{"error":"EV404"}' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C9 refused'; end if;
  delete from public.notifications where organisation_id = org_a;
  r := pg_temp.accept(tok2, '  Zzyzx Q Client ');
  s := pg_temp.accept(tok2, 'Somebody Else');
  if r ->> 'state' <> 'accepted' or s <> '{"error":"EV409"}'
     or not exists (select 1 from public.ev_documents where id = d2 and accepted_name = 'Zzyzx Q Client' and accepted_how = 'online'
                    and accepted_on = today and accepted_at = now() and accepted_by is null)
     or (select status from public.ev_events where id = ev) <> 'enquiry' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C9 % %', r, s; end if;
  r := pg_temp.see(tok2);
  if r ->> 'state' <> 'accepted' or r #>> '{accepted,name}' <> 'Zzyzx Q Client' or r ->> 'fingerprint' is null or not r ? 'content' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C9 page %', r; end if;
  -- the acceptance cannot be changed either
  if not pg_temp.fails(format('update public.ev_documents set accepted_name = %L where id = %L', 'Other', d2), '42501') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C9 changed'; end if;
  -- the money details of the booking follow the contract: nobody types them twice
  if not exists (select 1 from public.ev_event_details where event_id = ev and quoted_total_pence = 479989 and deposit_pence = 50000
                 and deposit_due_on = today + 14 and contact_name = 'Zzyzx Client') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C9 money'; end if;
  npass := npass + 1;

  -- C10 The people who run events there are told, without a name; nobody else is
  if (select array_agg(recipient_id order by recipient_id) from public.notifications where kind = 'events.document')
       is distinct from (select array_agg(x order by x) from unnest(array[uo, um]) x)
     or exists (select 1 from public.notifications where kind = 'events.document'
                and (title || coalesce(body, '') || link) ilike '%zzyzx%')
     or not exists (select 1 from public.notifications where kind = 'events.document'
                    and title = 'Contract accepted: Wedding, ' || to_char(starts at time zone 'Europe/London', 'DD/MM/YYYY')
                    and body = 'Site A' and link = '/app/ev-a-' || sfx || '/events/' || ev || '?tab=documents') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C10 %', (select jsonb_agg(jsonb_build_array(recipient_id, title, body, link)) from public.notifications where kind = 'events.document'); end if;
  npass := npass + 1;

  -- C11 "Valid until" works to the end of that day in London, and not after
  perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev2, 'proposal',
    draft || jsonb_build_object('valid_until', today, 'guests', 20, 'minimum', null, 'deposit_due_on', null)));
  r := pg_temp.run(c_m, format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev2, 'proposal'))::jsonb;
  d3 := (r ->> 'id')::uuid; tok3 := r ->> 'token';
  if pg_temp.see(tok3) ->> 'state' <> 'open' or pg_temp.see(tok3) #> '{content,terms}' <> 'null' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C11 today'; end if;
  alter table public.ev_documents disable trigger user;
  update public.ev_documents set valid_until = today - 1, issued_at = now() - interval '9 days' where id = d3;
  alter table public.ev_documents enable trigger user;
  if pg_temp.see(tok3) ->> 'state' <> 'expired' or pg_temp.see(tok3) ? 'content' or pg_temp.accept(tok3, 'Zzyzx Client') <> '{"error":"EV409"}' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C11 expired'; end if;
  npass := npass + 1;

  -- C12 Signed on paper: by a manager, with a date between sending and today, and before it ran out
  q := 'select public.ev_record_signature(%L, %L, %L, %L)';
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, format(q, org_a, d3, 'Zzyzx Client', today - 2)), '42501') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C12 %', j; end if;
  end loop;
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d3, 'Zzyzx Client', today)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d3, 'Zzyzx Client', today - 10)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d3, 'Zzyzx Client', today + 1)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d1, 'Zzyzx Client', today)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d2, 'Zzyzx Client', today)), 'P0001') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C12 dates'; end if;
  perform pg_temp.run(c_m, format(q, org_a, d3, 'Zzyzx Client', today - 2));
  if not exists (select 1 from public.ev_documents where id = d3 and accepted_how = 'paper' and accepted_on = today - 2 and accepted_by = um)
     or exists (select 1 from public.ev_event_details where event_id = ev2 and quoted_total_pence is not null) then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C12 saved'; end if;
  npass := npass + 1;

  -- C13 Withdrawing and a new link
  r := pg_temp.run(c_m, format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev, 'contract'))::jsonb;
  d4 := (r ->> 'id')::uuid; tok := r ->> 'token';
  -- the contract already accepted still stands, and its link says that a newer one was sent
  s := pg_temp.see(tok2);
  if s ->> 'state' <> 'accepted' or s ->> 'newer' <> 'true' then raise exception 'EVENTS CONTRACTS TEST FAILED: C13 newer %', s; end if;
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, format('select public.ev_new_document_link(%L, %L)', org_a, d4)), '42501')
       or not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, format('select public.ev_withdraw_document(%L, %L)', org_a, d4)), '42501') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C13 %', j; end if;
  end loop;
  tok3 := pg_temp.run(c_m, format('select public.ev_new_document_link(%L, %L)', org_a, d4));
  if pg_temp.see(tok) is not null or pg_temp.see(tok3) ->> 'state' <> 'open' then raise exception 'EVENTS CONTRACTS TEST FAILED: C13 link'; end if;
  perform pg_temp.run(c_m, format('select public.ev_withdraw_document(%L, %L)', org_a, d4));
  if pg_temp.see(tok3) ->> 'state' <> 'withdrawn' or pg_temp.see(tok3) ? 'content' or pg_temp.accept(tok3, 'Zzyzx Client') <> '{"error":"EV409"}'
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_withdraw_document(%L, %L)', org_a, d2)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_new_document_link(%L, %L)', org_a, d4)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d4, 'Zzyzx Client', today)), 'P0001')
     -- a withdrawn version replaces nothing
     or pg_temp.see(tok2) ->> 'newer' <> 'false' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C13 withdrawn'; end if;
  npass := npass + 1;

  -- C14 The booking changes after sending: the organiser cannot accept what is no longer planned
  r := pg_temp.run(c_m, format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev, 'contract'))::jsonb;
  tok := r ->> 'token';
  update public.ev_events set starts_at = starts_at + interval '1 day', ends_at = ends_at + interval '1 day' where id = ev;
  if pg_temp.see(tok) ->> 'state' <> 'changed' or pg_temp.see(tok) ? 'content' or pg_temp.accept(tok, 'Zzyzx Client') <> '{"error":"EV409"}' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C14 date'; end if;
  update public.ev_events set starts_at = starts_at - interval '1 day', ends_at = ends_at - interval '1 day', space_id = null where id = ev;
  ok := pg_temp.see(tok) ->> 'state' = 'changed';
  update public.ev_events set space_id = hall, guests = 85 where id = ev;
  ok := ok and pg_temp.see(tok) ->> 'state' = 'open';
  update public.ev_events set status = 'cancelled', cancelled_at = now(), cancelled_reason = 'Test reason' where id = ev;
  ok := ok and pg_temp.see(tok) ->> 'state' = 'changed' and pg_temp.see(tok2) ->> 'state' = 'accepted'
    and pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev, 'contract')), 'P0001');
  update public.ev_events set status = 'provisional', cancelled_at = null, cancelled_reason = null where id = ev;
  if not ok then raise exception 'EVENTS CONTRACTS TEST FAILED: C14'; end if;
  -- the module off, or the business closed: every link is dead
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'events';
  ok := pg_temp.see(tok) is null and pg_temp.see(tok2) is null and pg_temp.accept(tok, 'Zzyzx Client') = '{"error":"EV404"}';
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'events');
  update public.organisations set suspended_at = now() where id = org_a;
  ok := ok and pg_temp.see(tok) is null;
  update public.organisations set suspended_at = null where id = org_a;
  if not ok then raise exception 'EVENTS CONTRACTS TEST FAILED: C14 module off'; end if;
  npass := npass + 1;

  -- C15 Accepted lines go to the function sheet once, after what is there, without discounts
  insert into public.ev_sheet_lines (organisation_id, event_id, position, section, description) values (org_a, ev, 3, 'timings', 'Doors open');
  q := 'select public.ev_document_to_sheet(%L, %L)';
  foreach j in array array[c_k, c_s, c_m2, c_b] loop
    if not pg_temp.fails(format('select pg_temp.run(%L, %L)', j, format(q, org_a, d2)), '42501') then raise exception 'EVENTS CONTRACTS TEST FAILED: C15 %', j; end if;
  end loop;
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d1)), 'P0001')
     or pg_temp.run(c_m, format(q, org_a, d2)) <> '4'
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d2)), 'P0001') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C15 once'; end if;
  select jsonb_agg(jsonb_build_array(position, section, description, quantity, unit_price_pence, notes) order by position) into r
  from public.ev_sheet_lines where event_id = ev;
  if r <> '[[0,"timings","Doors open",null,null,null],[1,"food","Wedding menu",90,4500,"Three courses"],[2,"drinks","House wine",10,2499,null],[3,"room","Room hire",1,50000,null],[4,"food","Cake",1,9999,null]]'
     or (select sheet_changed_at from public.ev_events where id = ev) is null then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C15 %', r; end if;
  npass := npass + 1;

  -- C16 Who can read: the people who run events there. Nobody writes to a table, and a visitor has none
  foreach f in array array['ev_sales_settings', 'ev_price_items', 'ev_terms_versions', 'ev_document_drafts', 'ev_documents'] loop
    foreach j in array array[c_o, c_m, c_k, c_s, c_m2, c_b] loop
      n := pg_temp.run(j, format('select count(*) from public.%I where organisation_id = %L', f, org_a))::int;
      if (n > 0) <> (j in (c_o, c_m)) then raise exception 'EVENTS CONTRACTS TEST FAILED: C16 % sees % %', j, n, f; end if;
    end loop;
    if has_table_privilege('authenticated', 'public.' || f, 'insert,update,delete,truncate') or has_table_privilege('anon', 'public.' || f, 'select') then
      raise exception 'EVENTS CONTRACTS TEST FAILED: C16 grants %', f; end if;
  end loop;
  -- the other business cannot use this one's ids in its own name
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_b, format('select public.ev_withdraw_document(%L, %L)', org_b, d4)), '42501')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_b, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_b, ev, 'contract', draft)), '42501') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C16 other business'; end if;
  npass := npass + 1;

  -- C17 The audit log says that it was done and by whom, never the names, the prices agreed or the wording
  if exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type in ('ev_documents', 'ev_document_drafts')
             and (changes::text ilike '%zzyzx%' or changes::text like '%Wedding menu%' or changes::text like '%434989%'))
     or not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'ev_documents' and action = 'insert' and actor_id = um) then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C17'; end if;
  npass := npass + 1;

  -- C18 What is sent is what was read: new terms, new VAT or a moved booking since the check are refused
  update public.ev_events set guests = 90 where id = ev;
  perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'contract', draft));
  f := pg_temp.run(c_m, format('select public.ev_preview_document(%L, %L, %L) ->> %L', org_a, ev, 'contract', 'check'));
  q := format('select public.ev_issue_document(%L, %L, %L, %L)', org_a, ev, 'contract', f);
  select count(*) into n from public.ev_documents where event_id = ev;
  perform pg_temp.run(c_o, format('select public.ev_save_terms(%L, %L, %L)', org_a, loc, '[{"heading":"Damage","text":"Words nobody read."}]'));
  ok := pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, q), 'P0001')
    and pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_issue_document(%L, %L, %L, null)', org_a, ev, 'contract')), 'P0001');
  f := pg_temp.run(c_m, format('select public.ev_preview_document(%L, %L, %L) ->> %L', org_a, ev, 'contract', 'check'));
  update public.ev_events set starts_at = starts_at + interval '1 hour' where id = ev;
  q := format('select public.ev_issue_document(%L, %L, %L, %L)', org_a, ev, 'contract', f);
  ok := ok and pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, q), 'P0001')
    and (select count(*) from public.ev_documents where event_id = ev) = n;
  update public.ev_events set starts_at = starts_at - interval '1 hour' where id = ev;
  r := pg_temp.run(c_m, q)::jsonb;
  d4 := (r ->> 'id')::uuid; tok := r ->> 'token';
  if not ok or (select content from public.ev_documents where id = d4) ? 'check' then raise exception 'EVENTS CONTRACTS TEST FAILED: C18'; end if;
  npass := npass + 1;

  -- C19 A draft a colleague saved meanwhile is not lost; your own older page may save over your own work
  update public.ev_document_drafts set updated_at = now() - interval '1 hour', updated_by = uo where event_id = ev and kind = 'contract';
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_save_draft(%L, %L, %L, %L, %L)', org_a, ev, 'contract', draft, now() - interval '2 hours')), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'contract', draft)), 'P0001') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C19 lost'; end if;
  perform pg_temp.run(c_o, format('select public.ev_save_draft(%L, %L, %L, %L, %L)', org_a, ev, 'contract', draft, now() - interval '2 hours'));
  perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, %L)', org_a, ev, 'contract', draft, now()));
  npass := npass + 1;

  -- C20 A booking form opened before the contract was accepted cannot wipe what it filled in
  select to_jsonb(x) into before from public.ev_event_details x where event_id = ev;
  update public.ev_event_details set updated_at = now() - interval '1 hour' where event_id = ev;
  q := 'select public.ev_save_event(%L, %L, %L, %L, %L, %L, %L, %L, 90, null, null, null, null, %L)';
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, ev, loc, hall, 'Zzyzx wedding', 'wedding', starts, starts + interval '8 hours',
        jsonb_build_object('contact_name', 'Zzyzx Client', 'seen', now() - interval '2 hours'))), 'P0001')
     or (select quoted_total_pence from public.ev_event_details where event_id = ev) is distinct from (before ->> 'quoted_total_pence')::int then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C20 wiped'; end if;
  perform pg_temp.run(c_m, format(q, org_a, ev, loc, hall, 'Zzyzx wedding', 'wedding', starts, starts + interval '8 hours',
    before || jsonb_build_object('phone', '020 7946 0111', 'seen', now() - interval '1 hour')));
  if not exists (select 1 from public.ev_event_details where event_id = ev and phone = '020 7946 0111' and quoted_total_pence = 479989) then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C20 saved'; end if;
  npass := npass + 1;

  -- C21 A function sheet opened before the lines were copied cannot delete them; deleting lines you did see still works
  select to_jsonb(array_agg(id)) into r from public.ev_sheet_lines where event_id = ev and description = 'Doors open';
  q := 'select public.ev_save_sheet(%L, %L, %L, %L, (select array_agg(x::uuid) from jsonb_array_elements_text(%L) x))';
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, ev, '[{"section":"food","description":"Typed line"}]', '[]', r)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_save_sheet(%L, %L, %L, %L, %L)', org_a, ev, '[]', '[]', '{}')), 'P0001')
     or (select count(*) from public.ev_sheet_lines where event_id = ev) <> 5 then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C21 deleted'; end if;
  select to_jsonb(array_agg(id)) into r from public.ev_sheet_lines where event_id = ev;
  perform pg_temp.run(c_m, format(q, org_a, ev, '[{"section":"food","description":"Typed line"}]', '[]', r));
  -- the page as it was before this change sends no list of lines: it still saves
  perform pg_temp.run(c_m, format('select public.ev_save_sheet(%L, %L, %L, %L)', org_a, ev, '[]', '[]'));
  if (select count(*) from public.ev_sheet_lines where event_id = ev) <> 0 then raise exception 'EVENTS CONTRACTS TEST FAILED: C21 saved'; end if;
  npass := npass + 1;

  -- C22 Only the lines that stand are copied: the newest accepted contract, or without one the newest accepted proposal
  alter table public.ev_documents disable trigger user;
  update public.ev_documents set sheet_copied_at = null, sheet_copied_by = null where event_id = ev;
  alter table public.ev_documents enable trigger user;
  if pg_temp.accept(tok, 'Zzyzx Client') ->> 'state' <> 'accepted' then raise exception 'EVENTS CONTRACTS TEST FAILED: C22 accept'; end if;
  perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev, 'proposal', draft));
  s := pg_temp.run(c_m, format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev, 'proposal'))::jsonb;
  if pg_temp.accept(s ->> 'token', 'Zzyzx Client') ->> 'state' <> 'accepted' then raise exception 'EVENTS CONTRACTS TEST FAILED: C22 proposal'; end if;
  q := 'select public.ev_document_to_sheet(%L, %L)';
  if not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, d2)), 'P0001')
     or not pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format(q, org_a, s ->> 'id')), 'P0001')
     or pg_temp.run(c_m, format(q, org_a, d4)) <> '4' then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C22'; end if;
  npass := npass + 1;

  -- C23 After the event: its own state, and a signature given in time can still be recorded until the event is completed
  r := pg_temp.run(c_m, format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev2, 'proposal'))::jsonb;
  d1 := (r ->> 'id')::uuid; tok := r ->> 'token';
  alter table public.ev_documents disable trigger user;
  update public.ev_documents set starts_at = now() - interval '9 hours', ends_at = now() - interval '1 hour', issued_at = now() - interval '9 days',
    valid_until = today - 2 where id = d1;
  alter table public.ev_documents enable trigger user;
  update public.ev_events set starts_at = now() - interval '9 hours', ends_at = now() - interval '1 hour' where id = ev2;
  ok := pg_temp.see(tok) ->> 'state' = 'past' and not pg_temp.see(tok) ? 'content' and pg_temp.accept(tok, 'Zzyzx Client') = '{"error":"EV409"}';
  update public.ev_events set status = 'completed' where id = ev2;
  ok := ok and pg_temp.see(tok) ->> 'state' = 'past'
    and pg_temp.fails(format('select pg_temp.run(%L, %L)', c_m, format('select public.ev_record_signature(%L, %L, %L, %L)', org_a, d1, 'Zzyzx Client', today - 3)), 'P0001');
  update public.ev_events set status = 'confirmed' where id = ev2;
  perform pg_temp.run(c_m, format('select public.ev_record_signature(%L, %L, %L, %L)', org_a, d1, 'Zzyzx Client', today - 3));
  if not ok or (select accepted_how from public.ev_documents where id = d1) <> 'paper' then raise exception 'EVENTS CONTRACTS TEST FAILED: C23'; end if;
  npass := npass + 1;

  -- C24 Retention: a year after the event, drafts and what nobody accepted go; what was accepted stays
  select count(*) into n from public.ev_documents where event_id in (ev, ev2);
  perform private.ev_documents_purge();
  ok := (select count(*) from public.ev_documents where event_id in (ev, ev2)) = n;
  update public.ev_events set starts_at = now() - interval '13 months', ends_at = now() - interval '13 months' + interval '8 hours' where id in (ev, ev2);
  perform private.ev_documents_purge();
  if not ok or (select array_agg(id order by id) from public.ev_documents where event_id in (ev, ev2))
        is distinct from (select array_agg(id order by id) from public.ev_documents where event_id in (ev, ev2) and accepted_at is not null)
     or not exists (select 1 from public.ev_documents where id = d2) or (select count(*) from public.ev_documents where event_id in (ev, ev2)) >= n
     or exists (select 1 from public.ev_document_drafts where event_id in (ev, ev2))
     or not exists (select 1 from cron.job where jobname = 'ev-documents-purge') then
    raise exception 'EVENTS CONTRACTS TEST FAILED: C24'; end if;
  npass := npass + 1;

  raise exception 'EVENTS CONTRACTS TESTS PASSED (%/24)', npass;
end;
$t$;
