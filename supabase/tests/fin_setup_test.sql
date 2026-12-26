-- Taventra Hub · Finance 2/6: set-up, companies, cost lines and who counts each figure.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 2.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE SETUP TESTS PASSED (13/14)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  kept private.fin_settings;
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; d_rc uuid; d_mg uuid; d_sp uuid; d_b uuid;
  co uuid; co_b uuid; ro uuid; v text; r text; j jsonb; k text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); um uuid := gen_random_uuid();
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
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ub, um]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_b);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin kitchen', 'kitchen') returning id into d_kt;

  -- People: ug is the general manager of Site A only; ud is a department manager in its kitchen.
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ug, 'general_manager'), (ud, 'department_manager')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, loc, case when m.user_id = ud then d_kt end
  from public.memberships m where m.organisation_id = org and m.user_id in (ug, ud);

  -- Business A has every module; business B has Finance only. The general manager also manages Finance.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_b, 'module', 'finance', 'manual');
  foreach k in array array['staff', 'rota', 'time_attendance', 'hr_pay', 'stock', 'events', 'maintenance', 'spa', 'finance'] loop
    insert into public.organisation_modules (organisation_id, module_key) values (org, k) on conflict do nothing;
  end loop;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'finance');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, id, 'finance.manage' from public.roles where organisation_id = org and key = 'general_manager';
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin desk', 'reception') returning id into d_rc;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin office', 'management') returning id into d_mg;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin wellness', 'other') returning id into d_sp;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_b, loc_b, 'Fin bar', 'bar') returning id into d_b;
  insert into public.spa_settings (location_id, organisation_id, department_id) values (loc, org, d_sp)
  on conflict (location_id) do update set department_id = excluded.department_id;

  -- S1 what a business starts with
  v := '';
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb;
  if j #>> '{settings,min_pay_group}' <> '5' or j #>> '{settings,pension_bp}' <> '300' or j #>> '{settings,day_ends_at}' <> '05:00'
     or j #>> '{settings,year_start_month}' <> '1' or j #>> '{settings,data_in}' <> 'typed'
     or j #>> '{settings,accounts_in}' is not null or j #>> '{settings,capex_min_pence}' is not null
     or j #>> '{settings,set_up_at}' is not null then v := v || ' settings ' || (j -> 'settings')::text; end if;
  select string_agg(x.key || '=' || (x.value ->> 'owner'), ',' order by x.key) into r
  from jsonb_array_elements(j -> 'locations') l, jsonb_each(l -> 'sources') x where l ->> 'id' = loc::text;
  if r is distinct from 'agency=clock,cleaning=stock,repairs=maintenance,sales_events=events,sales_food_drink=takings,sales_other=takings,sales_rooms=takings,sales_spa=spa,stock=stock,wages=clock' then
    v := v || ' every module: ' || coalesce(r, 'none'); end if;
  select string_agg(d ->> 'area', ',' order by d ->> 'name') into r from jsonb_array_elements(j -> 'departments') d;
  if r is distinct from 'rooms,food_drink,shared,spa' then v := v || ' areas ' || coalesce(r, 'none'); end if;
  if jsonb_array_length(j -> 'lines') < 35 or not (j -> 'lines') @> '[{"key": "rent", "section": "property", "needed": true, "by_area": false}, {"key": "energy", "needed": true}]'
     then v := v || ' lines;'; end if;
  j := pg_temp.as_user(ub, format('select public.fin_setup(%L)', org_b))::jsonb;
  select string_agg(x.key || '=' || (x.value ->> 'owner'), ',' order by x.key) into r
  from jsonb_array_elements(j -> 'locations') l, jsonb_each(l -> 'sources') x;
  if r is distinct from 'agency=bills,cleaning=bills,repairs=bills,sales_events=typed,sales_food_drink=typed,sales_other=typed,sales_rooms=typed,sales_spa=typed,stock=bills,wages=bills' then
    v := v || ' finance only: ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S1' || v); end if;

  -- S2 the pay group is 5 or more; whoever can see pay can bring it back down; saving makes the first company
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"min_pay_group": 4}'));
  if r not like 'ERR:22023%' then v := v || ' 4 accepted ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org,
    '{"min_pay_group": 8, "accounts_in": "sage", "day_ends_at": "04:00", "capex_min_pence": 50000, "set_up": true}'));
  if r like 'ERR%' then v := v || ' 8 refused ' || r; end if;
  foreach k in array array['500', '5', '8'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('min_pay_group', k)));
    if r like 'ERR%' then v := v || ' with pay access ' || k || ' ' || r; end if;
  end loop;
  foreach k in array array['4', ' 4', '0', '-8', '1001'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('min_pay_group', k)));
    if r not like 'ERR:22023%' then v := v || ' with pay access ' || k || ' accepted'; end if;
  end loop;
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb;
  if j #>> '{settings,min_pay_group}' <> '8' or j #>> '{settings,accounts_in}' <> 'sage' or j #>> '{settings,day_ends_at}' <> '04:00'
     or j #>> '{settings,capex_min_pence}' <> '50000' or j #>> '{settings,set_up_at}' is null or j #>> '{settings,data_in}' <> 'typed'
     then v := v || ' saved ' || (j -> 'settings')::text; end if;
  if jsonb_array_length(j -> 'companies') <> 1 or j #>> '{companies,0,name}' <> 'Fin Org A' then v := v || ' company ' || (j -> 'companies')::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S2' || v); end if;
  co := (j #>> '{companies,0,id}')::uuid;

  -- S2b managing Finance is enough to raise it, not to lower it: a lower number shows more pay
  v := '';
  insert into public.roles (organisation_id, key, name) values (org, 'money_' || sfx, 'Money') returning id into ro;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, ro, x from unnest(array['finance.view', 'finance.manage', 'finance.wage_totals', 'locations.access_all']) x;
  insert into public.memberships (organisation_id, user_id, role_id, status) values (org, um, ro, 'active');
  foreach k in array array['7', ' 7', '5', '4'] loop
    r := pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('min_pay_group', k)));
    if r not like 'ERR:22023%' then v := v || ' lowered to ' || k || ' ' || r; end if;
  end loop;
  if r is distinct from 'ERR:22023:Those settings are not valid.' then v := v || ' words for 4 ' || r; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, '{"min_pay_group": 7, "accounts_in": "xero"}'));
  if r <> 'ERR:22023:Only somebody who can see pay can lower this number. It is 8 now.' then v := v || ' words ' || r; end if;
  if (select min_pay_group || accounts_in from private.fin_settings where organisation_id = org) <> '8sage' then v := v || ' saved a part;'; end if;
  foreach k in array array['8', '9'] loop
    r := pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('min_pay_group', k)));
    if r like 'ERR%' then v := v || ' raising to ' || k || ' ' || r; end if;
  end loop;
  -- pay access without two-step sign-in is no pay access
  if pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"min_pay_group": 5}'), 'aal1') not like 'ERR:%' then v := v || ' lowered without two-step;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"min_pay_group": 8}'));
  if r like 'ERR%' then v := v || ' back to 8 ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S2b' || v); end if;

  -- S2c the pension percentage is in every wage total: two months at different percentages, taken from one another, gave one person's pay. So only pay access
  -- changes it, however it is written; the rest stays with whoever manages Finance, also when nothing was ever saved.
  v := '';
  foreach k in array array['{"pension_bp": 400}', '{"pension_bp": " 299"}', '{"pension_bp": 0, "accounts_in": "xero"}'] loop
    r := pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, k));
    if r <> 'ERR:22023:Only somebody who can see pay can change the pension percentage. It is 3% now.' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 400}'), 'aal1') not like 'ERR:%' then v := v || ' without two-step;'; end if;
  if (select pension_bp || accounts_in from private.fin_settings where organisation_id = org) <> '300sage' then v := v || ' saved a part;'; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 300, "day_ends_at": "05:00"}')); if r <> '' then v := v || ' the same ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 450}')); if r <> '' then v := v || ' pay access ' || r; end if;
  if pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 300}')) not like '%It is 4.5%% now.' then v := v || ' back;'; end if;
  perform set_config('request.jwt.claims', '', true);
  select * into kept from private.fin_settings where organisation_id = org; delete from private.fin_settings where organisation_id = org;
  if pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 400}')) not like 'ERR:22023:Only%' then v := v || ' first;'; end if;
  r := pg_temp.as_user(um, format('select public.fin_save_settings(%L, %L)', org, '{"accounts_in": "xero", "min_pay_group": 5, "step_done": "pay", "set_up": true}')); if r <> '' then v := v || ' first set-up ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  if (select pension_bp from private.fin_settings where organisation_id = org) is distinct from 300 then v := v || ' no default;'; end if;
  delete from private.fin_settings where organisation_id = org; insert into private.fin_settings select kept.*;
  if v = '' then passed := passed + 1; else fails := fails || ('S2c' || v); end if;

  -- S3 a manager of one property: their property yes, the business and the other property no
  v := '';
  if pg_temp.as_user(ug, format('select public.fin_save_settings(%L, %L)', org, '{"pension_bp": 400}')) not like 'ERR:42501%' then v := v || ' settings;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_save_company(%L, null, %L, null)', org, 'New Ltd')) not like 'ERR:42501%' then v := v || ' company;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_set_location_company(%L, %L, %L)', org, loc, co)) not like 'ERR:42501%' then v := v || ' company of a property;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'stock', 'bills')) not like 'ERR:42501%' then v := v || ' source of Site Two;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc2, 'rent')) not like 'ERR:42501%' then v := v || ' not used at Site Two;'; end if;
  r := pg_temp.as_user(ug, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'stock', 'bills'));
  if r like 'ERR%' then v := v || ' own source ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, 'rent'));
  if r like 'ERR%' then v := v || ' own not used ' || r; end if;
  j := pg_temp.as_user(ug, format('select public.fin_setup(%L)', org))::jsonb;
  if jsonb_array_length(j -> 'locations') <> 1 or j #>> '{locations,0,id}' <> loc::text or j #>> '{locations,0,sources,stock,owner}' <> 'bills'
     or j #> '{locations,0,not_used}' <> '["rent"]' then v := v || ' what they see ' || (j -> 'locations')::text; end if;
  -- Moving a department between areas would show what its people earn: it needs pay access as well.
  if pg_temp.as_user(ug, format('select public.fin_set_department_area(%L, %L, %L)', org, d_kt, 'shared')) not like 'ERR:42501%' then v := v || ' area without pay access;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_department_area(%L, %L, %L)', org, d_kt, 'events'));
  if r like 'ERR%' or private.fin_department_area(d_kt) <> 'events' then v := v || ' owner area ' || r; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'stock', 'bills'), 'aal1') not like 'ERR:42501%' then v := v || ' aal1;'; end if;
  if pg_temp.as_user(ud, format('select public.fin_setup(%L)', org)) not like 'ERR:42501%' then v := v || ' no permission;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S3' || v); end if;

  -- S4 unknown words
  v := '';
  foreach r in array array[
    format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'sales_lottery', 'takings'),
    format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'stock', 'till'),
    format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'stock', 'events'),
    format('select public.fin_set_source(%L, %L, %L, %L, %L)', org, loc, 'sales_rooms', 'takings', 'mock_epos'),
    format('select public.fin_set_source(%L, %L, %L, %L, %L)', org, loc, 'stock', 'bills', 'square'),
    format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, 'lottery'),
    format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, 'sales_rooms'),
    format('select public.fin_set_department_area(%L, %L, %L)', org, d_kt, 'garden'),
    format('select public.fin_save_settings(%L, %L)', org, '{"accounts_in": "abacus"}'),
    format('select public.fin_save_settings(%L, %L)', org, '{"day_ends_at": "teatime"}'),
    format('select public.fin_save_settings(%L, %L)', org, '{"year_start_month": 13}'),
    format('select public.fin_save_settings(%L, %L)', org, '{"colour": "red"}')] loop
    if pg_temp.as_user(uo, r) not like 'ERR:22023%' then v := v || ' ' || r || ' → ' || pg_temp.as_user(uo, r) || ';'; end if;
  end loop;
  r := pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, %L)', org, loc, 'sales_rooms', 'takings', 'square'));
  if r like 'ERR%' then v := v || ' real provider ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S4' || v); end if;

  -- S5 another business's ids
  v := '';
  co_b := pg_temp.as_user(ub, format('select public.fin_save_company(%L, null, %L, 4)', org_b, 'B Ltd'))::uuid;
  if pg_temp.as_user(ub, format('select public.fin_setup(%L)', org)) not like 'ERR:42501%' then v := v || ' read;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc_b, 'stock', 'bills')) not like 'ERR:42501%' then v := v || ' property;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_location_company(%L, %L, %L)', org, loc, co_b)) not like 'ERR:%' then v := v || ' company;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_company(%L, %L, %L, null)', org, co_b, 'Mine')) not like 'ERR:%' then v := v || ' rename;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_department_area(%L, %L, %L)', org, d_b, 'spa')) not like 'ERR:%' then v := v || ' department;'; end if;
  if exists (select 1 from private.fin_companies where id = co_b and (name <> 'B Ltd' or organisation_id <> org_b)) then v := v || ' changed;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S5' || v); end if;

  -- S6 the audit log has the names of what changed, never the amounts
  v := '';
  if not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_settings'
                 and changes -> 'fields' @> '["min_pay_group", "capex_min_pence"]' and actor_id = uo) then v := v || ' no row;'; end if;
  if exists (select 1 from public.audit_logs where organisation_id = org and entity_type like 'fin_%'
             and ((changes - 'fields') <> '{}' or regexp_replace(changes::text, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') ~ '50000')) then v := v || ' more than names;'; end if;
  select string_agg(c.relname, ', ') into r from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'private' and c.relname like 'fin\_%' and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'select,insert,update,delete');
  if r is not null then v := v || ' reachable ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S6' || v); end if;

  -- S7 who counts a figure has a start: the months before keep theirs; a till can change on any day, a module only from the 1st
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null)', org, loc2, 'stock', 'bills'));
  r := pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, %L)', org, loc2, 'stock', 'stock', '2026-06-01'));
  if r like 'ERR%' then v := v || ' from June ' || r; end if;
  execute format('select string_agg(s.owner, %L order by d) from unnest(array[%L, %L, %L]::date[]) d cross join lateral private.fin_source(%L, %L, %L, d) s',
    ',', '2026-05-01', '2026-06-01', '2026-09-01', org, loc2, 'stock') into r;
  if r is distinct from 'bills,stock,stock' then v := v || ' by month ' || coalesce(r, 'none'); end if;
  if pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, %L)', org, loc2, 'stock', 'bills', '2026-07-15')) not like 'ERR:22023%' then v := v || ' stock from the 15th;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, %L, %L)', org, loc2, 'sales_rooms', 'takings', 'toast', '2026-06-15'));
  if r like 'ERR%' then v := v || ' till from the 15th ' || r; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, %L)', org, loc2, 'stock', 'bills', 'infinity')) not like 'ERR:22023%' then v := v || ' infinity;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S7' || v); end if;

  -- S8 a figure nobody knows never reaches the audit log; how a cost is used is one of three words
  v := '';
  if pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, null, null)', org, loc, repeat('x', 100000))) not like 'ERR:22023%' then v := v || ' long figure;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, %L)', org, loc, 'sales_rooms', 'takings', repeat('x', 100000))) not like 'ERR:22023%' then v := v || ' long provider;'; end if;
  if (select max(length(changes::text)) from public.audit_logs where organisation_id = org and entity_type like 'fin_%') > 500 then v := v || ' long audit row;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, loc, 'rent', 'perhaps')) not like 'ERR:22023%' then v := v || ' perhaps;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, null, %L, %L)', org, 'rent', 'not_used')) not like 'ERR:22023%' then v := v || ' rent of the business itself;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, null, %L, %L)', org, 'tax', 'not_used')); if r like 'ERR%' then v := v || ' no tax ' || r; end if;
  if pg_temp.as_user(ug, format('select public.fin_set_not_used(%L, null, %L, %L)', org, 'tax', 'not_used')) not like 'ERR:42501%' then v := v || ' by a property manager;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, loc2, 'insurance', 'business_wide')); if r like 'ERR%' then v := v || ' covered ' || r; end if;
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb;
  if j -> 'not_used' is distinct from '["tax"]' or not exists (select 1 from jsonb_array_elements(j -> 'locations') l where l ->> 'id' = loc2::text and l -> 'business_wide' = '["insurance"]') then v := v || ' set-up does not say so;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S8' || v); end if;

  -- S9 not used and covered by the business have a first month too: the months before keep what they had
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, loc2, 'rent', 'used'));
  r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, %L)', org, loc2, 'rent', 'not_used', '2026-04-01')); if r like 'ERR%' then v := v || ' from April ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, %L)', org, loc2, 'rent', 'business_wide', '2026-06-01')); if r like 'ERR%' then v := v || ' from June ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, %L)', org, loc2, 'rent', 'used', '2026-08-01')); if r like 'ERR%' then v := v || ' from August ' || r; end if;
  begin
    execute format('select string_agg(private.fin_line_state(%L, %L, %L, d), %L order by d) from unnest(array[%L, %L, %L, %L, %L]::date[]) d', org, loc2, 'rent', ',',
      '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-08-01') into r;
  exception when undefined_function then r := 'no function'; end;
  if r is distinct from 'used,not_used,not_used,business_wide,used' then v := v || ' by month ' || coalesce(r, 'none'); end if;
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb;
  if not exists (select 1 from jsonb_array_elements(j -> 'locations') l where l ->> 'id' = loc2::text
                 and l -> 'line_choices' @> '[{"line": "rent", "state": "not_used", "from_month": "2026-04-01"}, {"line": "rent", "state": "used", "from_month": "2026-08-01"}]') then v := v || ' set-up does not list them;'; end if;
  -- an earlier start replaces the later ones
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, %L, true)', org, loc2, 'rent', 'not_used', '2026-02-01'));
  select count(*) || ' ' || min(state) into r from private.fin_not_used where location_id = loc2 and line = 'rent';
  if r is distinct from '1 not_used' then v := v || ' replaced ' || coalesce(r, 'none'); end if;
  if pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, %L)', org, loc2, 'rent', 'not_used', '2026-02-15')) not like 'ERR:22023%' then v := v || ' from the 15th;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S9' || v); end if;

  -- S10 the set-up can be left and continued: the steps already answered are kept, each once, whoever answers them
  v := '';
  j := pg_temp.as_user(ub, format('select public.fin_setup(%L)', org_b))::jsonb;
  if j #> '{settings,steps_done}' is distinct from '[]' then v := v || ' before the start ' || coalesce(j #>> '{settings,steps_done}', 'none'); end if;
  foreach r in array array['{"year_start_month": 4, "step_done": "year"}', '{"step_done": "sources"}', '{"step_done": "year"}'] loop
    r := pg_temp.as_user(ub, format('select public.fin_save_settings(%L, %L)', org_b, r));
    if r like 'ERR%' then v := v || ' step ' || r; end if;
  end loop;
  j := pg_temp.as_user(ub, format('select public.fin_setup(%L)', org_b))::jsonb;
  if j #> '{settings,steps_done}' is distinct from '["year", "sources"]' or j #>> '{settings,year_start_month}' <> '4' then v := v || ' kept ' || (j -> 'settings')::text; end if;
  if pg_temp.as_user(ub, format('select public.fin_save_settings(%L, %L)', org_b, '{"step_done": "tea"}')) not like 'ERR:22023%' then v := v || ' unknown step;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S10' || v); end if;

  -- S11 a save that would replace choices with a later start lists them, and changes nothing until confirmed
  v := '';
  execute $f$
    create function pg_temp.said(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare d text; m text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      perform set_config('role', 'authenticated', true);
      execute p_sql;
      perform set_config('role', 'none', true);
      return 'saved';
    exception when others then
      get stacked diagnostics d = pg_exception_detail, m = message_text;
      perform set_config('role', 'none', true);
      return sqlstate || ' ' || m || ' ' || coalesce(d, '');
    end $b$ $f$;
  delete from private.fin_sources where location_id = loc2;
  delete from private.fin_not_used where location_id = loc2;
  perform pg_temp.said(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, %L)', org, loc2, 'stock', x.o, x.d)) from (values (1, 'bills', '2026-02-01'), (2, 'stock', '2026-06-01'), (3, 'bills', '2026-09-01')) x(n, o, d);
  -- the choice that starts in the same month is the one being changed
  r := pg_temp.said(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, %L)', org, loc2, 'stock', 'none', '2026-09-01')); if r <> 'saved' then v := v || ' the last one ' || r; end if;
  r := pg_temp.said(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, %L)', org, loc2, 'stock', 'none', '2026-06-01'));
  if r not like '22023 %later%"from": "2026-09-01"%' or r like '%2026-06-01%' then v := v || ' from June ' || r; end if;
  r := pg_temp.said(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'stock', 'bills'));
  if r not like '22023 %later%2026-02-01%2026-06-01%2026-09-01%' then v := v || ' from the beginning ' || r; end if;
  if (select count(*) from private.fin_sources where location_id = loc2 and figure = 'stock') <> 3 then v := v || ' replaced without asking;'; end if;
  r := pg_temp.said(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc2, 'stock', 'bills')); if r <> 'saved' then v := v || ' confirmed ' || r; end if;
  if (select count(*) from private.fin_sources where location_id = loc2 and figure = 'stock') <> 1 then v := v || ' not replaced;'; end if;
  perform pg_temp.said(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, %L)', org, loc2, 'rent', x.o, x.d)) from (values (1, 'not_used', '2026-02-01'), (2, 'business_wide', '2026-06-01')) x(n, o, d);
  r := pg_temp.said(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, loc2, 'rent', 'used'));
  if r not like '22023 %later%2026-02-01%not_used%2026-06-01%business_wide%' then v := v || ' rent ' || r; end if;
  if (select count(*) from private.fin_not_used where location_id = loc2 and line = 'rent') <> 2 then v := v || ' rent replaced without asking;'; end if;
  r := pg_temp.said(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, null, true)', org, loc2, 'rent', 'used')); if r <> 'saved' then v := v || ' rent confirmed ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S11' || v); end if;

  -- S12 a property that closed is named, with its last month, to those who covered it: its months can still have gaps
  v := '';
  update public.locations set archived_at = '2026-10-15' where id = loc2;
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb;
  if exists (select 1 from jsonb_array_elements(j -> 'locations') l where l ->> 'id' = loc2::text) then v := v || ' still open;'; end if;
  if j #>> '{closed_locations,0,id}' is distinct from loc2::text or j #>> '{closed_locations,0,last_month}' is distinct from '2026-10-01'
     or j #> '{closed_locations,0,sources}' is null then v := v || ' closed ' || coalesce((j -> 'closed_locations')::text, 'none'); end if;
  j := pg_temp.as_user(ug, format('select public.fin_setup(%L)', org))::jsonb;
  if j -> 'closed_locations' is distinct from '[]' then v := v || ' for a manager of another property ' || coalesce((j -> 'closed_locations')::text, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S12' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE SETUP TESTS FAILED (%/14): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE SETUP TESTS PASSED (%/14)', passed;
end;
$t$;
