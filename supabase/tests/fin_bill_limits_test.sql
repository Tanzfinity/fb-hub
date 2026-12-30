-- Taventra Hub · Finance Part 4, 6/8: who approves bills, up to what amount.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 6.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL LIMITS TESTS PASSED (8/8)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; v text; r text; j jsonb; b uuid; seen text; today date;
  r_admin uuid; r_gm uuid; r_owner uuid; r_acc uuid; r_b uuid; r_sup uuid;
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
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
    create function pg_temp.save(p_uid uuid, p_org uuid, p jsonb, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_bill_setup(%L, %L)', p_org, p), p_aal) $b$;
    create function pg_temp.lim(p_uid uuid, p_org uuid, p_role uuid, p_max bigint, p_allowed boolean default true) returns text language sql as $b$
      select pg_temp.save(p_uid, p_org, jsonb_build_object('limits', jsonb_build_array(jsonb_build_object('role_id', p_role, 'allowed', p_allowed, 'max_pence', p_max)))) $b$;
    create function pg_temp.may(p_org uuid, p_loc uuid, p_uid uuid) returns text language sql as $b$
      select case when not x.allowed then 'no' else coalesce(x.max_pence::text, 'any') end from private.fin_bill_limit(p_org, p_loc, p_uid) x $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bl-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, ug, ub, uc]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org A', 'bl-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org B', 'bl-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'bl-a-' || sfx;
  select id into org_b from public.organisations where slug = 'bl-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  today := private.org_today(org);
  select id into r_owner from public.roles where organisation_id = org and key = 'owner';
  select id into r_admin from public.roles where organisation_id = org and key = 'admin';
  select id into r_gm from public.roles where organisation_id = org and key = 'general_manager';
  select id into r_sup from public.roles where organisation_id = org and key = 'supervisor';
  select id into r_b from public.roles where organisation_id = org_b and key = 'admin';
  -- an accountant who may change the set-up but approves nothing
  insert into public.roles (organisation_id, key, name) values (org, 'bookkeeper', 'Bookkeeper') returning id into r_acc;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_acc, k from unnest(array['finance.view', 'finance.bills', 'finance.manage', 'locations.access_all', 'departments.access_all']) k;
  delete from public.role_permissions rp where rp.role_id = r_admin and rp.permission_key like 'finance.%';
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_admin, k from unnest(array['finance.view', 'finance.bills', 'finance.manage', 'finance.approve_bills']) k;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_admin, k from unnest(array['locations.access_all', 'departments.access_all']) k on conflict do nothing;
  delete from public.role_permissions rp where rp.role_id = r_gm and rp.permission_key in ('locations.access_all', 'finance.manage');
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ua, r_admin), (org, ug, r_gm), (org, uc, r_acc);
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id = ug;

  -- L0 what a business starts with: approval off, a photo needed once it is on, any difference, 14 days; the Owner any amount and nobody else
  v := '';
  j := pg_temp.as_user(uo, format('select public.fin_bill_setup(%L)', org))::jsonb;
  if j -> 'settings' is distinct from '{"approve_from": null, "small_pence": null, "needs_photo": true, "ask_over_pence": 0, "remind_days": 14}' then v := v || ' ' || (j ->> 'settings'); end if;
  if j -> 'mine' is distinct from '{"allowed": true, "max_pence": null}' then v := v || ' mine ' || (j ->> 'mine'); end if;
  if (select string_agg(x ->> 'name' || ':' || (x ->> 'allowed'), ',' order by o) from jsonb_array_elements(j -> 'roles') with ordinality e(x, o)) not like 'Owner:true,%Admin%:false%' then v := v || ' roles ' || (j ->> 'roles'); end if;
  if jsonb_array_length(j -> 'senders') < 5 then v := v || ' senders ' || (j ->> 'senders'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('L0' || v); end if;

  -- L1 only finance.manage for the whole business, with two-step sign-in, in one's own business
  v := '';
  if pg_temp.save(ug, org, '{"remind_days": 7}') not like 'ERR:42501%' then v := v || ' general manager'; end if;
  if pg_temp.save(uo, org, '{"remind_days": 7}', 'aal1') not like 'ERR:42501%' then v := v || ' no two-step'; end if;
  if pg_temp.save(ub, org, '{"remind_days": 7}') not like 'ERR:42501%' then v := v || ' other business'; end if;
  if pg_temp.as_user(ug, format('select public.fin_bill_setup(%L)', org)) not like 'ERR:42501%' or pg_temp.as_user(ub, format('select public.fin_bill_setup(%L)', org)) not like 'ERR:42501%' then v := v || ' read'; end if;
  if pg_temp.as_user(uo, format('select public.fin_bill_setup(%L)', org), 'aal2', 'anon') not like 'ERR:42501%' then v := v || ' anon'; end if;
  if pg_temp.save(uo, org, '{"remind_days": 7, "ask_over_pence": 200, "small_pence": 5000, "needs_photo": false}') <> '' then v := v || ' owner'; end if;
  if (select (s.remind_days, s.ask_over_pence, s.small_pence, s.needs_photo)::text from private.fin_bill_settings s where s.organisation_id = org) is distinct from '(7,200,5000,f)' then v := v || ' not saved'; end if;
  foreach r in array array['{"remind_days": 0}', '{"remind_days": 61}', '{"small_pence": 0}', '{"ask_over_pence": -1}', '{"needs_photo": null}', '{"other": 1}', '{"limits": {}}', '{"remind_days": "x"}', '[]'] loop
    if pg_temp.save(uo, org, r::jsonb) not like 'ERR:22023%' then v := v || ' takes ' || r; end if;
  end loop;
  if pg_temp.lim(uo, org, r_b, 100) not like 'ERR:22023%' or pg_temp.lim(uo, org, r_sup, 100) not like 'ERR:22023%' then v := v || ' a role that can''t approve'; end if;
  if pg_temp.lim(uo, org, r_owner, 100) not like 'ERR:22023%' or pg_temp.lim(uo, org, r_owner, null, false) not like 'ERR:22023%' then v := v || ' the owner can be locked out'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('L1' || v); end if;

  -- L2 nobody sets a limit above their own, on any role, and nobody lets bills through above it
  v := '';
  if pg_temp.lim(ua, org, r_gm, 100) not like 'ERR:22023:%above your own%' then v := v || ' without a limit of one''s own'; end if;
  r := pg_temp.lim(uo, org, r_admin, 500000); if r <> '' then v := v || ' owner ' || r; end if;
  r := pg_temp.lim(ua, org, r_gm, 500000); if r <> '' then v := v || ' the same as one''s own ' || r; end if;
  if pg_temp.lim(ua, org, r_gm, 500001) not like 'ERR:22023:%above your own%' then v := v || ' a penny above'; end if;
  if pg_temp.lim(ua, org, r_gm, null) not like 'ERR:22023:%above your own%' then v := v || ' any amount'; end if;
  if pg_temp.lim(ua, org, r_admin, null) not like 'ERR:22023:%above your own%' then v := v || ' one''s own role'; end if;
  if pg_temp.save(ua, org, '{"small_pence": 500001}') not like 'ERR:22023:%above your own%' then v := v || ' no approval above it'; end if;
  if pg_temp.save(uc, org, '{"small_pence": 5001}') not like 'ERR:22023:%above your own%' then v := v || ' the bookkeeper'; end if;
  r := pg_temp.save(ua, org, '{"small_pence": 10000}'); if r <> '' then v := v || ' below it ' || r; end if;
  -- lower is always allowed, and what somebody above has set stays when the rest is saved with it
  r := pg_temp.lim(uc, org, r_gm, 50000); if r <> '' then v := v || ' lower ' || r; end if;
  perform pg_temp.lim(uo, org, r_gm, 900000);
  r := pg_temp.lim(ua, org, r_gm, 900000); if r <> '' then v := v || ' unchanged ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('L2' || v); end if;

  -- L3 no row: can't approve. A row counts for nothing without the permission
  v := '';
  perform pg_temp.lim(uo, org, r_gm, 50000);
  if pg_temp.may(org, loc, uo) <> 'any' then v := v || ' owner ' || pg_temp.may(org, loc, uo); end if;
  if pg_temp.may(org, loc, ug) <> '50000' then v := v || ' with a row ' || pg_temp.may(org, loc, ug); end if;
  if pg_temp.may(org, loc, uc) <> 'no' then v := v || ' no permission'; end if;
  perform pg_temp.lim(uo, org, r_gm, null, false);
  if pg_temp.may(org, loc, ug) <> 'no' then v := v || ' no row'; end if;
  perform pg_temp.lim(uo, org, r_gm, null);
  if pg_temp.may(org, loc, ug) <> 'any' then v := v || ' any amount'; end if;
  perform pg_temp.lim(uo, org, r_gm, 50000);
  delete from public.role_permissions rp where rp.role_id = r_gm and rp.permission_key = 'finance.approve_bills';
  if pg_temp.may(org, loc, ug) <> 'no' then v := v || ' the permission was taken away'; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_gm, 'finance.approve_bills');
  if v = '' then passed := passed + 1; else fails := fails || ('L3' || v); end if;

  -- L4 only at the person's own properties, and a bill of the business itself only with all of them
  v := '';
  if pg_temp.may(org, loc2, ug) <> 'no' then v := v || ' another property'; end if;
  if pg_temp.may(org, null, ug) <> 'no' then v := v || ' the whole business'; end if;
  if pg_temp.may(org, loc2, ua) <> '500000' or pg_temp.may(org, null, ua) <> '500000' then v := v || ' somebody with all of them'; end if;
  if pg_temp.may(org, loc, ub) <> 'no' then v := v || ' another business'; end if;
  update public.memberships set status = 'suspended' where organisation_id = org and user_id = ua;
  if pg_temp.may(org, loc, ua) <> 'no' then v := v || ' suspended'; end if;
  update public.memberships set status = 'active' where organisation_id = org and user_id = ua;
  if v = '' then passed := passed + 1; else fails := fails || ('L4' || v); end if;

  -- L5 every change is in the audit log with who and when, without an amount
  v := '';
  delete from public.audit_logs a where a.organisation_id = org;
  perform pg_temp.lim(uo, org, r_gm, 43210); perform pg_temp.save(uo, org, '{"small_pence": 4321, "remind_days": 9}');
  perform pg_temp.save(uo, org, '{"remind_days": 9}'); -- nothing changed: nothing to say
  if (select string_agg(a.entity_type || ':' || (a.changes ->> 'fields'), ' ' order by a.entity_type) from public.audit_logs a where a.organisation_id = org and a.actor_id = uo and a.occurred_at is not null)
     is distinct from 'fin_bill_limits:["limit"] fin_bill_settings:["remind_days", "small_pence"]' then v := v || ' ' || coalesce((select jsonb_agg(jsonb_build_array(a.entity_type, a.changes))::text from public.audit_logs a where a.organisation_id = org), 'nothing'); end if;
  if exists (select 1 from public.audit_logs a where a.organisation_id = org and a.changes::text ~ '4321') then v := v || ' has an amount'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('L5' || v); end if;

  -- L6 approval starts today or later, touches no bill that is in, and only somebody with no limit stops it or puts it off
  v := '';
  b := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc, 'supplier_name', 'Vale Energy', 'bill_date', today, 'line', 'energy', 'area', 'shared', 'net_pence', 10000)))::uuid;
  select to_jsonb(x)::text into seen from private.fin_bills x where x.id = b;
  if pg_temp.save(uo, org, jsonb_build_object('approve_from', today - 1)) not like 'ERR:22023:%stay as they are%' then v := v || ' yesterday'; end if;
  if pg_temp.save(uo, org, jsonb_build_object('approve_from', today + 367)) not like 'ERR:22023%' then v := v || ' too far'; end if;
  r := pg_temp.save(uc, org, jsonb_build_object('approve_from', today)); if r <> '' then v := v || ' today ' || r; end if;
  if (select to_jsonb(x)::text from private.fin_bills x where x.id = b) is distinct from seen then v := v || ' changed a bill'; end if;
  if pg_temp.save(ua, org, '{"approve_from": null}') not like 'ERR:22023:%any amount%' or pg_temp.save(uc, org, jsonb_build_object('approve_from', today + 30)) not like 'ERR:22023:%any amount%' then v := v || ' turned off with a limit'; end if;
  r := pg_temp.save(uc, org, jsonb_build_object('approve_from', today, 'remind_days', 10)); if r <> '' then v := v || ' unchanged ' || r; end if;
  r := pg_temp.save(uo, org, '{"approve_from": null}'); if r <> '' then v := v || ' off ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('L6' || v); end if;

  -- L7 the bills page: from what difference on to ask, and which deliveries have waited too long
  v := '';
  perform pg_temp.save(uo, org, '{"ask_over_pence": 250, "remind_days": 14}');
  if (pg_temp.as_user(uo, format('select public.fin_bill(%L, %L)', org, b))::jsonb ->> 'ask_over_pence') is distinct from '250' then v := v || ' ask over'; end if;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'stock', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'stock');
  with i as (insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_exact) values (org, loc, 'Milk', 'food', 'litre', 100) returning id)
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, batch_id, occurred_at, recorded_by)
  select org, loc, i.id, 'delivery', 1, 1, 100, 100, gen_random_uuid(), ((today - d) + time '12:00') at time zone 'Europe/London', uo from i, unnest(array[14, 15]) d;
  r := pg_temp.as_user(uo, format('select string_agg(x ->> ''waits'', '','' order by x ->> ''at'') from jsonb_array_elements(public.fin_open_deliveries(%L)) x', org));
  if r <> 'true,false' then v := v || ' waits ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('L7' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE BILL LIMITS TESTS FAILED (%/8): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE BILL LIMITS TESTS PASSED (%/8)', passed;
end $t$;
