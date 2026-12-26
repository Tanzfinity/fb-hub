-- Taventra Hub · Finance 7/7: accounts from a spreadsheet.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 9.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE IMPORT TESTS PASSED (22/22)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc3 uuid;
  v text; r text; r2 text; k text; m3 date; n bigint; b1 uuid; b2 uuid; passed int := 0; fails text[] := '{}';
  m1 constant date := (date_trunc('month', now()) - interval '4 months')::date;   -- a month that has ended
  m2 constant date := (date_trunc('month', now()) - interval '3 months')::date;
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); up uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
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
  from unnest(array[uo, ug, up, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  -- ug: general manager of Site A, with finance.manage and no pay access. up: the same place, with pay access too.
  insert into public.roles (organisation_id, name, key) values (org, 'Fin manager', 'fin_manager_' || sfx), (org, 'Fin pay manager', 'fin_pay_' || sfx);
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, p from public.roles r cross join unnest(array['finance.view', 'finance.bills', 'finance.manage', 'pay.manage']) p
  where r.organisation_id = org and (r.key = 'fin_pay_' || sfx or (r.key = 'fin_manager_' || sfx and p <> 'pay.manage'));
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ug, 'fin_manager_'), (up, 'fin_pay_')) x(u, k) join public.roles r on r.organisation_id = org and r.key = x.k || sfx;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id in (ug, up);
  -- Finance and the takings only: no HR & Pay module
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', x, 'manual' from unnest(array[org, org_b]) o, unnest(array['finance', 'rota', 'staff']) x on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) select o, x from unnest(array[org, org_b]) o, unnest(array['staff', 'rota', 'finance']) x on conflict do nothing;

  execute $f$
    -- "name amount" pairs as the app sends them: what each account does to the profit, in pence.
    create function pg_temp.accounts(p_month date, p text) returns jsonb language sql as $b$
      select coalesce(jsonb_agg(jsonb_build_object('key', lower(split_part(x, ' ', 1)), 'code', '', 'name', split_part(x, ' ', 1),
        'assumed', x like '% assumed', 'amounts', jsonb_build_object(p_month, split_part(x, ' ', 2)::bigint))), '[]')
      from unnest(string_to_array(p, ', ')) x;
    $b$;
    create function pg_temp.matches(p text) returns jsonb language sql as $b$
      select coalesce(jsonb_agg(jsonb_build_object('key', split_part(x, ' ', 1), 'line', nullif(split_part(x, ' ', 2), 'none'), 'area', nullif(split_part(x, ' ', 3), ''))), '[]')
      from unnest(string_to_array(p, ', ')) x;
    $b$;
    create function pg_temp.imp(p_uid uuid, p_org uuid, p_loc uuid, p_accounts jsonb, p_matches jsonb default '[]', p_seen text default null, p_check boolean default false, p_aal text default 'aal2')
    returns text language plpgsql as $b$
    begin
      return pg_temp.as_user(p_uid, format('select public.fin_import(%L, %L, %L, %L, %L, %L, %L)', p_org, p_loc, 'accounts.xlsx', p_accounts, p_matches, p_seen, p_check), p_aal);
    end $b$;
    -- What the page does: look first, then confirm what was seen.
    create function pg_temp.look(p_uid uuid, p_org uuid, p_loc uuid) returns text language sql as $b$
      select pg_temp.imp(p_uid, p_org, p_loc, '[]', '[]', null, true)::jsonb ->> 'seen'; $b$;
    create function pg_temp.go(p_uid uuid, p_org uuid, p_loc uuid, p_accounts jsonb, p_matches jsonb default '[]') returns text language sql as $b$
      select pg_temp.imp(p_uid, p_org, p_loc, p_accounts, p_matches, pg_temp.look(p_uid, p_org, p_loc)); $b$;
    -- The number of people the wages are for: with an upload, and on what is already in.
    create function pg_temp.go_for(p_uid uuid, p_org uuid, p_loc uuid, p_accounts jsonb, p_matches jsonb, p_people integer) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_import(p_org => %L, p_location => %L, p_file_name => %L, p_accounts => %L, p_matches => %L, p_seen => %L, p_people => %L)',
        p_org, p_loc, 'accounts.xlsx', p_accounts, p_matches, pg_temp.look(p_uid, p_org, p_loc), p_people)); $b$;
    create function pg_temp.people(p_uid uuid, p_org uuid, p_import uuid, p_people integer, p_seen text, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_set_import_people(%L, %L, %L, %L)', p_org, p_import, p_people, p_seen), p_aal); $b$;
    -- The profit and loss as this person reads it: "line amount-or-status", in order.
    create function pg_temp.pl(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_only text default '%') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select coalesce(string_agg(x.line || %L || coalesce(x.amount_pence::text, x.status), %L order by l.sort, x.area, x.location_id nulls first), %L)
        from public.fin_profit_and_loss(%L, %L, %L, %L) x join pg_temp.lines l on l.key = x.line where x.line like %L', ' ', ', ', 'none', p_org, p_loc, p_month, p_month, p_only));
    $b$ $f$;
  create temporary table lines on commit drop as select key, sort from private.fin_lines;
  grant select on pg_temp.lines to authenticated;

  -- Site A: takings and rent in both months; nothing else used
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
  select org, l, m + 4, 'rooms', 'manual', 777700 from unnest(array[m1, m2]) m, unnest(array[loc, loc2]) l;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, l, x)) from unnest(array[loc, loc2]) l, unnest(array['business_rates', 'insurance']) x;
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'name', 'Rent', 'line', 'rent', 'net_pence', 180000, 'from_month', m1)));

  -- I1 nothing is saved before it is confirmed; the check says what would happen
  v := '';
  r := pg_temp.imp(uo, org, loc, pg_temp.accounts(m1, 'rooms 500000, wages -200000'), pg_temp.matches('rooms sales_rooms'), null, true);
  if r like 'ERR%' or r::jsonb #>> '{months,0,state}' <> 'new' or length(r::jsonb ->> 'seen') < 10 then v := v || ' check ' || r; end if;
  if exists (select 1 from private.fin_imports) or exists (select 1 from private.fin_account_map) then v := v || ' something was saved;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I1' || v); end if;

  -- I2 accounts replace the takings and the rent of the month, never beside them; the months around keep theirs
  v := '';
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m1, 'rooms 500000, pay -200000, power -30000, sundry -1500'),
    pg_temp.matches('rooms sales_rooms, pay wages rooms, power energy'));
  if r like 'ERR%' or r::jsonb ->> 'imported' <> '1' then v := v || ' import ' || r; end if;
  r := pg_temp.pl(uo, org, loc, m1); if r <> 'sales_rooms 500000, wages 200000, energy 30000, rent missing, accounts_not_matched 1500' then v := v || ' month ' || r; end if;
  r := pg_temp.pl(uo, org, loc, m2, 'sales_rooms'); if r <> 'sales_rooms 777700' then v := v || ' next month ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I2' || v); end if;

  -- I3 the same file twice changes nothing at all
  v := '';
  select count(*) into n from public.audit_logs where organisation_id = org;
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m1, 'power -30000, rooms 500000, pay -200000, sundry -1500'), pg_temp.matches('rooms sales_rooms'));
  if r like 'ERR%' or r::jsonb ->> 'imported' <> '0' or r::jsonb ->> 'unchanged' <> '1' then v := v || ' again ' || r; end if;
  if (select count(*) from private.fin_imports where organisation_id = org) <> 1 then v := v || ' a second copy;'; end if;
  if (select count(*) from public.audit_logs where organisation_id = org) <> n then v := v || ' audit;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I3' || v); end if;

  -- I4 the match is remembered; a new file replaces the month and the earlier one stays on record
  v := '';
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m1, 'rooms 600000, pay -200000, power -30000'));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pl(uo, org, loc, m1, 'sales_rooms'); if r <> 'sales_rooms 600000' then v := v || ' month ' || r; end if;
  r := pg_temp.as_user(uo, format('select string_agg(status || %L || total_pence, %L order by status) from public.fin_imports(%L, %L)', ' ', ', ', org, loc));
  if r <> 'counts 370000, replaced 268500' then v := v || ' record ' || r; end if;
  if (select count(*) from private.fin_import_rows x join private.fin_imports i on i.id = x.import_id where i.organisation_id = org) <> 7 then v := v || ' rows gone;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I4' || v); end if;

  -- I5 an account matched later counts on its line; taken off, it is "not matched" again; the total stays the same
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('power none'), pg_temp.look(uo, org, loc)));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pl(uo, org, loc, m1); if r <> 'sales_rooms 600000, wages 200000, energy missing, rent missing, accounts_not_matched 30000' then v := v || ' off ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('power energy'), pg_temp.look(uo, org, loc)));
  r := pg_temp.pl(uo, org, loc, m1, 'energy'); if r <> 'energy 30000' then v := v || ' on ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I5' || v); end if;

  -- I6 signs: refunds, a cost given back, an account whose side the file did not say, and one that is left out
  v := '';
  r := pg_temp.go(uo, org, loc2, pg_temp.accounts(m1, 'rooms 1000, refunds -300, laundry 50, tips -200 assumed, bank -9999'),
    pg_temp.matches('rooms sales_rooms, refunds sales_rooms, laundry laundry rooms, tips sales_other, bank left_out'));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pl(uo, org, loc2, m1); if r <> 'sales_rooms 700, sales_other 200, wages missing, wages missing, wages missing, laundry -50, energy missing, rent missing' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(uo, format('select total_pence from public.fin_imports(%L, %L)', org, loc2)); if r <> '950' then v := v || ' total ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I6' || v); end if;

  -- I7 accounts of the whole business: read alone, never added to the properties'
  v := '';
  r := pg_temp.go(uo, org, null, pg_temp.accounts(m1, 'sales 900000, rent -100000'), pg_temp.matches('sales sales_rooms, rent rent'));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pl(uo, org, null, m1); if r <> 'sales_rooms 900000, wages missing, wages missing, energy missing, rent 100000' then v := v || ' whole ' || r; end if;
  r := pg_temp.pl(uo, org, loc, m1, 'sales_rooms'); if r <> 'sales_rooms 600000' then v := v || ' property ' || r; end if;
  r := pg_temp.pl(uo, org, null, m2, 'sales_rooms'); if r <> 'sales_rooms 777700, sales_rooms 777700' then v := v || ' other month ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I7' || v); end if;

  -- I8 a cost in the property's accounts that the business pays too: one has to be chosen
  v := '';
  perform pg_temp.go(uo, org, loc2, pg_temp.accounts(m1, 'rooms 1000, rent -500'), pg_temp.matches('rent rent'));
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, ''rent'', ''business_wide'')', org, loc2));
  r := pg_temp.pl(uo, org, loc2, m1, 'rent'); if r <> 'rent choose_source' then v := v || ' ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, ''rent'', ''used'')', org, loc2));
  r := pg_temp.pl(uo, org, loc2, m1, 'rent'); if r <> 'rent 500' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I8' || v); end if;

  -- I9 pay: no pay access, no import, no match, no names, no amounts, no total
  v := '';
  foreach r in array array[pg_temp.imp(ug, org, loc, '[]', '[]', null, true), pg_temp.imp(ug, org, loc, pg_temp.accounts(m2, 'rooms 1')),
      pg_temp.as_user(ug, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('pay admin'), 'x')),
      pg_temp.as_user(ug, format('select public.fin_remove_import(%L, %L)', org, (select id from private.fin_imports where location_id = loc and month = m1 and ended_at is null)))] loop
    if r not like 'ERR:42501%' then v := v || ' allowed ' || r; end if;
  end loop;
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m1, 'rooms 600000, pay -200000, temps -4000, power -30000, mystery -1234'), pg_temp.matches('temps agency shared'));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  select id into b1 from private.fin_imports where location_id = loc and month = m1 and ended_at is null;
  r := pg_temp.pl(ug, org, loc, m1);
  if r <> 'sales_rooms 600000, wages hidden, wages hidden, agency hidden, energy 30000, rent missing, accounts_not_matched hidden' then v := v || ' month ' || r; end if;
  r := pg_temp.as_user(ug, format('select string_agg(x::text, %L) from public.fin_profit_and_loss(%L, %L, %L, %L) x', ' ', org, loc, m1, m1));
  if regexp_replace(r, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') ~ '(200000|4000|1234)' then v := v || ' amount in ' || r; end if;
  if r !~ 'no_wage_totals' or r !~ 'accounts_not_matched' then v := v || ' no reason;'; end if;
  r := pg_temp.as_user(ug, format('select string_agg(name || %L || amount_pence, %L order by name) from public.fin_import_accounts(%L, %L)', ' ', ', ', org, b1));
  if r <> 'power -30000, rooms 600000' then v := v || ' accounts ' || r; end if;
  r := pg_temp.as_user(ug, format('select string_agg(status || coalesce(total_pence::text, own_pence::text, not_matched::text, accounts::text, file_name, %L) || hidden, %L) from public.fin_imports(%L, %L) where status = %L', ' - ', ', ', org, loc, 'counts'));
  if r <> 'counts - true' then v := v || ' list ' || r; end if;
  if pg_temp.pl(uo, org, loc, m1, 'agency') <> 'agency 4000' then v := v || ' owner cannot see it;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I9' || v); end if;

  -- I10 pay.manage without two-step sign-in is not pay access, and finance.manage is needed too
  v := '';
  if pg_temp.imp(uo, org, loc, pg_temp.accounts(m2, 'rooms 1'), '[]', null, true, 'aal1') not like 'ERR:42501%' then v := v || ' aal1;'; end if;
  if pg_temp.imp(up, org, loc, '[]', '[]', null, true) like 'ERR%' then v := v || ' pay manager refused;'; end if;
  delete from public.role_permissions where permission_key = 'finance.manage' and role_id = (select id from public.roles where organisation_id = org and key = 'fin_pay_' || sfx);
  if pg_temp.imp(up, org, loc, '[]', '[]', null, true) not like 'ERR:42501%' then v := v || ' without manage;'; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'finance.manage' from public.roles where organisation_id = org and key = 'fin_pay_' || sfx;
  if v = '' then passed := passed + 1; else fails := fails || ('I10' || v); end if;

  -- I11 one property is one property: nothing about the others or the whole business
  v := '';
  select id into b1 from private.fin_imports where location_id = loc2 and ended_at is null limit 1;
  foreach r in array array[pg_temp.imp(up, org, loc2, '[]', '[]', null, true), pg_temp.imp(up, org, null, '[]', '[]', null, true),
      pg_temp.as_user(up, format('select count(*) from public.fin_imports(%L, %L)', org, loc2)), pg_temp.as_user(up, format('select count(*) from public.fin_imports(%L, null)', org)),
      pg_temp.as_user(up, format('select count(*) from public.fin_import_accounts(%L, %L)', org, b1)), pg_temp.as_user(up, format('select public.fin_remove_import(%L, %L)', org, b1))] loop
    if r not like 'ERR:42501%' then v := v || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('I11' || v); end if;

  -- I12 another business: no reading, no writing, not even with its own organisation and our ids
  v := '';
  select id into b1 from private.fin_imports where location_id = loc and month = m1 and ended_at is null;
  foreach r in array array[pg_temp.imp(ub, org, loc, '[]', '[]', null, true), pg_temp.imp(ub, org_b, loc, '[]', '[]', null, true),
      pg_temp.as_user(ub, format('select count(*) from public.fin_imports(%L, %L)', org, loc)), pg_temp.as_user(ub, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, '[]', 'x'))] loop
    if r not like 'ERR:42501%' then v := v || ' ' || r; end if;
  end loop;
  r := pg_temp.as_user(ub, format('select public.fin_import_accounts(%L, %L)', org_b, b1)); if r not like 'ERR:22023%' then v := v || ' accounts ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_remove_import(%L, %L)', org_b, b1)); if r not like 'ERR:22023%' then v := v || ' remove ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I12' || v); end if;

  -- I13 nobody touches the tables, and anon can call nothing
  v := '';
  foreach k in array array['fin_imports', 'fin_import_rows', 'fin_account_map'] loop
    if has_table_privilege('authenticated', 'private.' || k, 'select, insert, update, delete') or has_table_privilege('anon', 'private.' || k, 'select, insert, update, delete')
       or not (select relrowsecurity from pg_class where oid = ('private.' || k)::regclass) then v := v || ' ' || k; end if;
  end loop;
  select string_agg(p.proname, ' ') into r from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname in ('public', 'private') and (p.proname like 'fin\_import%' or p.proname like 'fin\_match%' or p.proname like 'fin\_remove%' or p.proname like 'fin\_account%' or p.proname = 'fin_has_accounts')
    and (has_function_privilege('anon', p.oid, 'execute') or (s.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')));
  if r is not null then v := v || ' open: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I13' || v); end if;

  -- I14 a page that is out of date saves nothing: another import or match came first
  v := '';
  r2 := pg_temp.look(uo, org, loc);
  perform pg_temp.go(up, org, loc, pg_temp.accounts(m2, 'rooms 5'));
  if pg_temp.imp(uo, org, loc, pg_temp.accounts(m2, 'rooms 6'), '[]', r2) not like 'ERR:22023%' then v := v || ' import;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('mystery admin'), r2)) not like 'ERR:22023%' then v := v || ' match;'; end if;
  if pg_temp.imp(uo, org, loc, pg_temp.accounts(m2, 'rooms 6')) not like 'ERR:22023%' then v := v || ' without having looked;'; end if;
  -- the very same file needs nothing: it is not an error
  r := pg_temp.imp(uo, org, loc, pg_temp.accounts(m2, 'rooms 5'), '[]', r2); if r like 'ERR%' or r::jsonb ->> 'imported' <> '0' then v := v || ' same ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I14' || v); end if;

  -- I15 a locked month is refused, whole, with the open ones beside it; its figures stay
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, x)) from unnest(array['energy', 'rent']) x;
  r := pg_temp.as_user(uo, format('select public.fin_set_month_status(%L, %L, %L, ''locked'', null, true)', org, loc, m1));
  if r not like 'ERR:22023%' then v := v || ' locked with accounts not matched: ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('mystery admin'), pg_temp.look(uo, org, loc)));
  -- no days without takings are asked about: the takings do not count
  r := pg_temp.as_user(uo, format('select public.fin_set_month_status(%L, %L, %L, ''locked'', null)', org, loc, m1)); if r <> '' then v := v || ' lock ' || r; end if;
  r := pg_temp.imp(uo, org, loc, pg_temp.accounts(m1, 'rooms 1'), '[]', null, true); if r::jsonb #>> '{months,0,state}' is distinct from 'locked' then v := v || ' check ' || r; end if;
  if pg_temp.go(uo, org, loc, pg_temp.accounts(m1, 'rooms 1') || pg_temp.accounts(m2, 'rooms 7')) not like 'ERR:22023:This would change a month that is closed%' then v := v || ' import;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_remove_import(%L, %L)', org, b1)) not like 'ERR:22023%' then v := v || ' remove;'; end if;
  r := pg_temp.pl(uo, org, loc, m2, 'sales_rooms'); if r <> 'sales_rooms 5' then v := v || ' the open month ' || r; end if;
  -- a match changes the open months only; the locked one says that it would be different now
  perform pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('mystery it'), pg_temp.look(uo, org, loc)));
  r := pg_temp.pl(uo, org, loc, m1, 'admin'); if r <> 'admin 1234' then v := v || ' locked figure ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I15' || v); end if;

  -- I16 locked, the pay from the accounts stays hidden, and so does the total
  v := '';
  r := pg_temp.as_user(ug, format('select string_agg(line || coalesce(amount_pence::text, source), %L order by area, line) from public.fin_profit_and_loss(%L, %L, %L, %L) where line in (%L, %L)', ', ', org, loc, m1, m1, 'wages', 'agency'));
  if r !~ '^(wages|agency)no_wage_totals(, (wages|agency)no_wage_totals){2}$' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I16' || v); end if;

  -- I17 taking the accounts away brings Taventra's own records back, and the accounts stay on record
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_remove_import(%L, (select id from public.fin_imports(%L, %L) where month = %L and status = %L))', org, org, loc, m2, 'counts')); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pl(uo, org, loc, m2, 'sales_rooms'); if r <> 'sales_rooms 777700' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(uo, format('select string_agg(status, %L) from public.fin_imports(%L, %L) where month = %L', ',', org, loc, m2)); if r <> 'removed' then v := v || ' record ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I17' || v); end if;

  -- I18 what is refused: months ahead, a closed property, lines and amounts that are not real, tax at a property, too much
  v := '';
  insert into public.locations (organisation_id, name, archived_at) values (org, 'Site Three', (m1 + 10)::timestamptz) returning id into loc3;
  if pg_temp.go(uo, org, loc3, pg_temp.accounts(m2, 'rooms 1')) not like 'ERR:22023%' then v := v || ' closed;'; end if;
  if pg_temp.go(uo, org, loc3, pg_temp.accounts(m1, 'rooms 1')) like 'ERR%' then v := v || ' its last month refused;'; end if;
  if pg_temp.go(uo, org, loc2, pg_temp.accounts((date_trunc('month', now()) + interval '2 months')::date, 'rooms 1')) not like 'ERR:22023%' then v := v || ' ahead;'; end if;
  if pg_temp.go(uo, org, loc2, pg_temp.accounts(m2 + 3, 'rooms 1')) not like 'ERR:22023%' then v := v || ' not a month;'; end if;
  foreach k in array array['rooms memo_waste', 'rooms accounts_not_matched', 'rooms nonsense', 'rooms tax', 'rooms wages', 'rooms wages nowhere'] loop
    if pg_temp.go(uo, org, loc2, pg_temp.accounts(m2, 'rooms 1'), pg_temp.matches(k)) not like 'ERR:22023%' then v := v || ' ' || k || ';'; end if;
  end loop;
  if pg_temp.go(uo, org, loc2, pg_temp.accounts(m2, 'rooms 100000000001')) not like 'ERR:22023%' then v := v || ' amount;'; end if;
  if pg_temp.go(uo, org, loc2, pg_temp.accounts(m2, 'rooms 1, rooms 2')) not like 'ERR:22023%' then v := v || ' twice;'; end if;
  if pg_temp.go(uo, org, loc2, '{"key": 1}') not like 'ERR:22023%' or pg_temp.go(uo, org, loc2, '[{"key": "x", "name": "x", "amounts": {"soon": "much"}}]') not like 'ERR:22023%' then v := v || ' shape;'; end if;
  if pg_temp.go(uo, org, loc2, (select jsonb_agg(jsonb_build_object('key', 'a' || i, 'name', 'a', 'amounts', jsonb_build_object(m2, 1))) from generate_series(1, 5001) i)) not like 'ERR:22023%' then v := v || ' 5001;'; end if;
  if pg_temp.go(up, org, loc, pg_temp.accounts(m2, 'dep -1'), pg_temp.matches('dep depreciation')) not like 'ERR:22023%whole business%account is dep.' then v := v || ' below without the whole business;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I18' || v); end if;

  -- I19 5,000 accounts and a year are saved and read back whole
  v := '';
  r := pg_temp.go(uo, org, loc2, (select jsonb_agg(jsonb_build_object('key', 'a' || i, 'name', 'Account ' || i, 'amounts', jsonb_build_object(m2, 1))) from generate_series(1, 5000) i));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pl(uo, org, loc2, m2, 'accounts_not_matched'); if r <> 'accounts_not_matched -5000' then v := v || ' ' || r; end if;
  -- rows the database has not counted yet must not be compared with every match: 90 seconds for two large uploads
  select string_agg(p.proname, ' ') into r from pg_proc p where p.proname in ('fin_imports', 'fin_import_accounts', 'fin_account_rows', 'fin_import')
    and not coalesce('enable_nestloop=off' = any (p.proconfig), false);
  if r is not null then v := v || ' nested loops: ' || r; end if;
  -- which places use accounts that month: only the person's own places, and nobody else's business
  k := format('select coalesce(string_agg(coalesce(location_id::text, ''business''), '' ''), ''-'') from public.fin_accounts_places(%L, %L)', org, m2);
  r := pg_temp.as_user(uo, k); if position(loc2::text in r) = 0 then v := v || ' places:' || r; end if;
  r := pg_temp.as_user(ug, k); if r like 'ERR%' or position(loc2::text in r) > 0 or r ~ 'business' then v := v || ' places of a manager:' || r; end if;
  if pg_temp.as_user(ub, k) not like 'ERR:42501%' or pg_temp.as_user(uo, k, 'aal1') not like 'ERR:42501%' then v := v || ' places open;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I19' || v); end if;

  -- I20 the log says that accounts were imported and matched: no names, no amounts
  v := '';
  if not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_imports') or not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_account_map') then v := v || ' no entry;'; end if;
  select string_agg(changes::text, ' ') into r from public.audit_logs where organisation_id = org and entity_type in ('fin_imports', 'fin_account_map');
  if r ~ '(rooms|pay|mystery|xlsx|\d{4,})' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I20' || v); end if;

  -- I21 a cost of the whole business on a line that a property's accounts have too: nobody has said that both count
  v := '';
  m3 := (m1 - interval '3 months')::date;
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', null, 'name', 'Rent of the office', 'line', 'rent', 'net_pence', 30000, 'from_month', m3, 'to_month', m3)));
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', null, 'name', 'Food for all', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 700, 'from_month', m3, 'to_month', m3)));
  r := pg_temp.go(uo, org, loc2, pg_temp.accounts(m3, 'rooms 1000, rent -500, wine -90'), pg_temp.matches('rent rent, wine stock_drink food_drink, rooms sales_rooms'));
  if r like 'ERR%' then v := v || ' import ' || r; end if;
  foreach r in array array['- rent choose_source 500, stock_food choose_source -',    -- not asked yet
                           'both rent 30000 500, stock_food choose_source -',        -- two costs: both count
                           'used rent choose_source 500, stock_food choose_source -', -- "used" says nothing about the other one
                           'not_used rent choose_source 500, stock_food choose_source -',
                           'business_wide rent 30000 choose_source, stock_food choose_source -',
                           'both rent 30000 500, stock_food choose_source -'] loop
    if r not like '- %' then
      k := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, ''rent'', %L)', org, loc2, split_part(r, ' ', 1)));
      if k like 'ERR%' then v := v || ' ' || k; end if;
    end if;
    perform pg_temp.pl(uo, org, null, m3);
    select string_agg(b.line || ' ' || coalesce(b.amount_pence::text, b.status) || ' ' || coalesce((select coalesce(o.amount_pence::text, o.status) from private.fin_month_rows o
             where o.location_id = loc2 and o.month = m3 and o.line = b.line), '-'), ', ' order by b.line) into k
    from private.fin_month_rows b where b.organisation_id = org and b.location_id is null and b.month = m3;
    if k is distinct from substr(r, strpos(r, ' ') + 1) then v := v || ' ' || split_part(r, ' ', 1) || ': ' || coalesce(k, 'nothing'); end if;
  end loop;
  if (select string_agg(distinct b.source, ',') from private.fin_month_rows b where b.organisation_id = org and b.location_id is null and b.month = m3 and b.status = 'choose_source')
     is distinct from 'business_and_accounts' then v := v || ' source;'; end if;
  -- the other way out: the account is left out
  perform pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc2, pg_temp.matches('wine left_out'), pg_temp.look(uo, org, loc2)));
  perform pg_temp.pl(uo, org, null, m3);
  if not exists (select 1 from private.fin_month_rows b where b.organisation_id = org and b.location_id is null and b.month = m3 and b.line = 'stock_food' and b.amount_pence = 700) then v := v || ' left out;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I21' || v); end if;

  -- I22 a refused match names its account
  v := '';
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m2, 'corporationtax -1'), pg_temp.matches('corporationtax tax'));
  if r not like 'ERR:22023%corporationtax%' then v := v || ' tax ' || r; end if;
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m2, 'odd -1'), pg_temp.matches('odd wages'));
  if r not like 'ERR:22023%odd%' then v := v || ' area ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I22' || v); end if;

  -- I23 the same question for pay: answered only by somebody who sees pay, and the answer shows no pay to the others
  v := '';
  m3 := (m1 - interval '4 months')::date;
  foreach r in array array['wages 41234', 'agency 5678'] loop
    k := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
      jsonb_build_object('location_id', null, 'name', 'Head office', 'line', split_part(r, ' ', 1), 'area', 'shared', 'net_pence', split_part(r, ' ', 2)::int, 'from_month', m3, 'to_month', m3)));
    if k like 'ERR%' then v := v || ' cost ' || k; end if;
  end loop;
  r := pg_temp.go(uo, org, loc2, pg_temp.accounts(m3, 'rooms 1000, staff -500, temps -90'), pg_temp.matches('rooms sales_rooms, staff wages shared, temps agency shared'));
  if r like 'ERR%' then v := v || ' import ' || r; end if;
  perform pg_temp.pl(uo, org, null, m3);
  if (select count(*) from private.fin_month_rows b where b.organisation_id = org and b.location_id is null and b.month = m3
      and b.line in ('wages', 'agency') and b.source = 'business_and_accounts') <> 2 then v := v || ' not asked;'; end if;
  -- the same person, without the permission to see pay
  delete from public.role_permissions p using public.memberships m where m.user_id = uo and p.role_id = m.role_id and p.permission_key = 'pay.manage';
  foreach k in array array['wages', 'employer_costs', 'agency'] loop
    r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''both'')', org, loc2, k));
    if r not like 'ERR:42501%' then v := v || ' without pay access ' || k || ' ' || r; end if;
  end loop;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, 'pay.manage' from public.memberships m where m.user_id = uo and m.organisation_id = org;
  foreach k in array array['wages', 'employer_costs', 'agency'] loop
    r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc2, k));
    if r not like 'ERR:22023%' then v := v || ' not used ' || k || ' ' || r; end if;
    r := pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''both'')', org, loc2, k));
    if r like 'ERR%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  perform pg_temp.pl(uo, org, null, m3);
  if (select string_agg(b.line || ' ' || coalesce(b.amount_pence::text, b.status), ', ' order by b.line) from private.fin_month_rows b
      where b.organisation_id = org and b.location_id is null and b.month = m3 and b.line in ('wages', 'agency')) is distinct from 'agency 5678, wages 41234' then v := v || ' both do not count;'; end if;
  delete from public.role_permissions p using public.memberships m where m.user_id = uo and p.role_id = m.role_id and p.permission_key = 'pay.manage';
  r := pg_temp.as_user(uo, format('select string_agg(x::text, %L) from public.fin_profit_and_loss(%L, null, %L, %L) x', ' ', org, m3, m3));
  if r !~ 'wages' or r !~ 'hidden' then v := v || ' statement ' || r; end if;
  if regexp_replace(r, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') ~ '(41234|46912|42234|500[^0-9])' then v := v || ' pay in ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I23' || v); end if;

  -- I24 "See wage totals" and accounts that hold wages: one total for the property, once somebody said that they are for five
  -- people, and nothing while an account is not matched. It opens no import.
  v := '';
  m3 := '2026-06-01';   -- a month with published employer figures, before every other month here
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, 'pay.manage' from public.memberships m where m.user_id = uo and m.organisation_id = org;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, 'finance.wage_totals' from public.memberships m where m.user_id = ug and m.organisation_id = org;
  execute $f$
    create function pg_temp.staff(p_org uuid, p_loc uuid, p_n integer) returns void language plpgsql as $b$
    declare u uuid; m uuid;
    begin
      for i in 1..p_n loop
        u := gen_random_uuid();
        insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
        values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fini-' || u || '@example.test', now(), now(), now());
        insert into public.memberships (organisation_id, user_id, role_id, starts_on) select p_org, u, r.id, '2024-01-01' from public.roles r where r.organisation_id = p_org and r.key = 'team_member' returning id into m;
        if p_loc is not null then insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary) values (p_org, m, p_loc, true); end if;
        insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (p_org, m, 'salary', 1200000, '2024-01-01');
      end loop;
    end $b$;
    create function pg_temp.no_pay(p_loc uuid, p_month date) returns void language sql as $b$
      update private.fin_imports set ended_at = now() where location_id = p_loc and month = p_month and ended_at is null;
      delete from private.pay_rates p using public.employee_assignments ea where ea.membership_id = p.membership_id and ea.location_id = p_loc;
    $b$;
    create function pg_temp.pay_of(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language plpgsql as $b$
    begin
      perform private.fin_work_out_month(p_org, z.location_id, z.month) from private.fin_scope(p_org, p_loc, p_month, p_month) z;
      return pg_temp.as_user(p_uid, format('select string_agg(area || %L || coalesce(amount_pence::text, source), %L order by area, line) from public.fin_profit_and_loss(%L, %L, %L, %L) where line in (%L, %L)', ' ', ', ', p_org, p_loc, p_month, p_month, 'wages', 'accounts_not_matched'));
    end $b$ $f$;
  -- the clock and pay are what counts wages at the other property
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', x, 'manual' from unnest(array['time_attendance', 'hr_pay']) x;
  insert into public.organisation_modules (organisation_id, module_key) select org, x from unnest(array['time_attendance', 'hr_pay']) x on conflict do nothing;
  perform pg_temp.staff(org, loc, 4);
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m3, 'rooms 900000, pay -500000, other -4321'), pg_temp.matches('rooms sales_rooms, pay wages rooms')); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all accounts_not_matched, rooms accounts_not_matched, shared accounts_not_matched' then v := v || ' not matched: ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('other energy'), pg_temp.look(uo, org, loc))); if r like 'ERR%' then v := v || ' match ' || r; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all people_not_entered, rooms accounts_pay' then v := v || ' four: ' || r; end if;
  -- five people known from the records say nothing about who is in the account
  perform pg_temp.staff(org, loc, 1);
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all people_not_entered, rooms accounts_pay' then v := v || ' five known: ' || r; end if;
  r := pg_temp.go_for(uo, org, loc, pg_temp.accounts(m3, 'rooms 900000, pay -500000, other -4321'), '[]', 5); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all 500000, rooms accounts_pay' then v := v || ' five: ' || r; end if;
  if pg_temp.imp(ug, org, loc, '[]', '[]', null, true) not like 'ERR:42501%' then v := v || ' import opened;'; end if;
  select id into b1 from private.fin_imports where location_id = loc and month = m3 and ended_at is null;
  r := pg_temp.as_user(ug, format('select string_agg(x::text, %L) from public.fin_import_accounts(%L, %L) x', ' ', org, b1)) || pg_temp.as_user(ug, format('select string_agg(x::text, %L) from public.fin_imports(%L, %L) x', ' ', org, loc));
  if r ~ '500000' or r ~ '395679' then v := v || ' amount in the import list;'; end if;
  -- The accounts of the whole business show their pay only while no property has any pay recorded, shown or not: the difference
  -- between the two could be somebody's pay, and whether a property shows its pay can be changed by the reader.
  r := pg_temp.go_for(uo, org, null, pg_temp.accounts(m3, 'sales 2000000, pay -1600000'), pg_temp.matches('sales sales_rooms, pay wages shared'), 11); if r like 'ERR%' then v := v || ' ' || r; end if;
  delete from public.role_permissions p using public.memberships m where m.user_id = uo and p.role_id = m.role_id and p.permission_key = 'pay.manage';
  update public.locations set archived_at = '2026-01-15' where id = loc3;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' one property shows: ' || r; end if;
  r := pg_temp.pay_of(uo, org, loc, m3); if r <> 'all 500000, rooms accounts_pay' then v := v || ' that property alone: ' || r; end if;
  -- shown or not makes no difference: not with a higher limit, and not with no number for the property
  update private.fin_settings set min_pay_group = 50 where organisation_id = org;
  if not found then insert into private.fin_settings (organisation_id, min_pay_group) values (org, 50); end if;
  update private.fin_imports set people = 60 where location_id is null and organisation_id = org and month = m3 and ended_at is null;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' limit raised: ' || r; end if;
  r := pg_temp.pay_of(uo, org, loc, m3); if r <> 'all few_people, rooms accounts_pay' then v := v || ' limit raised, property: ' || r; end if;
  update private.fin_settings set min_pay_group = 5 where organisation_id = org;
  update private.fin_imports set people = 11 where location_id is null and organisation_id = org and month = m3 and ended_at is null;
  update private.fin_imports set people = null where location_id = loc and month = m3 and ended_at is null;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' no number: ' || r; end if;
  -- a property with nobody, or with people and no amount of pay, hides nothing (undone below)
  begin
    perform pg_temp.no_pay(loc, m3);
    delete from private.fin_pay_months where organisation_id = org;   -- as if no property ever had pay in it (I26)
    delete from private.pay_rates where organisation_id = org;        -- nor anybody a rate (I27)
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all 1600000, shared accounts_pay' then v := v || ' no pay anywhere: ' || r; end if;
    -- one person of the business without a property is a group like a property
    perform pg_temp.staff(org, null, 1);
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' one without a property: ' || r; end if;
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null; end;
  -- five people by the clock at the other property, one of them for one shift: with and without that shift
  begin
    perform pg_temp.no_pay(loc, m3), pg_temp.staff(org, loc2, 5);
    select ea.membership_id into b2 from public.employee_assignments ea where ea.location_id = loc2 order by 1 limit 1;
    update private.pay_rates set pay_type = 'hourly', amount_pence = 1500 where membership_id = b2;
    insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status) values (org, loc2, b2, m3 + interval '3 days 9 hours', m3 + interval '3 days 19 hours', 'manager', 'approved');
    r := pg_temp.pay_of(uo, org, loc2, m3); if r !~ '[0-9]{6}' then v := v || ' five shown: ' || r; end if;
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' five by the clock: ' || r; end if;
    -- nobody can cost the shift: no amount for the part, and the pay of the others is still recorded
    delete from private.pay_rates where membership_id = b2;
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' one without a rate: ' || r; end if;
    delete from public.time_entries where membership_id = b2;
    update public.memberships set status = 'suspended' where id = b2;
    delete from public.employee_assignments where membership_id = b2;
    r := pg_temp.pay_of(uo, org, loc2, m3); if r <> 'shared few_people, all few_people' and r !~ 'few_people' then v := v || ' four not hidden: ' || r; end if;
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' one shift removed: ' || r; end if;
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null; end;
  perform pg_temp.staff(org, loc2, 3), pg_temp.staff(org, null, 1);
  -- the number of the business's own accounts still counts on top
  update private.fin_imports set people = 4 where location_id is null and organisation_id = org and month = m3 and ended_at is null;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all few_people, shared accounts_pay' then v := v || ' for four: ' || r; end if;
  update private.fin_imports set people = 11 where location_id is null and organisation_id = org and month = m3 and ended_at is null;
  -- five costed people at the other property, by the clock
  perform pg_temp.staff(org, loc2, 2);
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' five by the clock: ' || r; end if;
  -- the reviews' people, all in the business accounts alone: one more with no rate and no hours, then with hours, and a
  -- third property where wages are typed and nothing is typed yet
  perform pg_temp.staff(org, loc2, 1);
  select m.id into b2 from public.memberships m join public.employee_assignments ea on ea.membership_id = m.id where ea.location_id = loc2 order by m.id limit 1;
  delete from private.pay_rates where membership_id = b2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Kitchen two', 'kitchen') returning id into b1;
  update public.employee_assignments set department_id = b1 where membership_id = b2;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' no rate and no hours: ' || r; end if;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status) values (org, loc2, b2, m3 + interval '3 days 9 hours', m3 + interval '3 days 19 hours', 'manager', 'approved');
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' no rate: ' || r; end if;
  insert into public.locations (organisation_id, name) values (org, 'Site Four') returning id into b1;
  perform private.fin_mark_stale(org, true, null, null, null);
  insert into private.fin_sources (organisation_id, location_id, figure, owner, from_day) values (org, b1, 'wages', 'bills', '2000-01-01');
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' nothing typed: ' || r; end if;
  -- pay in the profit of the whole business goes the same way, and a typed wage of the business itself
  if pg_temp.as_user(uo, format('select count(*) from public.fin_profit_and_loss(%L, null, %L, %L) where amount_pence = 1600000', org, m3, m3)) <> '0' then v := v || ' amount in another row;'; end if;
  perform private.fin_work_out_month(org, null, m3);
  if (select string_agg(h.area || ' ' || coalesce(h.amount_pence::text, h.source), ', ' order by h.area) from private.fin_hide_pay(array[row(null, m3, 'shared', 'wages', 700, 'ok', 'typed')::private.fin_row], array_fill(null::integer, array[65]) || 9, 5, true, true) h) <> 'all property_pay_recorded, shared typed_pay' then v := v || ' typed for the business;'; end if;
  -- a locked property beside an open business month, both locked, and a locked business beside an open property
  perform private.fin_work_out_month(org, loc2, m3);
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, pay_people)
  select org, x.l, m3, 1, 'locked', (select jsonb_agg(to_jsonb(y)) from private.fin_rows_of(org, x.l, m3) y), run.pay_people
  from unnest(array[loc2]) x(l) join private.fin_month_runs run on run.organisation_id = org and run.location_id = x.l and run.month = m3;
  delete from private.pay_rates p using public.employee_assignments ea where ea.membership_id = p.membership_id and ea.location_id = loc2;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' property locked: ' || r; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, pay_people)
  select org, null, m3, 1, 'locked', (select jsonb_agg(to_jsonb(y)) from private.fin_rows_of(org, null, m3) y), run.pay_people
  from private.fin_month_runs run where run.organisation_id = org and run.location_id is null and run.month = m3;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' both locked: ' || r; end if;
  -- nothing left in any property's records: the locked copy of one still counts, and nothing does once it is open again
  begin
    perform pg_temp.no_pay(loc, m3);
    delete from private.pay_rates p using public.memberships m where m.id = p.membership_id and m.organisation_id = org and not exists (select 1 from public.employee_assignments ea where ea.membership_id = m.id);
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' kept by the lock: ' || r; end if;
    insert into private.fin_months (organisation_id, location_id, month, version, status, reason) values (org, loc2, m3, 2, 'open', 'again');
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' in the locked business: ' || r; end if;
    insert into private.fin_months (organisation_id, location_id, month, version, status, reason) values (org, null, m3, 2, 'open', 'again');
    delete from private.fin_pay_months where organisation_id = org;
    delete from private.pay_rates where organisation_id = org;
    r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all 1600000, shared accounts_pay' then v := v || ' nothing left: ' || r; end if;
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null; end;
  update private.fin_imports set people = 5 where location_id = loc and month = m3 and ended_at is null;
  r := pg_temp.pay_of(uo, org, null, m3); if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' business locked: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I24' || v); end if;

  -- I25 the number of people belongs to the import: who may give it, what refuses it, and what takes it away again
  v := '';
  m3 := '2026-05-01';
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, 'pay.manage' from public.memberships m where m.user_id = uo and m.organisation_id = org;
  -- the director's account alone, at a property with five known people
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m3, 'rooms 900000, director -313131, cooks -800000'), pg_temp.matches('director wages shared, cooks left_out')); if r like 'ERR%' then v := v || ' ' || r; end if;
  select id into b1 from private.fin_imports where location_id = loc and month = m3 and ended_at is null;
  k := pg_temp.look(uo, org, loc);
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all people_not_entered, shared accounts_pay' then v := v || ' empty: ' || r; end if;
  r := pg_temp.people(ug, org, b1, 9, k); if r not like 'ERR:42501%' then v := v || ' without pay access ' || r; end if;
  r := pg_temp.people(uo, org, b1, 9, k, 'aal1'); if r not like 'ERR:42501%' then v := v || ' aal1 ' || r; end if;
  r := pg_temp.people(ub, org, b1, 9, k); if r not like 'ERR:42501%' then v := v || ' other business ' || r; end if;
  if pg_temp.people(ub, org_b, b1, 9, k) not like 'ERR:22023%' then v := v || ' other business''s import;'; end if;
  foreach n in array array[0, -1, 100001] loop
    if pg_temp.people(uo, org, b1, n::integer, k) not like 'ERR:22023%' then v := v || ' ' || n || ' people;'; end if;
    if pg_temp.go_for(uo, org, loc, pg_temp.accounts(m3, 'rooms 1'), '[]', n::integer) not like 'ERR:22023%' then v := v || ' upload for ' || n || ';'; end if;
  end loop;
  if pg_temp.people(uo, org, b1, 9, 'an old page') not like 'ERR:22023%' then v := v || ' old page;'; end if;
  r := pg_temp.people(uo, org, b1, 1, k); if r like 'ERR%' then v := v || ' one ' || r; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all few_people, shared accounts_pay' then v := v || ' one: ' || r; end if;
  if pg_temp.people(uo, org, b1, 9, k) not like 'ERR:22023%' then v := v || ' somebody else saved a number first;'; end if;
  -- the cooks go in as wages too, and the number is corrected; it is read back by pay access only, and the audit has no amounts
  r := pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('cooks wages food_drink'), pg_temp.look(uo, org, loc))); if r like 'ERR%' then v := v || ' cooks ' || r; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all few_people, food_drink accounts_pay, shared accounts_pay' then v := v || ' still one: ' || r; end if;
  r := pg_temp.people(uo, org, b1, 9, pg_temp.look(uo, org, loc)); if r like 'ERR%' then v := v || ' nine ' || r; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all 1113131, food_drink accounts_pay, shared accounts_pay' then v := v || ' nine: ' || r; end if;
  r := pg_temp.as_user(uo, format('select people from public.fin_imports(%L, %L) where id = %L', org, loc, b1)) || '/' || pg_temp.as_user(ug, format('select people from public.fin_imports(%L, %L) where id = %L', org, loc, b1)); if r <> '9/' then v := v || ' read back ' || r; end if;
  if (select string_agg(a.changes::text, ' ') from public.audit_logs a where a.entity_id = b1 and a.changes::text ~ 'people') <> '{"fields": ["people"]} {"fields": ["people"]}' then v := v || ' audit;'; end if;
  -- the same file again keeps it; a new number with the same file is saved
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m3, 'rooms 900000, director -313131, cooks -800000')); if (select people from private.fin_imports where id = b1) is distinct from 9 then v := v || ' same file ' || r; end if;
  r := pg_temp.go_for(uo, org, loc, pg_temp.accounts(m3, 'rooms 900000, director -313131, cooks -800000'), '[]', 8); if (select people from private.fin_imports where id = b1) is distinct from 8 then v := v || ' same file, eight ' || r; end if;
  -- a locked month keeps the count that was locked, and refuses another one
  perform private.fin_work_out_month(org, loc, m3);
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, pay_people)
  select org, loc, m3, 1, 'locked', (select jsonb_agg(to_jsonb(x)) from private.fin_rows_of(org, loc, m3) x), run.pay_people from private.fin_month_runs run where run.organisation_id = org and run.location_id = loc and run.month = m3;
  r := pg_temp.people(uo, org, b1, 2, pg_temp.look(uo, org, loc)); if r not like 'ERR:22023%' then v := v || ' locked ' || r; end if;
  -- taken away from the wages, the cooks no longer cover for the director: the number goes, the locked month stays
  r := pg_temp.as_user(uo, format('select public.fin_match_accounts(%L, %L, %L, %L)', org, loc, pg_temp.matches('cooks other_shared'), pg_temp.look(uo, org, loc))); if r like 'ERR%' then v := v || ' away ' || r; end if;
  if (select people from private.fin_imports where id = b1) is not null then v := v || ' number kept;'; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all 1113131, food_drink accounts_pay, shared accounts_pay' then v := v || ' locked shows ' || r; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, reason) values (org, loc, m3, 2, 'open', 'again');
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all people_not_entered, shared accounts_pay' then v := v || ' reopened ' || r; end if;
  -- a new file starts without a number; one without wages has nothing to give a number for
  r := pg_temp.people(uo, org, b1, 9, pg_temp.look(uo, org, loc)); if r like 'ERR%' then v := v || ' again ' || r; end if;
  r := pg_temp.go(uo, org, loc, pg_temp.accounts(m3, 'rooms 900000, director -313132')); if r like 'ERR%' then v := v || ' new file ' || r; end if;
  r := pg_temp.pay_of(ug, org, loc, m3); if r <> 'all people_not_entered, shared accounts_pay' then v := v || ' new file: ' || r; end if;
  r := pg_temp.go_for(uo, org, loc, pg_temp.accounts(m3, 'rooms 900000, temps -5000'), pg_temp.matches('temps agency shared'), 9); if r like 'ERR%' then v := v || ' temps ' || r; end if;
  select id into b1 from private.fin_imports where location_id = loc and month = m3 and ended_at is null;
  if (select people from private.fin_imports where id = b1) is not null then v := v || ' a number without wages;'; end if;
  if pg_temp.people(uo, org, b1, 9, pg_temp.look(uo, org, loc)) not like 'ERR:22023%' then v := v || ' nothing to give it for;'; end if;
  r := pg_temp.as_user(ug, format('select string_agg(line || %L || source, %L order by area) from public.fin_profit_and_loss(%L, %L, %L, %L) where status = %L', ' ', ', ', org, loc, m3, m3, 'hidden')); if r <> 'wages accounts_agency, agency accounts_pay' then v := v || ' agency only: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I25' || v); end if;

  -- I26 once a property had pay in a month, the business's own pay stays hidden there for readers without pay access: they can
  -- move the last start date and the last hours away with their own permissions, and back afterwards
  v := '';
  m3 := '2026-07-01';
  r := pg_temp.go_for(uo, org, null, pg_temp.accounts(m3, 'sales 2000000, pay -1600000'), '[]', 11); if r like 'ERR%' then v := v || ' ' || r; end if;
  delete from public.role_permissions p using public.memberships m where m.user_id = uo and p.role_id = m.role_id and p.permission_key = 'pay.manage';
  -- one salaried person, and one paid by the hour with one shift; nobody else
  delete from private.pay_rates where organisation_id = org;
  perform pg_temp.staff(org, loc2, 1);
  select p.membership_id into b1 from private.pay_rates p where p.organisation_id = org;
  perform pg_temp.staff(org, loc2, 1);
  select p.membership_id into b2 from private.pay_rates p where p.organisation_id = org and p.membership_id <> b1;
  update private.pay_rates set pay_type = 'hourly', amount_pence = 1500 where membership_id = b2;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status) values (org, loc2, b2, m3 + interval '3 days 9 hours', m3 + interval '3 days 19 hours', 'manager', 'completed');
  r := pg_temp.pay_of(uo, org, null, m3); if r not like 'all property_pay_recorded, shared accounts_pay%' then v := v || ' before: ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.set_member_dates(%L, %L, null)', b1, '2026-09-01')); if r <> 'saved' then v := v || ' dates ' || r; end if;
  r := pg_temp.as_user(uo, format('with x as (update public.time_entries set clock_in_at = clock_in_at + interval %L, clock_out_at = clock_out_at + interval %L where membership_id = %L returning 1) select count(*) from x', '92 days', '92 days', b2)); if r <> '1' then v := v || ' hours ' || r; end if;
  r := pg_temp.pay_of(uo, org, null, m3);
  if (select pay_people[67] from private.fin_month_runs where location_id = loc2 and month = m3) <> 0 then v := v || ' still pay at the property;'; end if;
  if r <> 'all property_pay_recorded, shared accounts_pay' then v := v || ' moved away: ' || r; end if;
  if pg_temp.as_user(uo, format('select count(*) from public.fin_profit_and_loss(%L, null, %L, %L) where amount_pence = 1600000', org, m3, m3)) <> '0' then v := v || ' amount;'; end if;
  -- only the fact is kept, no browser reaches it, and pay access still reads everything
  if (select string_agg(a.attname, ' ' order by a.attnum) from pg_attribute a where a.attrelid = 'private.fin_pay_months'::regclass and a.attnum > 0) <> 'organisation_id month' then v := v || ' more is kept;'; end if;
  if pg_temp.as_user(uo, 'delete from private.fin_pay_months returning 1') not like 'ERR:42501%' then v := v || ' can be cleared;'; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, 'pay.manage' from public.memberships m where m.user_id = uo and m.organisation_id = org;
  r := pg_temp.pay_of(uo, org, null, m3); if r not like '%1600000%' then v := v || ' pay access: ' || r; end if;
  -- a month in which no property ever had pay shows it to the others
  if exists (select 1 from private.fin_pay_months where organisation_id = org_b) then v := v || ' other business;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I26' || v); end if;

  -- I27 nor does moving somebody away before the very first look open it: a rate in force that month is enough
  v := '';
  m3 := '2026-09-01';
  r := pg_temp.go_for(uo, org, null, pg_temp.accounts(m3, 'sales 2000000, pay -1600000'), '[]', 11); if r like 'ERR%' then v := v || ' ' || r; end if;
  delete from public.role_permissions p using public.memberships m where m.user_id = uo and p.role_id = m.role_id and p.permission_key = 'pay.manage';
  delete from public.time_entries where organisation_id = org; delete from private.pay_rates where organisation_id = org;
  perform pg_temp.no_pay(loc, m3), pg_temp.no_pay(loc2, m3);
  perform pg_temp.staff(org, loc2, 1);
  select p.membership_id into b1 from private.pay_rates p where p.organisation_id = org;
  r := pg_temp.as_user(uo, format('select public.set_member_dates(%L, %L, null)', b1, '2026-10-15')); if r <> 'saved' then v := v || ' dates ' || r; end if;
  delete from private.fin_pay_months where organisation_id = org and month = m3;
  r := pg_temp.pay_of(uo, org, null, m3); if r not like 'all property_pay_recorded, shared accounts_pay%' then v := v || ' first look: ' || r; end if;
  if exists (select 1 from private.fin_pay_months where organisation_id = org and month = m3) then v := v || ' the test proves nothing;'; end if;
  -- a rate that starts later says nothing about this month
  update private.pay_rates set effective_from = '2026-10-01' where organisation_id = org;
  r := pg_temp.pay_of(uo, org, null, m3); if r !~ '^all [0-9]{7}' then v := v || ' a later rate: ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, 'pay.manage' from public.memberships m where m.user_id = uo and m.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('I27' || v); end if;

  if cardinality(fails) = 0 then raise exception 'FINANCE IMPORT TESTS PASSED (%/27)', passed;
  else raise exception 'FINANCE IMPORT: %/27 passed. FAILED: %', passed, array_to_string(fails, ' || '); end if;
end;
$t$;
