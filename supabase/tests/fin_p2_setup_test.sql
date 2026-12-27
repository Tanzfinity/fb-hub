-- Taventra Hub · Finance Part 2, 2/9: permissions and settings for payments, purchases and cash flow.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 1.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE PART 2 SETUP TESTS PASSED (5/5)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; r_custom uuid; j jsonb;
  v text; r text; k text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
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
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, uc, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  -- A role of the business's own: everything of Finance but what is new, and pay.
  insert into public.roles (organisation_id, key, name) values (org, 'fin_custom_' || sfx, 'Fin custom') returning id into r_custom;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_custom, x from unnest(array['finance.view', 'finance.manage', 'pay.manage', 'locations.access_all']) x;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, ug, r.id from public.roles r where r.organisation_id = org and r.key = 'general_manager' union all select org, uc, r_custom;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id = ug;

  -- G1 defaults as the plan's table, in the templates and in a new business; nobody else has them; G6 the custom role was not changed
  v := '';
  foreach k in array array['t', 'r'] loop
    select string_agg(x, ' ' order by x) into r from (
      select rtp.role_key || ':' || rtp.permission_key as x from public.role_template_permissions rtp where k = 't' and rtp.permission_key in ('finance.capex', 'finance.approve_capex', 'finance.cash')
      union all select ro.key || ':' || rp.permission_key from public.role_permissions rp join public.roles ro on ro.id = rp.role_id
      where k = 'r' and rp.organisation_id = org and rp.permission_key in ('finance.capex', 'finance.approve_capex', 'finance.cash')) y;
    if r is distinct from 'admin:finance.approve_capex admin:finance.capex admin:finance.cash general_manager:finance.capex owner:finance.approve_capex owner:finance.capex owner:finance.cash'
      then v := v || ' ' || k || ' ' || coalesce(r, 'none') || ';'; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('G1' || v); end if;

  -- G2 one-step sign-in, nobody signed in, another business and a role without finance.manage: refused; unknown settings too
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"payments_from": "2026-04-01"}'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' aal1 ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_save_settings(%L, %L)', org, '{"payments_from": "2026-04-01"}')); if r not like 'ERR:42501%' then v := v || ' other ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_save_settings(%L, %L)', org, '{"payments_from": "2026-04-01"}')); if r not like 'ERR:42501%' then v := v || ' gm ' || r; end if;
  if has_function_privilege('anon', 'public.fin_save_settings(uuid, jsonb)', 'execute') then v := v || ' anon'; end if;
  if has_function_privilege('authenticated', 'private.fin_cash_can(uuid)', 'execute') then v := v || ' cash_can open'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G2' || v); end if;

  -- G3 cash flow: the permission, the whole business and pay, all three, with two steps
  v := '';
  execute $f$ create function pg_temp.cash(p_uid uuid, p_org uuid, p_aal text default 'aal2') returns text language plpgsql as $b$
    begin perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      return private.fin_cash_can(p_org)::text; end $b$ $f$;
  if pg_temp.cash(uo, org) <> 'true' then v := v || ' owner'; end if;
  if pg_temp.cash(uo, org, 'aal1') <> 'false' then v := v || ' aal1'; end if;
  if pg_temp.cash(ub, org) <> 'false' then v := v || ' other business'; end if;
  if pg_temp.cash(uc, org) <> 'false' then v := v || ' without the permission'; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_custom, 'finance.cash');
  if pg_temp.cash(uc, org) <> 'true' then v := v || ' custom with all three'; end if;
  delete from public.role_permissions where role_id = r_custom and permission_key = 'locations.access_all';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id = uc;
  if pg_temp.cash(uc, org) <> 'false' then v := v || ' one property'; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_custom, 'locations.access_all');
  if pg_temp.cash(uc, org) <> 'true' then v := v || ' whole again'; end if;
  delete from public.role_permissions where role_id = r_custom and permission_key = 'pay.manage';
  if pg_temp.cash(uc, org) <> 'false' then v := v || ' without pay'; end if;
  delete from public.organisation_modules where organisation_id = org_b and module_key = 'finance';
  if pg_temp.cash(ub, org_b) <> 'false' then v := v || ' module off'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G3' || v); end if;

  -- G4 the first day of a month, or nothing; both reach the app
  v := '';
  foreach k in array array['{"payments_from": "2026-04-02"}', '{"assets_from": "2026-04-30"}', '{"payments_from": "soon"}', '{"payments_from": "infinity"}', '{"assets_from": "0026-04-01"}'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, k)); if r not like 'ERR:22%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  -- a month that has not begun would call every bill of today settled
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('payments_from', (date_trunc('month', private.org_today(org)) + interval '1 month')::date))); if r not like 'ERR:22023%' then v := v || ' next month ' || r; end if;
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb -> 'settings';
  if j ->> 'payments_from' is not null or not j ? 'payments_from' or not j ? 'assets_from' then v := v || ' before ' || j::text; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"payments_from": "2026-04-01", "assets_from": "2026-01-01"}')); if r <> '' then v := v || ' save ' || r; end if;
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb -> 'settings';
  if j ->> 'payments_from' <> '2026-04-01' or j ->> 'assets_from' <> '2026-01-01' then v := v || ' after ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G4' || v); end if;

  -- G5 while nothing uses them they can change or be taken away, and another setting leaves them alone. (With payments: fin_payments_test.)
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"year_start_month": 4}'));
  r := r || pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"payments_from": null}'));
  select coalesce(s.payments_from::text, '-') || ' ' || s.assets_from || ' ' || s.year_start_month || r into r from private.fin_settings s where s.organisation_id = org;
  if r <> '- 2026-01-01 4' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G5' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE PART 2 SETUP TESTS: % of 5 checks passed. Failed: %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE PART 2 SETUP TESTS PASSED (%/5)', passed;
end $t$;
