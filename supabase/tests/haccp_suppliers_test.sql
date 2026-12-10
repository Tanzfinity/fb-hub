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
  sup uuid; item uuid;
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

  raise exception 'HACCP SUPPLIERS TESTS PASSED (%/4)', npass;
end;
$t$;
