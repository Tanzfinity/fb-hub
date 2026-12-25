-- Taventra Hub · Events invoices tests: the permission, invoice details, drafts, the sums and VAT, numbers, final invoices,
-- credit notes, payments, status, who sees what, the Action Centre, downloads and retention.
-- Self-rolling-back. success → "EVENTS INVOICES TESTS PASSED (29/29)". Development database only.
do $t$
declare
  -- uo: owner; um: manager in the events team at site 1 (events.manage, no events.invoices); uk: department manager in the
  -- kitchen at site 1 with both permissions; ua: accounts, events team at site 1, only events.invoices;
  -- um2: accounts at site 2 only; ub: owner of another business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); um2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mk uuid; ms uuid; mm2 uuid; acc uuid;
  dep_ev uuid; dep_k uuid; ev uuid; ev2 uuid; ev3 uuid; i1 uuid; i2 uuid; i3 uuid; c1 uuid; pay uuid; q1 uuid; e1 uuid; pg_new text;
  n int; m int; ok boolean; npass int := 0; r jsonb; s jsonb; j text; q text; f text;
  details jsonb; draft jsonb; bad jsonb; final jsonb;
  today date := (now() at time zone 'Europe/London')::date;
  starts timestamptz := date_trunc('day', now()) + interval '90 days 14 hours';
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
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
  create function pg_temp.refused(p_claims text, q text, state text) returns boolean language sql as $f$
    select pg_temp.fails(format('select pg_temp.run(%L, %L)', p_claims, q), state);
  $f$;
  -- save a draft and read it back as it would be issued
  create function pg_temp.look(p_claims text, p_org uuid, p_event uuid, p_kind text, p jsonb) returns jsonb language plpgsql as $f$
  begin
    perform pg_temp.run(p_claims, format('select public.ev_save_invoice_draft(%L, %L, %L, %L, null)', p_org, p_event, p_kind, p));
    return pg_temp.run(p_claims, format('select public.ev_preview_invoice(%L, %L, %L)', p_org, p_event, p_kind))::jsonb;
  end $f$;
  create function pg_temp.issue(p_claims text, p_org uuid, p_event uuid, p_kind text, p jsonb) returns uuid language plpgsql as $f$
  declare v jsonb := pg_temp.look(p_claims, p_org, p_event, p_kind, p);
  begin
    return (pg_temp.run(p_claims, format('select public.ev_issue_invoice(%L, %L, %L, %L)', p_org, p_event, p_kind, v ->> 'check'))::jsonb ->> 'id')::uuid;
  end $f$;
  create function pg_temp.state(p_org uuid, p_invoice uuid) returns text language sql as $f$
    select state from private.ev_invoice_money(p_org, null, null, p_invoice);
  $f$;
  create function pg_temp.owed(p_org uuid, p_invoice uuid) returns integer language sql as $f$
    select balance_pence from private.ev_invoice_money(p_org, null, null, p_invoice);
  $f$;
  create function pg_temp.pay(p_org uuid, p_invoice uuid, p_amount int, p_on date, p_more text default 'false, false') returns text language sql as $f$
    select format('select public.ev_record_payment(%L, %L, %s, %L, %L, %L, %s, %s)', p_org, p_invoice, p_amount, p_on, 'bank', 'Zzyzx ref', p_more,
                  pg_temp.owed(p_org, p_invoice));
  $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ev-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ua, um2, ub]) as x;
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
  select org_a, x.u, r.id from (values (um, 'manager'), (uk, 'department_manager'), (ua, 'team_member'), (um2, 'manager')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  -- events.manage alone is not enough: running events also needs the events team
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r.id, p from public.roles r, unnest(array['events.manage', 'events.invoices']) p
  where r.organisation_id = org_a and r.key = 'department_manager'
  on conflict do nothing;
  -- the accountant holds events.invoices and nothing else about events
  insert into public.roles (organisation_id, key, name, is_system) values (org_a, 'accounts', 'Accounts', false) returning id into acc;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, acc, 'events.invoices');
  update public.memberships set role_id = acc where organisation_id = org_a and user_id in (ua, um2);
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into ms from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mm2 from public.memberships where organisation_id = org_a and user_id = um2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Function team', 'events') returning id into dep_ev;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Main kitchen', 'kitchen') returning id into dep_k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, dep_ev), (org_a, mk, loc, dep_k), (org_a, ms, loc, dep_ev), (org_a, mm2, loc2, null);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'events' from unnest(array[org_a, org_b]) o on conflict do nothing;



  ev := pg_temp.run(c_m, format('select public.ev_save_event(%L, null, %L, null, %L, %L, %L, %L, 80, null, null, null, null, %L)',
    org_a, loc, 'Zzyzx wedding', 'wedding', starts, starts + interval '8 hours',
    '{"contact_name":"Zzyzx Client","email":"zzyzx@example.test","deposit_pence":"50000"}'))::uuid;
  ev2 := pg_temp.run(c_m, format('select public.ev_save_event(%L, null, %L, null, %L, %L, %L, %L, 20, null, null, null, null, %L)',
    org_a, loc, 'Zzyzx meeting', 'meeting', starts + interval '10 days', starts + interval '10 days 8 hours', '{}'))::uuid;
  ev3 := pg_temp.run(c_o, format('select public.ev_save_event(%L, null, %L, null, %L, %L, %L, %L, 20, null, null, null, null, %L)',
    org_a, loc2, 'Zzyzx lunch', 'other', starts, starts + interval '3 hours', '{}'))::uuid;
  details := '{"legal_name":"Zzyzx Hotels Limited","address":"1 High Street\nLondon","phone":"020 7946 0100","email":"accounts@oak.example.com","company_number":"01234567",
    "vat_number":"GB 123 4567 89","payment_days":14,"payment_note":"","bank_name":"Zzyzx Hotels","sort_code":"112233","account_number":"87654321","prefix":"oak","first_number":7}';
  draft := '{"client_name":"Zzyzx Client","client_company":"","client_address":"2 Low Road\nLeeds","reference":"PO 99","supply_on":null,"due_on":null,"notes":"","credits":null,
    "lines":[{"name":"Deposit","note":"","quantity":1,"price_pence":50000,"vat_bp":2000}]}';
  final := draft || '{"lines":[{"name":"Wedding menu","note":"Three courses","quantity":80,"price_pence":4500,"vat_bp":2000},
      {"name":"House wine","note":"","quantity":10,"price_pence":2499,"vat_bp":2000},
      {"name":"Cake","note":"","quantity":1,"price_pence":9999,"vat_bp":0},
      {"name":"Room hire","note":"","quantity":1,"price_pence":30000,"vat_bp":null},
      {"name":"Midweek discount","note":"","quantity":1,"price_pence":-10000,"vat_bp":2000}]}';

  -- V1 The permission starts with Owner, Admin and General Manager, in every business
  if (select array_agg(role_key order by role_key) from public.role_template_permissions where permission_key = 'events.invoices')
       is distinct from array['admin', 'general_manager', 'owner']
     or (select array_agg(r.key order by r.key) from public.role_permissions rp join public.roles r on r.id = rp.role_id
         where rp.permission_key = 'events.invoices' and r.organisation_id = org_b) is distinct from array['admin', 'general_manager', 'owner'] then
    raise exception 'EVENTS INVOICES TEST FAILED: V1'; end if;
  npass := npass + 1;

  -- V2 Invoice details: who may save them, sensible values only, and the audit log never holds bank details
  q := format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc, details);
  foreach j in array array[c_m, c_k, c_m2, c_b] loop
    if not pg_temp.refused(j, q, '42501') then raise exception 'EVENTS INVOICES TEST FAILED: V2 %', j; end if;
  end loop;
  foreach bad in array array['{"legal_name":" "}', '{"address":""}', '{"phone":"call"}', '{"email":"nobody"}', '{"company_number":"12"}', '{"vat_number":"12345"}',
      '{"payment_days":121}', '{"payment_days":null}', '{"sort_code":"1122"}', '{"account_number":"123"}', '{"account_number":""}', '{"prefix":""}',
      '{"prefix":"TOO-LONG"}', '{"first_number":0}']::jsonb[] loop
    if not pg_temp.refused(c_a, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc, details || bad), '22023') then
      raise exception 'EVENTS INVOICES TEST FAILED: V2 bad %', bad; end if;
  end loop;
  perform pg_temp.run(c_a, q);
  if not exists (select 1 from public.ev_invoice_settings where location_id = loc and prefix = 'OAK' and vat_number = 'GB123456789' and sort_code = '11-22-33')
     or not pg_temp.refused(c_m2, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc2, details), '22023')
     or exists (select 1 from public.audit_logs where organisation_id = org_a and changes::text ~ '87654321|11-22-33')
     or not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'ev_invoice_settings' and changes ? 'bank_changed_at') then
    raise exception 'EVENTS INVOICES TEST FAILED: V2 saved'; end if;
  npass := npass + 1;

  -- V3 Drafts: who may save one, what it may hold, and a colleague's work is not overwritten
  q := format('select public.ev_save_invoice_draft(%L, %L, %L, %L, null)', org_a, ev, 'deposit', draft);
  foreach j in array array[c_m, c_k, c_m2, c_b] loop
    if not pg_temp.refused(j, q, '42501') then raise exception 'EVENTS INVOICES TEST FAILED: V3 %', j; end if;
  end loop;
  foreach bad in array array['{"lines":{}}', '{"lines":["X"]}', '{"lines":[{"name":"X","price_pence":1}]}', '{"lines":[{"name":"","quantity":1,"price_pence":1}]}',
      '{"lines":[{"name":"X","quantity":0,"price_pence":1}]}', '{"lines":[{"name":"X","quantity":1,"price_pence":1.5}]}', '{"credits":"1 or 1=1"}', '{"credits":7}',
      '{"due_on":"soon"}', '{"supply_on":"2027-02-30"}']::jsonb[]
      || jsonb_build_object('client_name', repeat('x', 121)) || jsonb_build_object('notes', repeat('x', 2001))
      || jsonb_build_object('lines', (select jsonb_agg('{"name":"X","quantity":1,"price_pence":1}'::jsonb) from generate_series(1, 61))) loop
    if not pg_temp.refused(c_a, format('select public.ev_save_invoice_draft(%L, %L, %L, %L, null)', org_a, ev, 'deposit', draft || bad), '22023') then
      raise exception 'EVENTS INVOICES TEST FAILED: V3 bad %', left(bad::text, 100); end if;
  end loop;
  if not pg_temp.refused(c_a, format('select public.ev_save_invoice_draft(%L, %L, %L, %L, null)', org_a, ev, 'bill', draft), '22023') then
    raise exception 'EVENTS INVOICES TEST FAILED: V3 kind'; end if;
  perform pg_temp.run(c_a, q);
  if not pg_temp.refused(c_o, q, 'P0001') then raise exception 'EVENTS INVOICES TEST FAILED: V3 stale'; end if;
  npass := npass + 1;

  -- V4 Nothing is issued until it is complete, and the page says what is missing
  r := pg_temp.look(c_a, org_a, ev, 'deposit', '{"supply_on":null,"due_on":null,"lines":[]}');
  s := pg_temp.look(c_a, org_a, ev, 'deposit', draft || jsonb_build_object('supply_on', today + 1, 'due_on', today - 1, 'lines', '[{"name":"X","quantity":1,"price_pence":0}]'::jsonb));
  if r -> 'missing' <> '["client", "lines"]' or s -> 'missing' <> '["total", "supply", "due"]'
     or not pg_temp.refused(c_a, format('select public.ev_issue_invoice(%L, %L, %L, %L)', org_a, ev, 'deposit', s ->> 'check'), 'P0001')
     or pg_temp.look(c_a, org_a, ev, 'credit', draft) -> 'missing' <> '["credits", "reason"]'
     or pg_temp.look(c_o, org_a, ev3, 'deposit', draft) -> 'missing' <> '["settings"]' then
    raise exception 'EVENTS INVOICES TEST FAILED: V4 % %', r -> 'missing', s -> 'missing'; end if;
  -- a rate whose lines come to less than nothing, though the total is above
  if not pg_temp.look(c_a, org_a, ev, 'deposit', draft || '{"lines":[{"name":"X","quantity":1,"price_pence":500,"vat_bp":0},{"name":"Y","quantity":1,"price_pence":-100,"vat_bp":2000}]}')
       -> 'missing' ? 'total' then raise exception 'EVENTS INVOICES TEST FAILED: V4 rate'; end if;
  npass := npass + 1;

  -- V5 A deposit invoice: the first number asked for, the VAT inside the price, the day to pay by, and one issue for one draft
  r := pg_temp.look(c_a, org_a, ev, 'deposit', draft);
  q := format('select public.ev_issue_invoice(%L, %L, %L, %L)', org_a, ev, 'deposit', r ->> 'check');
  if r -> 'missing' <> '[]' or not pg_temp.refused(c_a, format('select public.ev_issue_invoice(%L, %L, %L, null)', org_a, ev, 'deposit'), 'P0001')
     or not pg_temp.refused(c_m, q, '42501') then raise exception 'EVENTS INVOICES TEST FAILED: V5 check'; end if;
  s := pg_temp.run(c_a, q)::jsonb;
  i1 := (s ->> 'id')::uuid;
  select content into r from public.ev_invoices where id = i1;
  if s ->> 'number' <> 'OAK-0007' or r ->> 'number' <> 'OAK-0007' or r -> 'vat' <> '{"net_pence":41667,"vat_pence":8333}'
     or (r ->> 'issued_on')::date <> today or (r ->> 'supply_on')::date <> today or (r ->> 'due_on')::date <> today + 14
     or r #>> '{seller,vat_number}' <> 'GB123456789' or r #>> '{payment,bank,account_number}' <> '87654321' or r ? 'missing' or r ? 'warnings'
     or (r ->> 'demo')::boolean or exists (select 1 from public.ev_invoice_drafts where event_id = ev and kind = 'deposit')
     or not pg_temp.refused(c_a, q, 'P0001') then
    raise exception 'EVENTS INVOICES TEST FAILED: V5 %', r; end if;
  npass := npass + 1;

  -- V6 What was issued stays as it was: nobody changes or deletes it, and its booking and property cannot be deleted
  ok := pg_temp.fails(format('update public.ev_invoices set total_pence = 1 where id = %L', i1), '42501')
    and pg_temp.fails(format('update public.ev_invoices set content = ''{}'' where id = %L', i1), '42501')
    and pg_temp.fails(format('delete from public.ev_events where id = %L', ev), '23503');
  foreach j in array array['ev_invoices', 'ev_invoice_drafts', 'ev_invoice_settings', 'ev_invoice_payments'] loop
    ok := ok and not has_table_privilege('authenticated', 'public.' || j, 'insert, update, delete, truncate') and not has_table_privilege('anon', 'public.' || j, 'select');
  end loop;
  if not ok then raise exception 'EVENTS INVOICES TEST FAILED: V6'; end if;
  -- changing the details later does not change it either
  perform pg_temp.run(c_a, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc, details || '{"legal_name":"Zzyzx New Name Ltd"}'));
  if (select content #>> '{seller,name}' from public.ev_invoices where id = i1) <> 'Zzyzx Hotels Limited' then raise exception 'EVENTS INVOICES TEST FAILED: V6 name'; end if;
  npass := npass + 1;

  -- V7 The final invoice takes off the deposit with its VAT, and the booking's invoices add up to the penny
  -- lines: 20%: 360000 + 24990 - 10000 = 374990, VAT 62498.33 → 62498; 0%: 9999; exempt: 30000. Total 414989.
  r := pg_temp.look(c_a, org_a, ev, 'final', final);
  if (r ->> 'lines_total_pence')::int <> 414989 or (r ->> 'total_pence')::int <> 364989 or (r #>> '{vat,vat_pence}')::int <> 62498 - 8333
     or r #>> '{taken_off,0,number}' <> 'OAK-0007' or (r #>> '{taken_off,0,vat_pence}')::int <> 8333 or r #> '{taken_off,0}' ? 'rates'
     or r -> 'rates' <> '[{"vat_bp":2000,"net_pence":270825,"vat_pence":54165,"gross_pence":324990},{"vat_bp":0,"net_pence":9999,"vat_pence":0,"gross_pence":9999},{"vat_bp":null,"net_pence":30000,"vat_pence":0,"gross_pence":30000}]'
     or r -> 'missing' <> '[]' then raise exception 'EVENTS INVOICES TEST FAILED: V7 %', r; end if;
  -- a deposit worth more than the lines at its rate cannot simply be taken off
  if pg_temp.look(c_a, org_a, ev, 'final', draft || '{"lines":[{"name":"X","quantity":1,"price_pence":90000,"vat_bp":0}]}') -> 'missing' <> '["taken_off"]' then
    raise exception 'EVENTS INVOICES TEST FAILED: V7 rate'; end if;
  i2 := pg_temp.issue(c_a, org_a, ev, 'final', final);
  if (select number from public.ev_invoices where id = i2) <> 'OAK-0008' then raise exception 'EVENTS INVOICES TEST FAILED: V7 number'; end if;
  npass := npass + 1;

  -- V8 While the final invoice stands: nothing more is invoiced, and what it took off is not credited
  if pg_temp.look(c_a, org_a, ev, 'interim', draft) -> 'missing' <> '["final_stands"]' or pg_temp.look(c_a, org_a, ev, 'final', final) -> 'missing' <> '["final_stands"]'
     or pg_temp.look(c_a, org_a, ev, 'credit', draft || jsonb_build_object('credits', i1, 'notes', 'Wrong')) -> 'missing' <> '["final_first"]' then
    raise exception 'EVENTS INVOICES TEST FAILED: V8'; end if;
  npass := npass + 1;

  -- V9 Credit notes: part, never more than is left at a rate, in the same series, naming the original; then a new final
  bad := draft || jsonb_build_object('credits', i2, 'notes', 'Two guests fewer', 'lines', '[{"name":"Wedding menu","quantity":2,"price_pence":4500,"vat_bp":2000}]'::jsonb);
  c1 := pg_temp.issue(c_a, org_a, ev, 'credit', bad);
  select content || jsonb_build_object('n', number, 'c', credits_id, 'd', due_on) into r from public.ev_invoices where id = c1;
  if r ->> 'n' <> 'OAK-0009' or (r ->> 'c')::uuid <> i2 or r ->> 'd' is not null or r #>> '{credits,number}' <> 'OAK-0008' or (r #>> '{vat,vat_pence}')::int <> 1500
     or r -> 'payment' <> 'null' or pg_temp.owed(org_a, i2) <> 364989 - 9000 then raise exception 'EVENTS INVOICES TEST FAILED: V9 part %', r; end if;
  if pg_temp.look(c_a, org_a, ev, 'credit', bad || '{"lines":[{"name":"X","quantity":1,"price_pence":315991,"vat_bp":2000}]}') -> 'missing' <> '["over"]'
     or pg_temp.look(c_a, org_a, ev, 'credit', bad || '{"lines":[{"name":"X","quantity":1,"price_pence":1,"vat_bp":500}]}') -> 'missing' <> '["over"]'
     or pg_temp.look(c_a, org_a, ev, 'credit', bad || jsonb_build_object('credits', c1)) -> 'missing' <> '["credits"]'
     or pg_temp.look(c_a, org_a, ev2, 'credit', bad) -> 'missing' <> '["credits"]' then raise exception 'EVENTS INVOICES TEST FAILED: V9 over'; end if;
  perform pg_temp.issue(c_a, org_a, ev, 'credit', bad || '{"lines":[{"name":"Rest","quantity":1,"price_pence":315990,"vat_bp":2000},
    {"name":"Rest","quantity":1,"price_pence":9999,"vat_bp":0},{"name":"Rest","quantity":1,"price_pence":30000,"vat_bp":null}]}');
  if pg_temp.state(org_a, i2) <> 'credited' or exists (select 1 from private.ev_invoice_left(i2) where gross_pence <> 0 or vat_pence <> 0) then
    raise exception 'EVENTS INVOICES TEST FAILED: V9 full'; end if;
  -- the deposit credited in part: only the rest is taken off the new final
  perform pg_temp.issue(c_a, org_a, ev, 'credit', bad || jsonb_build_object('credits', i1, 'lines', '[{"name":"X","quantity":1,"price_pence":20000,"vat_bp":2000}]'::jsonb));
  r := pg_temp.look(c_a, org_a, ev, 'final', final);
  if (r ->> 'total_pence')::int <> 414989 - 30000 or (r #>> '{taken_off,0,vat_pence}')::int <> 8333 - 3333 then raise exception 'EVENTS INVOICES TEST FAILED: V9 rest %', r; end if;
  i3 := pg_temp.issue(c_a, org_a, ev, 'final', final);
  select sum((case when kind = 'credit' then -1 else 1 end) * total_pence), sum((case when kind = 'credit' then -1 else 1 end) * (content #>> '{vat,vat_pence}')::int),
         count(*) = max(seq) - min(seq) + 1 and min(seq) = 7
  into n, m, ok from public.ev_invoices where event_id = ev;
  if n <> 414989 or m <> 62498 or not ok then raise exception 'EVENTS INVOICES TEST FAILED: V9 adds up % %', n, m; end if;
  npass := npass + 1;

  -- V10 Payments: who, which amounts and days, more than is owed only on purpose, and never twice from two pages
  foreach j in array array[c_m, c_k, c_m2, c_b] loop
    if not pg_temp.refused(j, pg_temp.pay(org_a, i3, 100, today), '42501') then raise exception 'EVENTS INVOICES TEST FAILED: V10 %', j; end if;
  end loop;
  if not pg_temp.refused(c_a, pg_temp.pay(org_a, i3, 0, today), '22023') or not pg_temp.refused(c_a, pg_temp.pay(org_a, i3, -5, today), '22023')
     or not pg_temp.refused(c_a, pg_temp.pay(org_a, i3, 100, today + 1), '22023') or not pg_temp.refused(c_a, pg_temp.pay(org_a, i3, 100, today - 400), '22023')
     or not pg_temp.refused(c_a, pg_temp.pay(org_a, i3, 384990, today), '22023') or not pg_temp.refused(c_a, pg_temp.pay(org_a, i3, 1, today, 'true, false'), '22023')
     or not pg_temp.refused(c_a, pg_temp.pay(org_a, c1, 1, today), '22023')
     or not pg_temp.refused(c_a, replace(pg_temp.pay(org_a, i3, 100, today), '''bank''', '''shells'''), '22023') then
    raise exception 'EVENTS INVOICES TEST FAILED: V10 bad'; end if;
  q := pg_temp.pay(org_a, i3, 84989, today - 1);
  pay := pg_temp.run(c_a, q)::uuid;
  if not pg_temp.refused(c_o, q, 'P0001') or pg_temp.owed(org_a, i3) <> 300000
     or (select recorded_by from public.ev_invoice_payments where id = pay) <> ua then raise exception 'EVENTS INVOICES TEST FAILED: V10 twice'; end if;
  npass := npass + 1;

  -- V11 More than is owed, and the refund; a wrong entry is reversed with a reason and stays on record
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i3, 310000, today, 'false, true'));
  ok := pg_temp.state(org_a, i3) = 'refund' and pg_temp.owed(org_a, i3) = -10000;
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i3, 10000, today, 'true, false'));
  ok := ok and pg_temp.state(org_a, i3) = 'paid';
  if not ok or not pg_temp.refused(c_a, format('select public.ev_reverse_payment(%L, %L, %L)', org_a, pay, ' '), '22023')
     or not pg_temp.refused(c_m, format('select public.ev_reverse_payment(%L, %L, %L)', org_a, pay, 'Wrong'), '42501')
     or not pg_temp.refused(c_b, format('select public.ev_reverse_payment(%L, %L, %L)', org_b, pay, 'Wrong'), '42501') then
    raise exception 'EVENTS INVOICES TEST FAILED: V11 refund'; end if;
  perform pg_temp.run(c_a, format('select public.ev_reverse_payment(%L, %L, %L)', org_a, pay, 'Another customer'));
  if pg_temp.owed(org_a, i3) <> 84989 or not pg_temp.refused(c_a, format('select public.ev_reverse_payment(%L, %L, %L)', org_a, pay, 'Again'), 'P0001')
     or not pg_temp.fails(format('update public.ev_invoice_payments set amount_pence = 1 where id = %L', pay), '42501')
     or not exists (select 1 from public.ev_invoice_payments where id = pay and reversed_by = ua and reversed_reason = 'Another customer') then
    raise exception 'EVENTS INVOICES TEST FAILED: V11 reversed'; end if;
  npass := npass + 1;

  -- V12 A deposit invoice paid in full marks the deposit as paid on the booking; reversing it takes the mark out
  i2 := pg_temp.issue(c_a, org_a, ev2, 'deposit', draft);
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i2, 20000, today - 3));
  ok := (select deposit_paid_on from public.ev_event_details where event_id = ev2) is null;
  pay := pg_temp.run(c_a, pg_temp.pay(org_a, i2, 30000, today - 2))::uuid;
  ok := ok and (select deposit_paid_on from public.ev_event_details where event_id = ev2) = today - 2;
  perform pg_temp.run(c_a, format('select public.ev_reverse_payment(%L, %L, %L)', org_a, pay, 'Bounced'));
  if not ok or (select deposit_paid_on from public.ev_event_details where event_id = ev2) is not null then raise exception 'EVENTS INVOICES TEST FAILED: V12'; end if;
  npass := npass + 1;

  -- V13 Status by the day to pay by
  alter table public.ev_invoices disable trigger user;
  foreach j in array array['7 not_due', '6 due_soon', '0 due_soon', '-1 overdue'] loop
    update public.ev_invoices set due_on = today + split_part(j, ' ', 1)::int where id = i2;
    if pg_temp.state(org_a, i2) <> split_part(j, ' ', 2) then raise exception 'EVENTS INVOICES TEST FAILED: V13 %', j; end if;
  end loop;
  alter table public.ev_invoices enable trigger user;
  npass := npass + 1;

  -- V14 Somebody who runs events without events.invoices sees kind, number, dates and status, and no amounts anywhere
  r := pg_temp.run(c_m, format('select jsonb_agg(to_jsonb(x)) from public.ev_invoice_states(%L, %L) x', org_a, ev2))::jsonb;
  s := pg_temp.run(c_a, format('select jsonb_agg(to_jsonb(x)) from public.ev_invoice_states(%L, %L) x', org_a, ev2))::jsonb;
  if r #>> '{0,state}' <> 'overdue' or r #>> '{0,number}' is null or r #> '{0,total_pence}' <> 'null' or r #> '{0,balance_pence}' <> 'null'
     or (s #>> '{0,total_pence}')::int <> 50000 or (s #>> '{0,balance_pence}')::int <> 30000
     or pg_temp.run(c_m, 'select (select count(*) from public.ev_invoices) + (select count(*) from public.ev_invoice_payments) + (select count(*) from public.ev_invoice_drafts)
          + (select count(*) from public.ev_invoice_settings)') <> '0'
     or not pg_temp.refused(c_m, format('select count(*) from public.ev_invoice_list(%L, %L)', org_a, loc), '42501')
     or not pg_temp.refused(c_m, format('select public.ev_preview_invoice(%L, %L, %L)', org_a, ev, 'credit'), '42501') then
    raise exception 'EVENTS INVOICES TEST FAILED: V14 %', r; end if;
  npass := npass + 1;

  -- V15 events.invoices reads bookings, enquiries, proposals and contracts, and changes none of them
  perform pg_temp.run(c_m, format('select public.ev_save_seller(%L, %L, %L)', org_a, loc,
    '{"name":"The Oak","address":"1 High Street","phone":"020 7946 0100","vat_registered":true,"show_ex_vat":false}'));
  perform pg_temp.run(c_m, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev2, 'proposal', jsonb_build_object('client_name', 'Zzyzx Client', 'guests', 20,
    'valid_until', today + 5, 'payments', '[]'::jsonb, 'lines', '[{"name":"Lunch","section":"food","per_person":true,"price_pence":3000,"vat_bp":2000}]'::jsonb)));
  perform pg_temp.run(c_m, format('select public.ev_issue_document(%1$L, %2$L, %3$L, public.ev_preview_document(%1$L, %2$L, %3$L) ->> ''check'')', org_a, ev2, 'proposal'));
  if pg_temp.run(c_a, 'select (select count(*) from public.ev_events) || '' '' || (select count(*) from public.ev_documents) || '' '' || (select count(*) from public.ev_document_drafts)') <> '2 1 0'
     or pg_temp.run(c_a, format('select state from public.ev_document_states(%L, %L)', org_a, ev2)) <> 'open'
     or not pg_temp.refused(c_a, format('select public.ev_save_draft(%L, %L, %L, %L, null)', org_a, ev2, 'proposal', '{}'), '42501')
     or not pg_temp.refused(c_a, format('select public.ev_withdraw_document(%L, id) from public.ev_documents', org_a), '42501')
     or not pg_temp.refused(c_a, format('select public.ev_save_event(%L, null, %L, null, %L, %L, %L, %L, 80, null, null, null, null, %L)', org_a, loc, 'Mine', 'party', starts, starts + interval '1 hour', '{}'), '42501') then
    raise exception 'EVENTS INVOICES TEST FAILED: V15'; end if;
  npass := npass + 1;

  -- V16 Another property, another department and another business: nothing, asked for in any way
  foreach j in array array[c_k, c_m2, c_b] loop
    -- (um2 has a draft and a booking of their own at site 2)
    if pg_temp.run(j, format('select (select count(*) from public.ev_invoices) + (select count(*) from public.ev_invoice_payments) + (select count(*) from public.ev_invoice_settings)
          + (select count(*) from public.ev_documents) + (select count(*) from public.ev_invoice_drafts where event_id in (%1$L, %2$L))
          + (select count(*) from public.ev_events where id in (%1$L, %2$L))', ev, ev2)) <> '0'
       or not pg_temp.refused(j, format('select count(*) from public.ev_invoice_states(%L, %L)', org_a, ev), '42501')
       or not pg_temp.refused(j, format('select count(*) from public.ev_invoice_list(%L, %L)', org_a, loc), '42501')
       or not pg_temp.refused(j, format('select public.ev_preview_invoice(%L, %L, %L)', org_a, ev, 'credit'), '42501')
       or not pg_temp.refused(j, format('select public.ev_issue_invoice(%L, %L, %L, %L)', org_a, ev, 'credit', 'x'), '42501') then
      raise exception 'EVENTS INVOICES TEST FAILED: V16 %', j; end if;
  end loop;
  if pg_temp.run(c_o, format('select count(*) from public.ev_invoice_list(%L, %L)', org_a, loc)) <> (select count(*)::text from public.ev_invoices where location_id = loc) then
    raise exception 'EVENTS INVOICES TEST FAILED: V16 owner'; end if;
  npass := npass + 1;

  -- V17 Not VAT registered: no VAT anywhere, whatever the lines say. Two answers to "VAT registered" stop the invoice.
  perform pg_temp.run(c_m2, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc2, details || '{"vat_number":"","prefix":"ELM","first_number":1,"bank_name":"","sort_code":"","account_number":""}'));
  r := pg_temp.look(c_o, org_a, ev3, 'deposit', draft);
  if r -> 'vat' <> 'null' or r #> '{lines,0,vat_bp}' <> 'null' or r #> '{rates,0,vat_pence}' <> '0' or r #> '{seller,vat_number}' <> 'null'
     or r -> 'warnings' <> '["no_bank"]' or r -> 'missing' <> '[]' then raise exception 'EVENTS INVOICES TEST FAILED: V17 %', r; end if;
  perform pg_temp.run(c_o, format('select public.ev_save_seller(%L, %L, %L)', org_a, loc2,
    '{"name":"The Elm","address":"2 High Street","phone":"020 7946 0101","vat_registered":true,"show_ex_vat":false}'));
  if pg_temp.look(c_o, org_a, ev3, 'deposit', draft) -> 'missing' <> '["vat"]' then raise exception 'EVENTS INVOICES TEST FAILED: V17 differs'; end if;
  update public.ev_sales_settings set vat_registered = false where location_id = loc2;
  npass := npass + 1;

  -- V18 The Action Centre: an overdue invoice for people who hold events.invoices there, with no name and no amount
  q := format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.action_centre(%L) x where x.kind = ''event_invoice_overdue''', org_a);
  r := pg_temp.run(c_a, q)::jsonb;
  if jsonb_array_length(r) <> 1 or r #>> '{0,title}' <> (select number from public.ev_invoices where id = i2) or r::text ~ 'Zzyzx|50000|30000|500\.00'
     or r #>> '{0,link}' <> '/events/invoices/' || i2 or jsonb_array_length(pg_temp.run(c_o, q)::jsonb) <> 1 then raise exception 'EVENTS INVOICES TEST FAILED: V18 %', r; end if;
  foreach j in array array[c_m, c_k, c_m2] loop
    if pg_temp.run(j, q) <> '[]' then raise exception 'EVENTS INVOICES TEST FAILED: V18 seen by %', j; end if;
  end loop;
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i2, 30000, today));
  if pg_temp.run(c_a, q) <> '[]' then raise exception 'EVENTS INVOICES TEST FAILED: V18 paid'; end if;
  npass := npass + 1;

  -- V19 Downloads are recorded and allowed only to holders; names, amounts, references and reasons are not in the audit log
  q := format('select public.log_export(%L, %L, %L)', org_a, 'event_invoices', jsonb_build_object('location_id', loc, 'rows', 3, 'format', 'csv'));
  foreach j in array array[c_m, c_k, c_m2, c_b] loop
    if not pg_temp.refused(j, q, '42501') then raise exception 'EVENTS INVOICES TEST FAILED: V19 %', j; end if;
  end loop;
  perform pg_temp.run(c_a, q);
  if not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'event_invoices' and actor_id = ua)
     or not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'ev_invoices' and entity_id = i2)
     or exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type like 'ev_invoice%'
                and changes::text ~ 'Zzyzx (Client|ref)|414989|364989|84989|310000|"(total|amount)_pence"|Another customer|Low Road') then
    raise exception 'EVENTS INVOICES TEST FAILED: V19'; end if;
  npass := npass + 1;

  -- V20 Each property has its own series, with a prefix fixed once used; a booking that moved keeps its invoices where they were
  q1 := pg_temp.issue(c_o, org_a, ev3, 'deposit', draft);
  ok := (select number from public.ev_invoices where id = q1) = 'ELM-0001'
    and pg_temp.refused(c_a, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc, details || '{"prefix":"ASH"}'), 'P0001')
    and pg_temp.refused(c_a, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc, details || '{"first_number":1}'), 'P0001');
  update public.ev_events set location_id = loc where id = ev3;
  r := pg_temp.look(c_o, org_a, ev3, 'final', final);
  ok := ok and r -> 'missing' ? 'moved'
    -- somebody at the new property sees that there is an invoice, and not its amount
    and pg_temp.run(c_a, format('select state || coalesce(total_pence::text, '''') from public.ev_invoice_states(%L, %L)', org_a, ev3)) = 'not_due'
    and pg_temp.refused(c_a, pg_temp.pay(org_a, q1, 1, today), '42501');
  -- its credit note belongs to the first property's series
  c1 := pg_temp.issue(c_o, org_a, ev3, 'credit', draft || jsonb_build_object('credits', q1, 'notes', 'Moved', 'lines', '[{"name":"X","quantity":1,"price_pence":50000,"vat_bp":null}]'::jsonb));
  if not ok or (select number from public.ev_invoices where id = c1) <> 'ELM-0002' or pg_temp.look(c_o, org_a, ev3, 'final', final) -> 'missing' <> '[]' then
    raise exception 'EVENTS INVOICES TEST FAILED: V20 %', r -> 'missing'; end if;
  npass := npass + 1;

  -- V21 A deposit marked as paid by hand, with no invoice, is pointed out; a demonstration says so on the invoice for good
  update public.ev_event_details set deposit_paid_on = today where event_id = ev3;
  update public.organisations set is_demo = true where id = org_a;
  r := pg_temp.look(c_o, org_a, ev3, 'final', final);
  update public.organisations set is_demo = false where id = org_a;
  if r -> 'warnings' <> '["deposit_not_invoiced"]' or not (r ->> 'demo')::boolean then raise exception 'EVENTS INVOICES TEST FAILED: V21 %', r -> 'warnings'; end if;
  npass := npass + 1;

  -- V23 A paid final invoice credited in full no longer stands, though its money is still to refund; moving the money settles both
  pg_new := 'select public.ev_save_event(%L, null, %L, null, %L, ''other'', %L, %L, 20, null, null, null, null, ''{}'')';
  e1 := pg_temp.run(c_m, format(pg_new, org_a, loc, 'Paid twice', starts, starts + interval '3 hours'))::uuid;
  i1 := pg_temp.issue(c_a, org_a, e1, 'final', draft);
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i1, 50000, today));
  perform pg_temp.issue(c_a, org_a, e1, 'credit', draft || jsonb_build_object('credits', i1, 'notes', 'Wrong date'));
  if pg_temp.run(c_a, format('select state || stands from public.ev_invoice_states(%L, %L) where kind = ''final''', org_a, e1)) <> 'refundfalse' then
    raise exception 'EVENTS INVOICES TEST FAILED: V23 stands'; end if;
  i2 := pg_temp.issue(c_a, org_a, e1, 'final', draft || '{"lines":[{"name":"Lunch","quantity":1,"price_pence":40000,"vat_bp":2000}]}');
  perform pg_temp.run(c_a, replace(pg_temp.pay(org_a, i1, 40000, today, 'true, false'), '''bank''', '''moved'''));
  perform pg_temp.run(c_a, replace(pg_temp.pay(org_a, i2, 40000, today), '''bank''', '''moved'''));
  if pg_temp.owed(org_a, i1) <> -10000 or pg_temp.state(org_a, i2) <> 'paid'
     or pg_temp.run(c_a, format('select stands from public.ev_invoice_states(%L, %L) where invoice_id = %L', org_a, e1, i2)) <> 'true' then
    raise exception 'EVENTS INVOICES TEST FAILED: V23 moved'; end if;
  npass := npass + 1;

  -- V24 A credit note has the VAT of the invoice it corrects, whatever the business is registered for today
  e1 := pg_temp.run(c_m, format(pg_new, org_a, loc, 'Registered', starts, starts + interval '3 hours'))::uuid;
  i1 := pg_temp.issue(c_a, org_a, e1, 'deposit', draft);
  perform pg_temp.run(c_a, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc, details || '{"vat_number":""}'));
  update public.ev_sales_settings set vat_registered = false where location_id = loc;
  if pg_temp.look(c_a, org_a, e1, 'final', final) -> 'missing' <> '["taken_off"]' then raise exception 'EVENTS INVOICES TEST FAILED: V24 final'; end if;
  r := pg_temp.look(c_a, org_a, e1, 'credit', draft || jsonb_build_object('credits', i1, 'notes', 'Cancelled'));
  if r -> 'missing' <> '[]' or r #>> '{vat,vat_pence}' <> '8333' or r #>> '{seller,vat_number}' <> 'GB123456789' then raise exception 'EVENTS INVOICES TEST FAILED: V24 left %', r; end if;
  perform pg_temp.issue(c_a, org_a, e1, 'credit', draft || jsonb_build_object('credits', i1, 'notes', 'Cancelled'));
  -- and the other way round
  i1 := pg_temp.issue(c_a, org_a, e1, 'deposit', draft);
  perform pg_temp.look(c_a, org_a, e1, 'interim', draft || '{"lines":[{"name":"X","quantity":1,"price_pence":100,"vat_bp":-1}]}');
  perform pg_temp.run(c_a, format('select public.ev_save_invoice_settings(%L, %L, %L)', org_a, loc, details));
  update public.ev_sales_settings set vat_registered = true where location_id = loc;
  r := pg_temp.look(c_a, org_a, e1, 'credit', draft || jsonb_build_object('credits', i1, 'notes', 'Cancelled'));
  if r -> 'missing' <> '[]' or r -> 'vat' <> 'null' or r #>> '{seller,vat_number}' is not null then raise exception 'EVENTS INVOICES TEST FAILED: V24 joined %', r; end if;
  npass := npass + 1;

  -- V25 A rate nobody chose stops the invoice once the business is VAT registered
  r := pg_temp.run(c_a, format('select public.ev_preview_invoice(%L, %L, ''interim'')', org_a, e1))::jsonb;
  if r -> 'missing' <> '["rate"]' or r #> '{lines,0,vat_bp}' <> 'null'
     or not pg_temp.refused(c_a, format('select public.ev_save_invoice_draft(%L, %L, ''interim'', %L, null)', org_a, e1, draft || '{"lines":[{"name":"X","quantity":1,"price_pence":1,"vat_bp":-2}]}'), '22023') then
    raise exception 'EVENTS INVOICES TEST FAILED: V25 %', r; end if;
  npass := npass + 1;

  -- V26 A page left open does not bring back a draft that was issued or thrown away; a second deposit is pointed out
  r := pg_temp.look(c_a, org_a, e1, 'deposit', draft);
  if r -> 'warnings' <> '["another_deposit"]' then raise exception 'EVENTS INVOICES TEST FAILED: V26 warning %', r -> 'warnings'; end if;
  q := format('select public.ev_discard_invoice_draft(%L, %L, ''deposit'')', org_a, e1);
  foreach j in array array[c_m, c_k, c_m2, c_b] loop
    if not pg_temp.refused(j, q, '42501') then raise exception 'EVENTS INVOICES TEST FAILED: V26 %', j; end if;
  end loop;
  select format('select public.ev_save_invoice_draft(%L, %L, ''deposit'', %L, %L)', org_a, e1, draft, d.updated_at) into f from public.ev_invoice_drafts d where d.event_id = e1 and d.kind = 'deposit';
  perform pg_temp.run(c_a, q);
  if exists (select 1 from public.ev_invoice_drafts where event_id = e1 and kind = 'deposit') or not pg_temp.refused(c_a, f, 'P0001')
     or not pg_temp.refused(c_o, f, 'P0001') then raise exception 'EVENTS INVOICES TEST FAILED: V26'; end if;
  npass := npass + 1;

  -- V27 "Deposit paid" on the booking follows the deposit invoice, and leaves a day typed by hand alone
  e1 := pg_temp.run(c_m, format(pg_new, org_a, loc, 'Two parts', starts, starts + interval '3 hours'))::uuid;
  i1 := pg_temp.issue(c_a, org_a, e1, 'deposit', draft);
  pay := pg_temp.run(c_a, pg_temp.pay(org_a, i1, 20000, today - 3))::uuid;
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i1, 30000, today - 2));
  ok := (select deposit_paid_on from public.ev_event_details where event_id = e1) = today - 2;
  perform pg_temp.run(c_a, format('select public.ev_reverse_payment(%L, %L, %L)', org_a, pay, 'Bounced'));
  ok := ok and (select deposit_paid_on from public.ev_event_details where event_id = e1) is null;
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i1, 20000, today));
  ok := ok and (select deposit_paid_on from public.ev_event_details where event_id = e1) = today;
  perform pg_temp.run(c_a, pg_temp.pay(org_a, i1, 50000, today, 'true, false'));
  ok := ok and (select deposit_paid_on from public.ev_event_details where event_id = e1) is null;
  update public.ev_event_details set deposit_paid_on = today - 9 where event_id = e1;
  pay := pg_temp.run(c_a, pg_temp.pay(org_a, i1, 50000, today - 1))::uuid;
  perform pg_temp.run(c_a, format('select public.ev_reverse_payment(%L, %L, %L)', org_a, pay, 'Bounced'));
  if not ok or (select deposit_paid_on from public.ev_event_details where event_id = e1) is distinct from today - 9 then raise exception 'EVENTS INVOICES TEST FAILED: V27'; end if;
  npass := npass + 1;

  -- V28 No amount below zero: pennies of VAT rounded on earlier invoices never leave a rate, or a credit note, at less than nothing
  e1 := pg_temp.run(c_m, format(pg_new, org_a, loc, 'Pennies', starts, starts + interval '3 hours'))::uuid;
  bad := draft || '{"lines":[{"name":"X","quantity":1,"price_pence":10005,"vat_bp":2000}]}';
  i1 := pg_temp.issue(c_a, org_a, e1, 'deposit', bad);
  perform pg_temp.issue(c_a, org_a, e1, 'interim', bad);
  if pg_temp.look(c_a, org_a, e1, 'final', draft || '{"lines":[{"name":"X","quantity":2,"price_pence":10005,"vat_bp":2000}]}') -> 'missing' <> '["covered"]' then
    raise exception 'EVENTS INVOICES TEST FAILED: V28 covered'; end if;
  r := pg_temp.look(c_a, org_a, e1, 'final', draft || '{"lines":[{"name":"X","quantity":2,"price_pence":10005,"vat_bp":2000},{"name":"Y","quantity":1,"price_pence":5000,"vat_bp":0}]}');
  if r -> 'missing' <> '[]' or r -> 'rates' <> '[{"vat_bp":0,"net_pence":5000,"vat_pence":0,"gross_pence":5000}]' or r #>> '{vat,vat_pence}' <> '0' then
    raise exception 'EVENTS INVOICES TEST FAILED: V28 %', r; end if;
  -- 10005 at 20% is 1668 of VAT; eight credit notes of 3p round up to 1p of VAT each, and 9973 more to 1662
  for n in 1..8 loop
    perform pg_temp.issue(c_a, org_a, e1, 'credit', draft || jsonb_build_object('credits', i1, 'notes', 'R', 'lines', '[{"name":"X","quantity":1,"price_pence":3,"vat_bp":2000}]'::jsonb));
  end loop;
  perform pg_temp.issue(c_a, org_a, e1, 'credit', draft || jsonb_build_object('credits', i1, 'notes', 'R', 'lines', '[{"name":"X","quantity":1,"price_pence":9973,"vat_bp":2000}]'::jsonb));
  if (select vat_pence <> 0 or gross_pence <> 8 from private.ev_invoice_left(i1)) then raise exception 'EVENTS INVOICES TEST FAILED: V28 credits %', (select to_jsonb(x) from private.ev_invoice_left(i1) x); end if;
  npass := npass + 1;

  -- V29 The VAT date is pointed out when the event was more than 14 days ago and none was given
  update public.ev_events set starts_at = now() - interval '16 days', ends_at = now() - interval '15 days' where id = e1;
  bad := draft || '{"lines":[{"name":"Y","quantity":1,"price_pence":50000,"vat_bp":2000}]}';
  if pg_temp.look(c_a, org_a, e1, 'final', bad) -> 'warnings' <> '["late_supply"]'
     or pg_temp.look(c_a, org_a, e1, 'final', bad || jsonb_build_object('supply_on', today - 15)) -> 'warnings' <> '[]' then raise exception 'EVENTS INVOICES TEST FAILED: V29'; end if;
  npass := npass + 1;

  -- V22 Retention: old drafts go, issued invoices and payments stay
  select count(*) into n from public.ev_invoices where organisation_id = org_a;
  update public.ev_events set starts_at = now() - interval '13 months', ends_at = now() - interval '13 months' + interval '8 hours' where organisation_id = org_a;
  perform private.ev_documents_purge();
  ok := exists (select 1 from public.ev_invoice_drafts where organisation_id = org_a);
  update public.ev_invoice_drafts set updated_at = now() - interval '2 months' where organisation_id = org_a;
  perform private.ev_documents_purge();
  if not ok or exists (select 1 from public.ev_invoice_drafts where organisation_id = org_a) or (select count(*) from public.ev_invoices where organisation_id = org_a) <> n
     or not exists (select 1 from public.ev_invoice_payments where organisation_id = org_a) then raise exception 'EVENTS INVOICES TEST FAILED: V22'; end if;
  npass := npass + 1;

  raise exception 'EVENTS INVOICES TESTS PASSED (%/29)', npass;
end;
$t$;
