-- Taventra Hub · Finance Part 3, 1/8: daily close set-up and permissions.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 1.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE CLOSE SETUP TESTS PASSED (8/8)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; r_bills uuid; r_manage uuid; till uuid; j jsonb;
  v text; r text; k text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ubills uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ubills, um, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.roles (organisation_id, key, name) values (org, 'fin_bills_' || sfx, 'Bills only') returning id into r_bills;
  insert into public.roles (organisation_id, key, name) values (org, 'fin_manage_' || sfx, 'Manages one property') returning id into r_manage;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_bills, x from unnest(array['finance.view', 'finance.bills', 'locations.access_all']) x
  union all select org, r_manage, x from unnest(array['finance.view', 'finance.manage']) x;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, ug, r2.id from public.roles r2 where r2.organisation_id = org and r2.key = 'general_manager' union all select org, ubills, r_bills union all select org, um, r_manage;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id in (ug, um);

  -- S1 another business sees nothing and changes nothing; and the permissions start as the plan's table says
  v := '';
  r := pg_temp.as_user(ub, format('select public.fin_close_setup(%L, %L)', org, loc)); if r not like 'ERR:42501%' then v := v || ' read ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_close_setup(%L, %L)', org_b, loc)); if r not like 'ERR:42501%' then v := v || ' their business, our property ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_save_close_setup(%L, %L, %L)', org_b, loc, '{"second_person": false}')); if r not like 'ERR:42501%' then v := v || ' write ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_save_till(%L, %L, null, %L, 0, false)', org_b, loc, 'Bar')); if r not like 'ERR:42501%' then v := v || ' till ' || r; end if;
  select string_agg(ro.key || ':' || rp.permission_key, ' ' order by ro.key, rp.permission_key) into r from public.role_permissions rp join public.roles ro on ro.id = rp.role_id
  where rp.organisation_id = org and rp.permission_key in ('finance.count_till', 'finance.close_day');
  if r is distinct from 'admin:finance.close_day admin:finance.count_till general_manager:finance.close_day general_manager:finance.count_till manager:finance.count_till owner:finance.close_day owner:finance.count_till'
    then v := v || ' defaults ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S1' || v); end if;

  -- S2 somebody who manages Site A can set it, and not Site Two; what was never set reads as the plan's starting values
  v := '';
  j := pg_temp.as_user(um, format('select public.fin_close_setup(%L, %L)', org, loc))::jsonb;
  if j -> 'settings' is distinct from '{"from_day": null, "second_person": true, "hide_report": true, "reason_over_pence": 0, "count_window_days": 1, "pay_types": ["bank", "voucher", "guest_account", "other"]}'::jsonb
    then v := v || ' start ' || (j -> 'settings')::text; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"from_day": "2026-11-01", "second_person": false, "reason_over_pence": 500, "pay_types": ["bank"]}')); if r <> '' then v := v || ' save ' || r; end if;
  j := pg_temp.as_user(um, format('select public.fin_close_setup(%L, %L)', org, loc))::jsonb -> 'settings';
  if j is distinct from '{"from_day": "2026-11-01", "second_person": false, "hide_report": true, "reason_over_pence": 500, "count_window_days": 1, "pay_types": ["bank"]}'::jsonb then v := v || ' after ' || j::text; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc2, '{"second_person": false}')); if r not like 'ERR:42501%' then v := v || ' other property ' || r; end if;
  r := pg_temp.as_user(um, format('select public.fin_close_setup(%L, %L)', org, loc2)); if r not like 'ERR:42501%' then v := v || ' reads other property ' || r; end if;
  if private.fin_closes_days(loc, '2026-10-31') or not private.fin_closes_days(loc, '2026-11-01') or private.fin_closes_days(loc2, '2026-11-01') then v := v || ' closes_days'; end if;
  foreach k in array array['{"reason_over_pence": -1}', '{"count_window_days": 8}', '{"pay_types": ["bitcoin"]}', '{"pay_types": ["bank", "bank"]}', '{"pay_types": "bank"}', '{"second_person": null}', '{"from_day": "soon"}', '{"from_day": "0026-11-01"}', '{"other": 1}', '[]'] loop
    r := pg_temp.as_user(um, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, k)); if r not like 'ERR:22%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('S2' || v); end if;

  -- S3 finance.bills alone, and a general manager, can read it and not change it
  v := '';
  foreach r in array array[ubills::text, ug::text] loop
    k := r;
    r := pg_temp.as_user(k::uuid, format('select public.fin_close_setup(%L, %L)', org, loc)); if r like 'ERR%' then v := v || ' read ' || r; end if;
    r := pg_temp.as_user(k::uuid, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true}')); if r not like 'ERR:42501%' then v := v || ' save ' || r; end if;
    r := pg_temp.as_user(k::uuid, format('select public.fin_save_till(%L, %L, null, %L, 0, false)', org, loc, 'Bar')); if r not like 'ERR:42501%' then v := v || ' till ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('S3' || v); end if;

  -- S4 without two-step sign-in: refused
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_close_setup(%L, %L)', org, loc), 'aal1'); if r not like 'ERR:42501%' then v := v || ' read ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true}'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' save ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, null, %L, 0, false)', org, loc, 'Bar'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' till ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S4' || v); end if;

  -- S6 tills: named, with a float, one of each name; put away and brought back, never deleted; and a till stays at its property
  v := '';
  r := pg_temp.as_user(um, format('select public.fin_save_till(%L, %L, null, %L, 20000, false)', org, loc, ' Bar till ')); if r like 'ERR%' then v := v || ' add ' || r; else till := r::uuid; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_till(%L, %L, null, %L, 0, false)', org, loc, 'BAR TILL')); if r not like 'ERR:22023%' then v := v || ' same name ' || r; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_till(%L, %L, null, %L, 0, false)', org, loc, 'x')); if r not like 'ERR:22023%' then v := v || ' short name ' || r; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_till(%L, %L, null, %L, -1, false)', org, loc, 'Spa desk')); if r not like 'ERR:22023%' then v := v || ' float ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_till(%L, %L, %L, %L, 0, false)', org, loc2, till, 'Bar till')); if r not like 'ERR:22023%' then v := v || ' moved ' || r; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_till(%L, %L, %L, %L, 15000, true)', org, loc, till, 'Bar till')); if r like 'ERR%' then v := v || ' put away ' || r; end if;
  j := pg_temp.as_user(um, format('select public.fin_close_setup(%L, %L)', org, loc))::jsonb -> 'tills';
  if j is distinct from jsonb_build_array(jsonb_build_object('id', till, 'name', 'Bar till', 'float_pence', 15000, 'archived', true)) then v := v || ' list ' || j::text; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_till(%L, %L, null, %L, 0, false)', org, loc, 'Bar till')); if r like 'ERR%' then v := v || ' name free again ' || r; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_till(%L, %L, %L, %L, 0, false)', org, loc, till, 'Bar till')); if r not like 'ERR:22023%' then v := v || ' two of one name ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S6' || v); end if;

  -- S7 daily close can't start in a month that is closed, nor so far ahead that it is a slip
  v := '';
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, closed_by) values (org, loc2, '2026-09-01', 1, 'locked', '[]', uo);
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc2, '{"from_day": "2026-09-15"}')); if r not like 'ERR:22023%' then v := v || ' closed month ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc2, jsonb_build_object('from_day', private.org_today(org) + 400))); if r not like 'ERR:22023%' then v := v || ' far ahead ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc2, '{"from_day": "2026-10-01"}')); if r <> '' then v := v || ' next month ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc2, '{"from_day": null}')); if r <> '' or private.fin_closes_days(loc2, '2026-10-01') then v := v || ' off again ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S7' || v); end if;

  -- S8 nobody signed in, no table read directly, nothing callable that should not be; what changed is in the record
  v := '';
  foreach k in array array['public.fin_close_setup(uuid, uuid)', 'public.fin_save_close_setup(uuid, uuid, jsonb)', 'public.fin_save_till(uuid, uuid, uuid, text, bigint, boolean)'] loop
    if has_function_privilege('anon', k, 'execute') then v := v || ' anon ' || k; end if;
    if not has_function_privilege('authenticated', k, 'execute') then v := v || ' closed ' || k; end if;
  end loop;
  if has_function_privilege('authenticated', 'private.fin_closes_days(uuid, date)', 'execute') then v := v || ' closes_days open'; end if;
  foreach k in array array['private.fin_close_settings', 'private.fin_tills'] loop
    r := pg_temp.as_user(uo, 'select count(*) from ' || k); if r not like 'ERR:42501%' then v := v || ' ' || k || ' ' || r; end if;
    if not (select c.relrowsecurity from pg_class c where c.oid = k::regclass) then v := v || ' rls ' || k; end if;
  end loop;
  select string_agg(distinct a.entity_type, ' ' order by a.entity_type) into r from public.audit_logs a where a.organisation_id = org and a.entity_type in ('fin_close_settings', 'fin_tills');
  if r is distinct from 'fin_close_settings fin_tills' then v := v || ' record ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S8' || v); end if;

  -- S5 Finance switched off: refused
  v := '';
  delete from public.organisation_modules where organisation_id = org and module_key = 'finance';
  r := pg_temp.as_user(uo, format('select public.fin_close_setup(%L, %L)', org, loc)); if r not like 'ERR:42501%' then v := v || ' read ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"second_person": true}')); if r not like 'ERR:42501%' then v := v || ' save ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S5' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE CLOSE SETUP TESTS: % of 8 checks passed. Failed: %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE CLOSE SETUP TESTS PASSED (%/8)', passed;
end $t$;
