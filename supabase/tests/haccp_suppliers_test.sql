-- Taventra Hub · HACCP plans and supplier approval (10/12/2026). One shared supplier list in the
-- core platform (moved from Stock), Food safety supplier approval and documents, the delivery
-- link with its "not approved" warning, HACCP plans with immutable published versions, the
-- Action Centre items and the AI Core events. Self-rolling-back.
-- success → "HACCP SUPPLIERS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner of A; um: manager at A; us: team member at A; ub: owner of B
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; mm uuid; ms uuid;
  sup uuid; item uuid; sup2 uuid; dlv uuid; doc uuid; res jsonb; msg text;
  fridge uuid; plan uuid; v1 uuid; v2 uuid; v3 uuid; draft jsonb; ccp uuid; m_ccp uuid; m_exp int; m_oor int;
  loc2 uuid; role_none uuid; role_team uuid;
  n int; ok boolean; npass int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hs-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HS Org A', 'hs-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('HS Org B', 'hs-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only); switch on Stock and Food safety
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o, unnest(array['stock', 'food_safety', 'reporting']) k
  on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, ms, loc);

  -- S1 One supplier list: a manager saves a supplier (with an address); another organisation sees nothing
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  sup := public.st_save_supplier(org_a, null, 'Fresh Co', 'Sam', '01234 567890', 'orders@fresh.example',
                                 'ACC1', 'Mon, Thu', null, '1 High Street, Leeds LS1 1AA');
  select count(*) into n from public.suppliers where organisation_id = org_a and address like '1 High Street%';
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S1 supplier with address not saved'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.suppliers where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'HACCP SUPPLIERS TEST FAILED: S1 other organisation sees suppliers'; end if;
  npass := npass + 1;

  -- S2 Anon has no rights on the supplier list
  if has_table_privilege('anon', 'public.suppliers', 'select')
     or has_table_privilege('anon', 'public.suppliers', 'insert') then
    raise exception 'HACCP SUPPLIERS TEST FAILED: S2 anon has rights on suppliers';
  end if;
  if has_table_privilege('authenticated', 'public.suppliers', 'insert')
     or has_table_privilege('authenticated', 'public.suppliers', 'update') then
    raise exception 'HACCP SUPPLIERS TEST FAILED: S2 signed-in users can write suppliers directly';
  end if;
  npass := npass + 1;

  -- S3 With only Food safety on, a food-safety team member reads the list and a food-safety
  -- manager can save suppliers; with neither module on, nobody reads it
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'stock';
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.suppliers where organisation_id = org_a;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S3 food safety member cannot read suppliers (%)', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.st_save_supplier(org_a, null, 'Dry Goods Ltd', null, null, null, null, null, null, null);
  reset role;
  ok := false;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  begin perform public.st_save_supplier(org_a, null, 'Sneaky Ltd', null, null, null, null, null, null, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: S3 team member saved a supplier'; end if;
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'food_safety';
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.suppliers where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'HACCP SUPPLIERS TEST FAILED: S3 suppliers readable with both modules off'; end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'stock'), (org_a, 'food_safety') on conflict do nothing;
  npass := npass + 1;

  -- S4 Stock still works on the moved list: items and stock deliveries point at public.suppliers
  select count(*) into n from pg_constraint
  where contype = 'f' and confrelid = 'public.suppliers'::regclass
    and conrelid in ('public.st_items'::regclass, 'public.st_movements'::regclass);
  if n <> 2 then raise exception 'HACCP SUPPLIERS TEST FAILED: S4 stock links do not point at suppliers (%)', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  item := public.st_save_item(org_a, null, loc, 'Whole milk', 'food', 'litre', null, sup, null, 95, 12, 4, 10);
  perform public.st_book_delivery(org_a, loc, sup, 'INV-1',
    jsonb_build_array(jsonb_build_object('item_id', item, 'quantity', 6)), gen_random_uuid(), null);
  select count(*) into n from public.st_movements where organisation_id = org_a and supplier_id = sup and kind = 'delivery';
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S4 stock delivery against a moved supplier failed'; end if;
  npass := npass + 1;

  -- S5 Supplier approval needs food_safety.manage: a team member is refused, a manager records it
  ok := false;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  begin perform public.fs_set_supplier_status(org_a, sup, 'approved', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: S5 team member set a supplier status'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.fs_set_supplier_status(org_a, sup, 'conditional', '{}'::jsonb);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HACCP SUPPLIERS TEST FAILED: S5 conditional without a condition accepted'; end if;
  perform public.fs_set_supplier_status(org_a, sup, 'approved',
    jsonb_build_object('la_registered', true, 'hygiene_rating', '5', 'rating_checked_on', current_date,
                       'products', 'Dairy'));
  select count(*) into n from public.fs_supplier_current
  where supplier_id = sup and status = 'approved' and review_due_on = (current_date + interval '12 months')::date;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S5 approval or review date not recorded'; end if;
  npass := npass + 1;

  -- S6 The status history is append-only
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin update public.fs_supplier_statuses set status = 'suspended' where supplier_id = sup;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HACCP SUPPLIERS TEST FAILED: S6 status history updated'; end if;
  ok := false;
  begin delete from public.fs_supplier_statuses where supplier_id = sup;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: S6 status history deleted'; end if;
  npass := npass + 1;

  -- S7 A delivery from a suspended supplier needs a reason; it is recorded with the status and an event
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.fs_set_supplier_status(org_a, sup, 'suspended', jsonb_build_object('reason', 'Failed audit'));
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  msg := null;
  begin
    insert into public.fs_deliveries (organisation_id, location_id, supplier_name, supplier_id, packaging_ok, dates_ok, outcome)
    values (org_a, loc, 'x', sup, true, true, 'accepted');
  exception when sqlstate 'P0001' then msg := sqlerrm; end;
  if msg is distinct from 'unapproved_reason_required' then
    reset role; raise exception 'HACCP SUPPLIERS TEST FAILED: S7 delivery without a reason (%)', msg;
  end if;
  insert into public.fs_deliveries (organisation_id, location_id, supplier_name, supplier_id, unapproved_reason,
                                    packaging_ok, dates_ok, outcome)
  values (org_a, loc, 'x', sup, 'Only supplier open today', true, true, 'accepted') returning id into dlv;
  reset role;
  select count(*) into n from public.fs_deliveries
  where id = dlv and supplier_status_at_delivery = 'suspended' and supplier_name = 'Fresh Co';
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S7 status at delivery or name not recorded'; end if;
  select count(*) into n from public.business_events
  where organisation_id = org_a and kind = 'delivery.unapproved_supplier' and entity_id = dlv
    and payload->>'status' = 'suspended';
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S7 unapproved delivery event (%)', n; end if;
  select count(*) into n from public.business_events
  where organisation_id = org_a and kind = 'supplier.status_changed' and entity_id = sup;
  if n <> 2 then raise exception 'HACCP SUPPLIERS TEST FAILED: S7 status change events (%)', n; end if;
  -- the team member can read the delivery event at their property
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.business_events where kind = 'delivery.unapproved_supplier' and entity_id = dlv;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S7 event not readable by the recorder'; end if;
  npass := npass + 1;

  -- S8 Supplier documents: staff see the details (for the expiry warning); only food_safety.manage sees the files
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  doc := public.fs_add_supplier_document(org_a, sup, 'certificate', 'BRC certificate',
    org_a || '/' || sup || '/' || gen_random_uuid() || '.pdf', current_date + 200);
  reset role;
  insert into storage.objects (bucket_id, name, owner)
  select 'supplier-docs', path, um from public.fs_supplier_documents where id = doc;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'supplier-docs';
  if n <> 0 then reset role; raise exception 'HACCP SUPPLIERS TEST FAILED: S8 team member sees supplier documents'; end if;
  select count(*) into n from public.fs_supplier_documents;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S8 team member cannot see document details for the expiry warning'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from storage.objects where bucket_id = 'supplier-docs';
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S8 manager cannot see the document'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.fs_add_supplier_document(org_a, sup, 'other', 'Guess', org_b || '/' || sup || '/x.pdf', null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: S8 document path outside the organisation accepted'; end if;
  -- The file itself: a manager uploads into that supplier's folder and nowhere else; staff and
  -- another organisation cannot
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('supplier-docs', org_a || '/' || sup || '/' || gen_random_uuid() || '.pdf', um) returning 1 into n;
  exception when insufficient_privilege then n := 0; end;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S8 a manager cannot upload a supplier document'; end if;
  for msg, res in select * from (values
      (c_m, to_jsonb(org_a || '/' || gen_random_uuid() || '/x.pdf')), (c_m, to_jsonb(org_b || '/' || sup || '/x.pdf')),
      (c_m, to_jsonb(org_a || '/x.pdf')), (c_s, to_jsonb(org_a || '/' || sup || '/x.pdf')),
      (c_b, to_jsonb(org_a || '/' || sup || '/x.pdf')), (c_b, to_jsonb(org_b || '/' || sup || '/x.pdf'))) x loop
    perform set_config('request.jwt.claims', msg, true);
    set local role authenticated;
    ok := false;
    begin
      insert into storage.objects (bucket_id, name) values ('supplier-docs', res #>> '{}');
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: S8 a file was stored where it should not be'; end if;
  end loop;
  -- Where the property has a kitchen, only the kitchen and people who cover every property upload
  begin
    insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen');
    insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into item;
    update public.memberships set role_id = (select id from public.roles where organisation_id = org_a and key = 'department_manager') where id = mm;
    update public.employee_assignments set department_id = item where membership_id = mm;
    perform set_config('request.jwt.claims', c_m, true);
    set local role authenticated;
    ok := false;
    begin
      insert into storage.objects (bucket_id, name) values ('supplier-docs', org_a || '/' || sup || '/bar.pdf');
    exception when insufficient_privilege then ok := true; end;
    if ok then raise exception using errcode = 'P0099', message = 'undo'; end if;
    raise exception 'HACCP SUPPLIERS TEST FAILED: S8 a bar manager uploaded a supplier document';
  exception when sqlstate 'P0099' then reset role; end;
  npass := npass + 1;

  -- S9 No duplicate supplier names; old deliveries typed by name link to the single match
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.st_save_supplier(org_a, null, ' fresh co ', null, null, null, null, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HACCP SUPPLIERS TEST FAILED: S9 duplicate supplier name saved'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.fs_deliveries (organisation_id, location_id, supplier_name, packaging_ok, dates_ok, outcome)
  values (org_a, loc, 'FRESH CO', true, true, 'accepted'), (org_a, loc, 'New Farm', true, true, 'accepted'),
         (org_a, loc, 'new farm ', true, true, 'accepted');
  reset role;
  perform private.fs_link_delivery_suppliers(org_a);
  select count(*) into n from public.fs_deliveries where organisation_id = org_a and supplier_name = 'FRESH CO' and supplier_id = sup;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S9 delivery not linked to its supplier'; end if;
  select count(*) into n from public.suppliers where organisation_id = org_a and lower(name) = 'new farm';
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S9 new suppliers from deliveries (%)', n; end if;
  select count(*) into n from public.fs_deliveries d join public.suppliers s on s.id = d.supplier_id
  where d.organisation_id = org_a and lower(btrim(d.supplier_name)) = 'new farm';
  if n <> 2 then raise exception 'HACCP SUPPLIERS TEST FAILED: S9 deliveries not linked to the new supplier'; end if;
  npass := npass + 1;

  -- S10 Signed-in users cannot write business events directly
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin insert into public.business_events (organisation_id, kind, entity_type) values (org_a, 'supplier.status_changed', 'supplier');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: S10 direct event insert allowed'; end if;
  npass := npass + 1;

  -- S11 Retention: documents go only when old enough and expired over 12 months ago (or no expiry)
  update public.organisations set food_safety_retention_months = 12 where id = org_a;
  insert into public.fs_supplier_documents (organisation_id, supplier_id, doc_type, title, path, expires_on, uploaded_at)
  values (org_a, sup, 'certificate', 'Expired 6 months', org_a || '/' || sup || '/' || gen_random_uuid() || '.pdf',
          current_date - 180, now() - interval '30 months'),
         (org_a, sup, 'certificate', 'Expired 18 months', org_a || '/' || sup || '/' || gen_random_uuid() || '.pdf',
          current_date - 540, now() - interval '30 months'),
         (org_a, sup, 'other', 'No expiry', org_a || '/' || sup || '/' || gen_random_uuid() || '.pdf',
          null, now() - interval '30 months');
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  res := public.fs_purge_expired(org_a, true);
  if (res->>'supplier_documents')::int <> 2 then
    reset role; raise exception 'HACCP SUPPLIERS TEST FAILED: S11 dry run counts % documents', res->>'supplier_documents';
  end if;
  res := public.fs_purge_expired(org_a, false);
  reset role;
  select count(*) into n from public.fs_supplier_documents where organisation_id = org_a;
  if n <> 2 or jsonb_array_length(res->'document_paths') <> 2 then
    raise exception 'HACCP SUPPLIERS TEST FAILED: S11 documents left % (paths %)', n, res->'document_paths';
  end if;
  select count(*) into n from public.fs_supplier_documents where organisation_id = org_a and title = 'Expired 6 months';
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: S11 recently expired document purged'; end if;
  npass := npass + 1;

  -- HACCP fixture: a fridge at the property and a one-step draft with a CCP linked to it and to deliveries
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c)
  values (org_a, loc, 'Walk-in fridge', 'fridge', 8) returning id into fridge;
  draft := jsonb_build_object('scope', 'Kitchen and bar', 'guide', 'sfbb',
    'prerequisites', jsonb_build_object('cleaning', true, 'training', true, 'pest_control', 'Monthly contract', 'equipment', true),
    'steps', jsonb_build_array(
      jsonb_build_object('name', 'Delivery', 'description', 'Goods in', 'hazards', jsonb_build_array(
        jsonb_build_object('type', 'physical', 'description', 'Damaged packs', 'control', 'Check on arrival')), 'ccp', null),
      jsonb_build_object('name', 'Chilled storage', 'description', 'Fridges', 'hazards', jsonb_build_array(
        jsonb_build_object('type', 'microbiological', 'description', 'Bacteria grow', 'control', 'Keep cold')),
        'ccp', jsonb_build_object('critical_limit', '8 °C or below', 'limit_value', 8, 'limit_unit', '°C',
          'monitoring', 'Probe check', 'frequency', 'Twice daily', 'responsible', 'Chef on duty',
          'corrective_action', 'Move food and assess', 'verification', 'Weekly review',
          'links', jsonb_build_array(jsonb_build_object('type', 'equipment', 'id', fridge),
                                     jsonb_build_object('type', 'deliveries', 'id', null))))));
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  v1 := public.fs_haccp_start(org_a, loc, 'england', draft);
  select plan_id into plan from public.fs_haccp_versions where id = v1;
  reset role;

  -- H1 Another organisation reads nothing
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.fs_haccp_plans where organisation_id = org_a)
       + (select count(*) from public.fs_haccp_versions where organisation_id = org_a)
       + (select count(*) from public.fs_haccp_steps where organisation_id = org_a)
       + (select count(*) from public.fs_haccp_ccps where organisation_id = org_a) into n;
  reset role;
  if n <> 0 then raise exception 'HACCP SUPPLIERS TEST FAILED: H1 other organisation reads HACCP plans (%)', n; end if;
  npass := npass + 1;

  -- H2 Anon has nothing; signed-in users cannot write the tables directly
  if exists (select 1 from unnest(array['fs_haccp_plans', 'fs_haccp_versions', 'fs_haccp_steps', 'fs_haccp_hazards',
                                        'fs_haccp_ccps', 'fs_haccp_ccp_links', 'fs_haccp_changes']) t
             where has_table_privilege('anon', 'public.' || t, 'select')
                or has_table_privilege('authenticated', 'public.' || t, 'insert')
                or has_table_privilege('authenticated', 'public.' || t, 'update')
                or has_table_privilege('authenticated', 'public.' || t, 'delete')) then
    raise exception 'HACCP SUPPLIERS TEST FAILED: H2 HACCP tables have direct rights';
  end if;
  npass := npass + 1;

  -- H3 A record-only member reads the plan but cannot change it
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.fs_haccp_steps where version_id = v1;
  ok := false;
  begin perform public.fs_haccp_save_draft(org_a, v1, draft, (select saved_at from public.fs_haccp_versions where id = v1));
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 2 or not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: H3 team member read % steps, refused %', n, ok; end if;
  npass := npass + 1;

  -- H4 A published version cannot be saved into
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.fs_haccp_publish(org_a, v1, null, (select saved_at from public.fs_haccp_versions where id = v1));
  msg := null;
  begin perform public.fs_haccp_save_draft(org_a, v1, draft, (select saved_at from public.fs_haccp_versions where id = v1));
  exception when sqlstate 'P0001' then msg := sqlerrm; end;
  reset role;
  if msg is distinct from 'version_not_draft' then raise exception 'HACCP SUPPLIERS TEST FAILED: H4 saved into a published version (%)', msg; end if;
  npass := npass + 1;

  -- H5 Publishing twice is refused
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  msg := null;
  begin perform public.fs_haccp_publish(org_a, v1, null, (select saved_at from public.fs_haccp_versions where id = v1));
  exception when sqlstate 'P0001' then msg := sqlerrm; end;
  reset role;
  if msg is distinct from 'version_not_draft' then raise exception 'HACCP SUPPLIERS TEST FAILED: H5 published twice (%)', msg; end if;
  npass := npass + 1;

  -- H6 Publishing v2 supersedes v1, whose steps stay as they were
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  v2 := public.fs_haccp_new_draft(org_a, plan);
  draft := jsonb_set(draft, '{steps,1,name}', '"Cold storage"');
  perform public.fs_haccp_save_draft(org_a, v2, draft, (select saved_at from public.fs_haccp_versions where id = v2));
  perform public.fs_haccp_publish(org_a, v2, current_date + 180, (select saved_at from public.fs_haccp_versions where id = v2));
  reset role;
  select count(*) into n from public.fs_haccp_versions where id = v1 and status = 'superseded';
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: H6 v1 not superseded'; end if;
  select count(*) into n from public.fs_haccp_steps where version_id = v1 and name = 'Chilled storage';
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: H6 v1 steps changed'; end if;
  select count(*) into n from public.fs_haccp_versions
  where id = v2 and status = 'published' and version_no = 2 and review_due_on = current_date + 180;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: H6 v2 not published with its review date'; end if;
  npass := npass + 1;

  -- H7 A published step cannot be changed, even by definer code
  ok := false;
  begin update public.fs_haccp_steps set name = 'Changed' where version_id = v2;
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: H7 published step updated'; end if;
  ok := false;
  begin delete from public.fs_haccp_hazards where version_id = v1;
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'HACCP SUPPLIERS TEST FAILED: H7 superseded hazard deleted'; end if;
  npass := npass + 1;

  -- H8 One haccp.version_published event per publish
  select count(*) into n from public.business_events
  where organisation_id = org_a and kind = 'haccp.version_published' and payload->>'plan_id' = plan::text;
  if n <> 2 then raise exception 'HACCP SUPPLIERS TEST FAILED: H8 % publish events', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.fs_haccp_record_change(org_a, plan, 'dish', 'New fish dish');
  select count(*) into n from public.business_events where kind = 'haccp.review_triggered' and payload->>'plan_id' = plan::text;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: H8 review event not readable (%)', n; end if;
  npass := npass + 1;

  -- H9 Monitoring for a CCP linked to an archived fridge returns expected 0 without an error
  update public.fs_equipment set archived_at = now() - interval '40 days' where id = fridge;
  select c.id into ccp from public.fs_haccp_ccps c where c.version_id = v2;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select m.ccp_id, m.expected, m.out_of_range into m_ccp, m_exp, m_oor
  from public.fs_haccp_ccp_monitoring(org_a, v2, current_date - 30, current_date) m where m.ccp_id = ccp;
  reset role;
  if m_ccp is null or m_exp <> 0 or m_oor <> 0 then
    raise exception 'HACCP SUPPLIERS TEST FAILED: H9 monitoring row % expected %', m_ccp, m_exp;
  end if;
  npass := npass + 1;

  -- H10 Only one draft per plan: asking again returns the same draft
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  v3 := public.fs_haccp_new_draft(org_a, plan);
  if public.fs_haccp_new_draft(org_a, plan) <> v3 then reset role; raise exception 'HACCP SUPPLIERS TEST FAILED: H10 second draft'; end if;
  select count(*) into n from public.fs_haccp_versions where plan_id = plan and status = 'draft';
  select count(*) into n from public.fs_haccp_steps where version_id = v3 and name = 'Cold storage' having count(*) = 1 and n = 1;
  reset role;
  if n is distinct from 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: H10 draft count or copy wrong'; end if;
  npass := npass + 1;

  -- A1 A property with Food safety and no published plan shows to managers, not to staff without
  -- food safety permissions
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mm, loc2), (org_a, ms, loc2);
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['haccp_no_plan']) a
  where a.kind = 'haccp_no_plan' and a.location_id = loc2 and a.link = '/food-safety/haccp?location=' || loc2;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: A1 manager does not see the missing plan (%)', n; end if;
  -- nor to a team member who only records checks: they cannot start a plan
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['haccp_no_plan']) a where a.kind = 'haccp_no_plan';
  reset role;
  if n <> 0 then raise exception 'HACCP SUPPLIERS TEST FAILED: A1 shown to a team member who cannot start a plan'; end if;
  select role_id into role_team from public.memberships where id = ms;
  insert into public.roles (organisation_id, key, name) values (org_a, 'none_' || sfx, 'No permissions') returning id into role_none;
  update public.memberships set role_id = role_none where id = ms;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['haccp_no_plan']) a where a.kind = 'haccp_no_plan';
  reset role;
  update public.memberships set role_id = role_team where id = ms;
  if n <> 0 then raise exception 'HACCP SUPPLIERS TEST FAILED: A1 staff without food safety permissions see it'; end if;
  npass := npass + 1;

  -- A2 A supplier document expiring in 10 days is an action for managers
  insert into public.fs_supplier_documents (organisation_id, supplier_id, doc_type, title, path, expires_on)
  values (org_a, sup, 'insurance', 'Public liability', org_a || '/' || sup || '/' || gen_random_uuid() || '.pdf',
          current_date + 10);
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['supplier_document_expiring']) a
  where a.kind = 'supplier_document_expiring' and a.title = 'Fresh Co' and a.detail = 'Public liability' and a.severity = 2;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: A2 expiring document not listed (%)', n; end if;
  npass := npass + 1;

  -- A3 The expiry sweep emits one event per document, however often it runs
  perform private.fs_supplier_doc_sweep();
  perform private.fs_supplier_doc_sweep();
  select count(*) into n from public.business_events
  where organisation_id = org_a and kind = 'supplier.document_expiring' and payload->>'supplier_id' = sup::text;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: A3 % expiry events', n; end if;
  select count(*) into n from cron.job where jobname = 'supplier-docs-sweep' and schedule = '17 3 * * *';
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: A3 sweep not scheduled'; end if;
  npass := npass + 1;

  -- A4 Every kind at once still runs for a manager, and the unapproved delivery from S7 is listed
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, null) a
  where a.kind = 'delivery_unapproved_supplier' and a.ref_id = dlv;
  reset role;
  if n <> 1 then raise exception 'HACCP SUPPLIERS TEST FAILED: A4 unapproved delivery not listed (%)', n; end if;
  npass := npass + 1;

  raise exception 'HACCP SUPPLIERS TESTS PASSED (%/25)', npass;
end;
$t$;
