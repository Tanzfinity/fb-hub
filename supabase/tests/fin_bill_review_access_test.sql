-- Taventra Hub · Finance Part 4, after the review: getting round approval, and what people can find out about bills.
-- Migrations 20270119130010 to 20270119130040.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL REVIEW TESTS PASSED (9/9)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; v text; r text; j jsonb; today date; b uuid; b2 uuid; old_b uuid; seen text; n int; k uuid; m1 uuid; m2 uuid; item uuid; ba uuid := gen_random_uuid(); po uuid; till uuid; cnt uuid;
  r_admin uuid; r_gm uuid; r_acc uuid; r_only uuid;
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2', p_role text default 'authenticated') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role, 'aal', p_aal)::text, true);
      begin
        perform set_config('role', p_role, true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
    create function pg_temp.bill(p_uid uuid, p_org uuid, p_loc uuid, p_supplier text, p_pence bigint, p_more jsonb default '{}') returns uuid language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, jsonb_build_object('location_id', p_loc, 'supplier_name', p_supplier, 'bill_date', private.org_today(p_org), 'line', 'energy', 'area', 'shared', 'net_pence', p_pence, 'same_ok', true) || p_more));
    begin
      if r like 'ERR%' then raise exception 'bill of %: %', p_supplier, r; end if;
      return r::uuid;
    end $b$;
    -- added by the person who typed the bill in
    create function pg_temp.photo(p_bill uuid) returns uuid language sql as $b$
      select set_config('request.jwt.claims', json_build_object('sub', x.created_by, 'role', 'authenticated', 'aal', 'aal2')::text, true) from private.fin_bills x where x.id = p_bill; update private.fin_bills set pages = array['x/y/' || gen_random_uuid() || '.jpg'] where id = p_bill returning id $b$;
    create function pg_temp.seen(p_bill uuid) returns text language sql as $b$ select updated_at::text from private.fin_bills where id = p_bill $b$;
    create function pg_temp.state(p_bill uuid) returns text language sql as $b$ select approval || case when approved_alone then ' alone' else '' end from private.fin_bills where id = p_bill $b$;
    create function pg_temp.steps(p_bill uuid) returns text language sql as $b$ select string_agg(step, ',' order by at) from private.fin_bill_steps where bill_id = p_bill $b$;
    create function pg_temp.decide(p_uid uuid, p_org uuid, p_bill uuid, p_what text default 'approve', p_note text default null, p_seen text default null, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_decide_bill(%L, %L, %L, %L, %L)', p_org, p_bill, coalesce(p_seen, pg_temp.seen(p_bill)), p_what, p_note), p_aal) $b$;
    create function pg_temp.pay(p_uid uuid, p_org uuid, p_bill uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_pay_bills(%L, %L, ''bank'', null, %L)', p_org, private.org_today(p_org), jsonb_build_array(jsonb_build_object('bill_id', p_bill, 'amount_pence', p_pence, 'seen', pg_temp.seen(p_bill))))) $b$;
    create function pg_temp.change(p_uid uuid, p_org uuid, p_bill uuid, p_more jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, (select to_jsonb(x) - array['organisation_id', 'created_by', 'created_at', 'updated_at', 'voided_at', 'voided_by', 'void_reason', 'still_owed', 'purchase_id', 'order_id', 'pages', 'approval', 'approved_alone']
        || jsonb_build_object('seen', x.updated_at::text, 'same_ok', true) || p_more from private.fin_bills x where x.id = p_bill))) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bv-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, ug, ub, ut, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org A', 'bv-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org B', 'bv-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'bv-a-' || sfx;
  select id into org_b from public.organisations where slug = 'bv-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', q, 'manual' from unnest(array[org, org_b]) o, unnest(array['finance', 'stock']) q;
  insert into public.organisation_modules (organisation_id, module_key) select o, q from unnest(array[org, org_b]) o, unnest(array['finance', 'stock']) q;
  today := private.org_today(org);
  select id into r_admin from public.roles where organisation_id = org and key = 'admin';
  select id into r_gm from public.roles where organisation_id = org and key = 'general_manager';
  insert into public.roles (organisation_id, key, name) values (org, 'bookkeeper', 'Bookkeeper') returning id into r_acc;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_acc, q from unnest(array['finance.view', 'finance.bills', 'locations.access_all', 'departments.access_all']) q;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_admin, q from unnest(array['locations.access_all', 'departments.access_all']) q on conflict do nothing;
  delete from public.role_permissions rp where rp.role_id = r_gm and rp.permission_key = 'locations.access_all';
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ua, r_admin), (org, ug, r_gm), (org, ut, r_acc);
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id = ug;
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('payments_from', date_trunc('month', today)::date)));
  -- in before approval was turned on
  old_b := pg_temp.bill(ut, org, loc, 'Old Bakery', 30000);
  r := pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, jsonb_build_object('approve_from', today, 'needs_photo', false, 'limits', jsonb_build_array(
    jsonb_build_object('role_id', r_admin, 'allowed', true, 'max_pence', 100000), jsonb_build_object('role_id', r_gm, 'allowed', true, 'max_pence', 50000)))));
  if r <> '' then raise exception 'set-up: %', r; end if;

  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_gm, q from unnest(array['finance.view', 'finance.bills', 'finance.approve_bills', 'finance.send_bill']) q on conflict do nothing;
  delete from public.role_permissions rp where rp.role_id in (r_gm, r_acc) and rp.permission_key = 'pay.manage';

  -- V1 one supplier written in other ways, or picked from the list and written differently, is still one supplier for the limit
  v := '';
  insert into public.suppliers (organisation_id, name) values (org, 'Listed Foods') returning id into k;
  b := pg_temp.bill(ut, org, loc, 'Listed Foods', 40000, jsonb_build_object('supplier_id', k, 'reference', '1'));
  b2 := pg_temp.bill(ut, org, loc, 'L F Trading', 40000, jsonb_build_object('supplier_id', k, 'reference', '2'));
  if pg_temp.decide(ug, org, b) not like 'ERR:22023:%count together%' or pg_temp.decide(ug, org, b2) not like 'ERR:22023:%count together%' then v := v || ' from the list'; end if;
  b := pg_temp.bill(ut, org, loc, 'Smith & Sons Ltd', 40000, '{"reference": "1"}');
  foreach r in array array['Smith and Sons Ltd.', 'SMITH & SONS LIMITED', 'Smith-&-Sons'] loop
    b2 := pg_temp.bill(ut, org, loc, r, 40000, jsonb_build_object('reference', r));
    if pg_temp.decide(ug, org, b2) not like 'ERR:22023:%count together%' then v := v || ' ' || r; end if;
    perform pg_temp.as_user(ut, format('select public.fin_void_bill(%L, %L, ''Test'')', org, b2));
  end loop;
  r := pg_temp.decide(ug, org, pg_temp.bill(ut, org, loc, 'Smithson Ltd', 40000)); if r <> '' then v := v || ' another supplier ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V1' || v); end if;

  -- V2 what is approved is this supplier: another one from the list asks again, also under the old name
  v := '';
  insert into public.suppliers (organisation_id, name) values (org, 'Other Foods') returning id into m1;
  insert into public.suppliers (organisation_id, name) values (org, 'Swap Foods') returning id into k;
  b := pg_temp.bill(ut, org, loc, 'Swap Foods', 1000, jsonb_build_object('supplier_id', k));
  r := pg_temp.decide(ug, org, b); if r <> '' then v := v || ' ' || r; end if;
  r := pg_temp.change(ut, org, b, jsonb_build_object('supplier_id', m1)); if r like 'ERR%' or pg_temp.state(b) <> 'waiting' then v := v || ' ' || r || pg_temp.state(b); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V2' || v); end if;

  -- V3 changed while approval is off, or before its new start: the old approval does not count for the new amount
  v := '';
  b := pg_temp.bill(ut, org, loc, 'Pause Ltd', 1000);
  r := pg_temp.decide(ug, org, b); if r <> '' then v := v || ' ' || r; end if;
  k := pg_temp.bill(ut, org, loc, 'Pause Two', 1000);
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, ''{"approve_from": null}'')', org));
  r := pg_temp.change(ut, org, b, '{"net_pence": 900000}'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.state(b) <> 'not_needed' or pg_temp.steps(b) <> 'sent,approved,changed' then v := v || ' off ' || pg_temp.state(b) || ' ' || pg_temp.steps(b); end if;
  if pg_temp.state(k) <> 'not_needed' then v := v || ' the waiting one'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, jsonb_build_object('approve_from', today)));
  if v = '' then passed := passed + 1; else fails := fails || ('V3' || v); end if;

  -- V4 bills that are pay: their amount is not in what others are told, and their photo doesn't go back to everybody's list
  v := '';
  b := pg_temp.bill(uo, org, loc, 'Temps Ltd', 777700, '{"line": "wages"}');
  b2 := pg_temp.bill(ut, org, loc, 'Temps Ltd', 1000);
  r := pg_temp.as_user(ug, format('select public.fin_bill(%L, %L)', org, b2));
  if r like 'ERR%' or r ~ '777700|778700' then v := v || ' the amount: ' || (r::jsonb ->> 'together_pence'); end if;
  insert into private.fin_bill_photos (organisation_id, location_id, pages, sent_by, client_id, bill_id, status) values (org, loc, array[org || '/' || uo || '/' || b || '.jpg'], uo, gen_random_uuid(), b, 'typed_in');
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, ''Typed twice'')', org, b)); if r <> '' then v := v || ' ' || r; end if;
  if pg_temp.as_user(ug, format('select public.fin_bill_photos(%L, null)', org)) like '%' || b || '%' then v := v || ' in the list'; end if;
  if pg_temp.as_user(ug, format('select private.rls_can_see_bill_file(%L)', org || '/' || uo || '/' || b || '.jpg')) <> 'false' then v := v || ' the file'; end if;
  if pg_temp.as_user(ug, format('select public.fin_set_photo_aside(%L, %L, ''Not one'')', org, (select x.id from private.fin_bill_photos x where x.sent_by = uo))) not like 'ERR:22023:That photo was not found%' then v := v || ' put aside'; end if;
  if pg_temp.as_user(uo, format('select public.fin_bill_photos(%L, null)', org)) not like '%' || b || '%' then v := v || ' not for the owner'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V4' || v); end if;

  -- V5 a bill that somebody can't see gives the same answer as one that is not there
  v := '';
  b := pg_temp.bill(uo, org, loc2, 'Far Away', 1000); b2 := pg_temp.bill(uo, org, loc, 'Payroll', 1000, '{"line": "wages"}'); k := gen_random_uuid();
  foreach m2 in array array[b, b2] loop
    if pg_temp.as_user(ug, format('select public.fin_void_bill(%L, %L, ''Test'')', org, m2)) <> pg_temp.as_user(ug, format('select public.fin_void_bill(%L, %L, ''Test'')', org, k)) then v := v || ' void'; end if;
    r := jsonb_build_object('location_id', loc, 'supplier_name', 'X', 'bill_date', today, 'line', 'energy', 'area', 'shared', 'net_pence', 1);
    if pg_temp.as_user(ug, format('select public.fin_save_bill(%L, %L)', org, r::jsonb || jsonb_build_object('id', m2))) <> pg_temp.as_user(ug, format('select public.fin_save_bill(%L, %L)', org, r::jsonb || jsonb_build_object('id', k))) then v := v || ' save'; end if;
    foreach r in array array['select public.fin_bill(%L, %L)', 'select public.fin_bill_payments(%L, %L)', 'select public.fin_decide_bill(%L, %L, ''x'', ''approve'')', 'select public.fin_check_bill(%L, %L, ''x'', ''{"lines": []}'')', 'select public.fin_join_credit(%L, %L, ''x'', null)', 'select public.fin_mark_unpaid(%L, %L)'] loop
      if pg_temp.as_user(ug, format(r, org, m2)) <> pg_temp.as_user(ug, format(r, org, k)) or pg_temp.as_user(ug, format(r, org, k)) not like 'ERR%' then v := v || ' ' || r; end if;
    end loop;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('V5' || v); end if;

  -- V6 an approver who is suspended or whose role changes can't approve, and nobody waits for them
  v := '';
  b := pg_temp.bill(ut, org, loc, 'Leaver Ltd', 10000);
  update public.memberships m set status = 'suspended' where m.organisation_id = org and m.user_id = ug;
  if pg_temp.decide(ug, org, b) not like 'ERR:42501%' then v := v || ' suspended'; end if;
  if pg_temp.as_user(uo, format('select public.fin_bill(%L, %L) ->> ''waits_for''', org, b)) like '%' || coalesce((select f.full_name from public.profiles f where f.id = ug), 'none') || '%' then v := v || ' waits for them'; end if;
  update public.memberships m set status = 'active', role_id = r_acc where m.organisation_id = org and m.user_id = ug;
  if pg_temp.decide(ug, org, b) not like 'ERR:42501%' then v := v || ' another role'; end if;
  update public.memberships m set role_id = r_gm where m.organisation_id = org and m.user_id = ug;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, jsonb_build_object('limits', jsonb_build_array(jsonb_build_object('role_id', r_gm, 'allowed', true, 'max_pence', 9999)))));
  if pg_temp.decide(ug, org, b) not like 'ERR:22023:This is more than you can approve%' then v := v || ' a lower limit while it waits'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, jsonb_build_object('limits', jsonb_build_array(jsonb_build_object('role_id', r_gm, 'allowed', true, 'max_pence', 50000)))));
  if v = '' then passed := passed + 1; else fails := fails || ('V6' || v); end if;

  -- V7 photos: the module off, somebody else's file, another property, and a sender who may not send any more
  v := '';
  r := org || '/' || ug || '/' || gen_random_uuid() || '.jpg';
  insert into storage.objects (bucket_id, name, owner) values ('bill-files', r, ug);
  if pg_temp.as_user(ug, format('select public.fin_send_bill(%L, %L, gen_random_uuid(), %L)', org, loc2, jsonb_build_object('pages', jsonb_build_array(r)))) not like 'ERR:42501%' then v := v || ' another property'; end if;
  if pg_temp.as_user(uo, format('select public.fin_send_bill(%L, %L, gen_random_uuid(), %L)', org, loc, jsonb_build_object('pages', jsonb_build_array(r)))) not like 'ERR:22023%' then v := v || ' somebody else''s file'; end if;
  if pg_temp.as_user(ug, format('select public.fin_send_bill(%L, %L, gen_random_uuid(), %L)', org, loc, jsonb_build_object('pages', jsonb_build_array(r))), 'aal1') like 'ERR%' then v := v || ' own'; end if;
  if pg_temp.as_user(ug, format('select count(*) from storage.objects where name = %L', r), 'aal1') <> '1' or pg_temp.as_user(ub, format('select count(*) from storage.objects where name = %L', r)) <> '0' or pg_temp.as_user(ut, format('select count(*) from storage.objects where name = %L', r)) <> '1' then v := v || ' the file'; end if;
  delete from public.organisation_modules m where m.organisation_id = org and m.module_key = 'finance';
  if pg_temp.as_user(ug, format('select count(*) from storage.objects where name = %L', r)) <> '0' or pg_temp.as_user(ug, format('select public.fin_my_sent_bills(%L)', org)) not like 'ERR:42501%' or pg_temp.decide(uo, org, b) not like 'ERR:42501%' or pg_temp.as_user(uo, format('select public.approvals_count(%L)', org)) <> '0' then v := v || ' module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance');
  if v = '' then passed := passed + 1; else fails := fails || ('V7' || v); end if;

  -- V8 a person who is erased leaves the bills and their history, without a name
  v := '';
  b := pg_temp.bill(ut, org, loc, 'Kept Ltd', 10000);
  r := pg_temp.decide(ug, org, b); if r <> '' then v := v || ' ' || r; end if;
  begin
    delete from public.memberships m where m.user_id = ug;
    delete from auth.users u where u.id = ug;
    if pg_temp.state(b) <> 'approved' or not exists (select 1 from private.fin_bill_steps z where z.bill_id = b and z.step = 'approved' and z.by_person is null) then v := v || ' the history'; end if;
  exception when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('V8' || v); end if;

  -- V9 a business with bills, steps and photos can be deleted, and its files are queued. The history stays while the business does
  v := '';
  begin delete from private.fin_bill_steps z where z.bill_id = b; v := v || ' a step goes'; exception when sqlstate '22023' then null; end;
  begin
    delete from private.fin_bill_steps z where z.organisation_id = org_b;
    delete from public.organisations o where o.id = org;
    if exists (select 1 from private.fin_bill_steps z where z.organisation_id = org) then v := v || ' steps stay'; end if;
    if not exists (select 1 from private.storage_purge_queue q where q.bucket_id = 'bill-files' and q.path like org || '/%') then v := v || ' files stay'; end if;
  exception when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('V9' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE BILL REVIEW TESTS FAILED (%/9): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE BILL REVIEW TESTS PASSED (%/9)', passed;
end $t$;
