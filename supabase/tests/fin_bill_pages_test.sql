-- Taventra Hub · Finance Part 4, 2/8: a bill typed in beside its photo.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 2.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL PAGES TESTS PASSED (8/8)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; v text; r text; p1 text; p2 text; p3 text; a uuid; b uuid; c uuid; d uuid; j jsonb; x jsonb;
  m0 constant date := date_trunc('month', (now() at time zone 'Europe/London'))::date;
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text; d text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        get stacked diagnostics d = pg_exception_detail;
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm || coalesce(' [' || nullif(d, '') || ']', '');
      end;
    end $b$;
    create function pg_temp.page(p_uid uuid, p_org uuid) returns text language plpgsql as $b$
    declare v text := p_org || '/' || p_uid || '/' || gen_random_uuid() || '.jpg';
    begin
      insert into storage.objects (bucket_id, name) values ('bill-files', v); return v;
    end $b$;
    create function pg_temp.photo(p_uid uuid, p_org uuid, p_loc uuid, p_pages text[]) returns uuid language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_send_bill(%L, %L, gen_random_uuid(), %L)', p_org, p_loc, jsonb_build_object('pages', p_pages)), 'aal1')::uuid $b$;
    create function pg_temp.bill(p_uid uuid, p_org uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, p)) $b$;
    create function pg_temp.read(p_uid uuid, p_org uuid, p_id uuid) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_bill(%L, %L)', p_org, p_id)) $b$;
    create function pg_temp.sees(p_uid uuid, p_path text) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select count(*) from storage.objects where bucket_id = ''bill-files'' and name = %L', p_path)) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bt-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uc, ug, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org A', 'bt-a-' || sfx, '{hotel}', 'Site A'));
  select id into org from public.organisations where slug = 'bt-a-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance');
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, u.u, r.id from (values (uc, 'head_chef'), (ug, 'general_manager'), (ub, 'admin')) u(u, k) join public.roles r on r.organisation_id = org and r.key = u.k;
  delete from public.role_permissions rp using public.roles r where r.id = rp.role_id and r.organisation_id = org and r.key = 'general_manager' and rp.permission_key = 'locations.access_all';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, case when m.user_id = ug then loc2 else loc end from public.memberships m where m.organisation_id = org and m.user_id in (uc, ug);
  x := jsonb_build_object('location_id', loc, 'supplier_name', 'City Power', 'bill_date', m0, 'line', 'energy', 'area', 'shared', 'net_pence', 10000, 'vat_pence', 2000);
  p1 := pg_temp.page(uc, org); p2 := pg_temp.page(uc, org); p3 := pg_temp.page(uo, org);
  a := pg_temp.photo(uc, org, loc, array[p1, p2]);

  -- T1 typing it in joins the photo and the bill both ways, in one step
  v := '';
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'CP 88120', 'photo_id', a)); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  if (select f.status || coalesce(f.bill_id::text, '') from private.fin_bill_photos f where f.id = a) is distinct from 'typed_in' || b then v := v || ' photo'; end if;
  j := pg_temp.read(uo, org, b)::jsonb;
  if j -> 'pages' <> jsonb_build_array(p1, p2) or j ->> 'reference' <> 'CP 88120' or (j ->> 'net_pence')::int <> 10000 or jsonb_array_length(j -> 'sent') <> 1 then v := v || ' ' || left(j::text, 300); end if;
  if pg_temp.sees(uo, p1) <> '1' or pg_temp.sees(ug, p1) <> '0' then v := v || ' file'; end if;
  j := pg_temp.as_user(uc, format('select public.fin_my_sent_bills(%L)', org), 'aal1')::jsonb; if j #>> '{0,status}' <> 'typed_in' then v := v || ' sender ' || j::text; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_photo_aside(%L, %L, %L)', org, a, 'Not a bill')); if r not like 'ERR:22023%' then v := v || ' aside ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T1' || v); end if;

  -- T2 a second person who types in the same photo is told
  v := '';
  r := pg_temp.bill(ub, org, x || jsonb_build_object('reference', 'other', 'photo_id', a)); if r not like 'ERR:22023:%typed in already%City Power%' then v := v || ' ' || r; end if;
  r := pg_temp.bill(ug, org, x || jsonb_build_object('location_id', loc2, 'reference', 'third', 'photo_id', a)); if r not like 'ERR:22023:That photo was not found.%' then v := v || ' Site Two ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T2' || v); end if;

  -- T3 the same supplier and reference, whatever the spaces and capitals: refused, and the bill that is there is named
  v := '';
  foreach r in array array['cp88120', 'CP 88120', ' Cp  88 120 '] loop
    r := pg_temp.bill(uo, org, x || jsonb_build_object('supplier_name', 'city  power', 'reference', r, 'net_pence', 1)); if r not like 'ERR:22023:%City Power, CP 88120, dated%' then v := v || ' ' || r; end if;
  end loop;
  r := pg_temp.bill(uo, org, x || '{"reference": "CP 88121"}'); if r like 'ERR%' then v := v || ' another reference ' || r; end if;
  r := pg_temp.bill(uo, org, x || '{"reference": "CP 88120", "is_credit": true}'); if r like 'ERR%' then v := v || ' its credit note ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T3' || v); end if;

  -- T4 the same supplier, day and amount with one of the two references empty: asks first
  v := '';
  r := pg_temp.bill(uo, org, x); if r not like 'ERR:22023:%[same_bill]' then v := v || ' ' || r; end if;
  r := pg_temp.bill(uo, org, x || '{"same_ok": true}'); if r like 'ERR%' then v := v || ' said yes ' || r; else c := r::uuid; end if;
  -- changing its note does not ask again, and a bill of another amount never asks
  select to_jsonb(q) into j from private.fin_bills q where q.id = c;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('id', c, 'seen', (select q.updated_at::text from private.fin_bills q where q.id = c), 'note', 'Second meter')); if r like 'ERR%' then v := v || ' note ' || r; end if;
  r := pg_temp.bill(uo, org, x || '{"net_pence": 10001}'); if r like 'ERR%' then v := v || ' other amount ' || r; end if;
  -- somebody who can't see that bill is not told about it
  r := pg_temp.bill(ug, org, x || jsonb_build_object('location_id', loc2)); if r like 'ERR%' then v := v || ' Site Two ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T4' || v); end if;

  -- T5 a voided bill gives its photo back, to type in again; both bills keep what they had
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Wrong amount')); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.as_user(uo, format('select public.fin_bill_photos(%L, null)', org))::jsonb; if jsonb_array_length(j) <> 1 or j #>> '{0,id}' <> a::text or j #>> '{0,status}' <> 'waiting' then v := v || ' list ' || j::text; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'CP 88120', 'photo_id', a, 'net_pence', 10500)); if r like 'ERR%' then v := v || ' again ' || r; else d := r::uuid; end if;
  if pg_temp.read(uo, org, b)::jsonb -> 'pages' <> pg_temp.read(uo, org, d)::jsonb -> 'pages' then v := v || ' pages'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T5' || v); end if;

  -- T6 a bill without a photo opens, and a page can be added to it; no page ever goes
  v := '';
  j := pg_temp.read(uo, org, c)::jsonb; if j -> 'pages' <> '[]' then v := v || ' pages ' || (j -> 'pages')::text; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('id', c, 'seen', j ->> 'seen', 'pages', jsonb_build_array(p3))); if r like 'ERR%' then v := v || ' add ' || r; end if;
  j := pg_temp.read(uo, org, c)::jsonb; if j -> 'pages' <> jsonb_build_array(p3) or pg_temp.sees(uo, p3) <> '1' then v := v || ' added ' || (j -> 'pages')::text; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('id', c, 'seen', j ->> 'seen', 'pages', '[]'::jsonb, 'note', 'n')); if r not like 'ERR:22023%' then v := v || ' none ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('id', c, 'seen', j ->> 'seen', 'note', 'n')); if r like 'ERR%' then v := v || ' keep ' || r; end if;
  if pg_temp.read(uo, org, c)::jsonb -> 'pages' <> jsonb_build_array(p3) then v := v || ' lost'; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'zz', 'pages', jsonb_build_array(p3))); if r not like 'ERR:22023%' then v := v || ' on two bills ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T6' || v); end if;

  -- T7 who opens a bill: its property, two-step sign-in, and pay for the wages
  v := '';
  if pg_temp.read(ug, org, c) not like 'ERR:22023:That bill was not found.%' then v := v || ' Site Two'; end if;
  if pg_temp.read(uc, org, c) not like 'ERR:42501%' then v := v || ' chef'; end if;
  if pg_temp.as_user(uo, format('select public.fin_bill(%L, %L)', org, c), 'aal1') not like 'ERR:42501%' then v := v || ' one step'; end if;
  if has_function_privilege('anon', 'public.fin_bill(uuid,uuid)', 'execute') then v := v || ' anon'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T7' || v); end if;

  -- T8 the photo of a bill for wages opens only for people who can see pay
  v := '';
  p1 := pg_temp.page(uo, org);
  delete from public.role_permissions rp using public.roles q where q.id = rp.role_id and q.organisation_id = org and q.key = 'admin' and rp.permission_key = 'pay.manage';
  r := pg_temp.bill(uo, org, x || jsonb_build_object('line', 'wages', 'supplier_name', 'Payroll Co', 'reference', 'W1', 'people', 9, 'pages', jsonb_build_array(p1)));
  if r like 'ERR%' then v := v || ' ' || r;
  elsif pg_temp.sees(uo, p1) <> '1' then v := v || ' the owner';
  elsif pg_temp.sees(ub, p1) <> '0' or pg_temp.read(ub, org, r::uuid) not like 'ERR:22023%' then v := v || ' somebody without pay';
  end if;
  if v = '' then passed := passed + 1; else fails := fails || ('T8' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE BILL PAGES TESTS FAILED (%/8): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE BILL PAGES TESTS PASSED (%/8)', passed;
end;
$t$;
