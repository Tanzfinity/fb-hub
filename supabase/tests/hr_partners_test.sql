-- Taventra Hub · What may leave to a company that HR works with (plan "HR: the 7 pillars", task 23; migrations 20270117080100 and 080200).
-- Self-rolling-back. success → "HR PARTNERS TESTS PASSED (11/11)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); fails text[] := '{}'; npass int := 0; q text; q2 text; n int; j jsonb; k record; b uuid; run uuid;
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  org uuid; orgz uuid; loc uuid; loc2 uuid; m1 uuid; m2 uuid; m3 uuid; mz uuid; run_h uuid; run_all uuid; run_z uuid; c1 uuid; c2 uuid; cz uuid;
begin
  -- F0 The companies known today are practice ones, all switched off, and no field for a bank account can exist.
  select count(*) into n from private.integration_providers where private.hr_partner_kind_ok(kind) and is_mock and not enabled and supports_sending;
  begin insert into private.hr_partner_shape values ('payroll', 'out', 'bank_account', 99, 'ordinary', 'pay.manage', 'text'); q := 'added'; exception when check_violation then q := 'refused'; end;
  if n = 5 and q = 'refused' and not exists (select 1 from private.integration_providers where private.hr_partner_kind_ok(kind) and not is_mock) then npass := npass + 1; else fails := fails || format('F0 %s %s', n, q); end if;
  execute $f$create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
      perform set_config('role', 'authenticated', true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  execute $f$create function pg_temp.srv(p_sql text) returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
      perform set_config('role', 'service_role', true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pc-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uh, ul, ui, up, u1, u2, u3, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.r(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'PC A', 'pc-a-' || sfx))::uuid;
  orgz := pg_temp.r(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel Z'')', 'PC Z', 'pc-z-' || sfx))::uuid;
  update public.profiles p set full_name = y.n, preferred_name = null from (values (uo, 'Olga Owner'), (uh, 'Hana Payroll'), (ul, 'Lena Limited'), (ui, 'Ivan Links'), (up, 'Pat Payonly'), (u1, 'Ada One'), (u2, 'Ben Two'), (u3, 'Cy Three'), (uz, 'Zed Other')) y(u, n) where p.id = y.u;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', x.key, 'manual' from public.modules x, unnest(array[org, orgz]) o where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select o, x.key from public.modules x, unnest(array[org, orgz]) o where x.status = 'available' on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  -- full: everything, everywhere. part: the same at the hotel only. links: connections alone. pay: pay and connections, no HR details.
  insert into public.roles (organisation_id, key, name) values (org, 'pc_full', 'Full'), (org, 'pc_part', 'Part'), (org, 'pc_links', 'Links'), (org, 'pc_pay', 'Pay');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r2.id, z.k from (values ('pc_full', '{integrations.manage,hr.view,pay.manage,hr.hire,locations.access_all,departments.access_all}'::text[]), ('pc_part', '{integrations.manage,hr.view,pay.manage,hr.hire,departments.access_all}'),
    ('pc_links', '{integrations.manage,locations.access_all}'), ('pc_pay', '{integrations.manage,pay.manage,locations.access_all}')) y(role, ks)
  cross join lateral unnest(y.ks) z(k) join public.roles r2 on r2.organisation_id = org and r2.key = y.role on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id, starts_on)
  select org, y.u, r2.id, date '2024-02-01' from (values (uh, 'pc_full'), (ul, 'pc_part'), (ui, 'pc_links'), (up, 'pc_pay'), (u1, 'team_member'), (u2, 'team_member'), (u3, 'team_member')) y(u, k)
  join public.roles r2 on r2.organisation_id = org and r2.key = y.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, case when m.user_id = u3 then loc2 else loc end from public.memberships m where m.organisation_id = org and m.user_id in (ul, u1, u2, u3);
  select id into m1 from public.memberships where organisation_id = org and user_id = u1; select id into m2 from public.memberships where organisation_id = org and user_id = u2;
  select id into m3 from public.memberships where organisation_id = org and user_id = u3; select id into mz from public.memberships where organisation_id = orgz and user_id = uz;
  perform pg_temp.r(uh, format('select public.hr_save_personal(%L, %L, %L)', x.m, jsonb_build_object('payroll_id', x.p, 'date_of_birth', x.d, 'address_line1', x.a, 'town', 'Leeds', 'postcode', 'LS1 1AA'), x.ni))
  from (values (m1, 'PAY-ADA-771', '1991-05-17', '17 Secret Lane', 'AB123456C'), (m2, 'PAY-BEN-772', '1992-06-18', '18 Hidden Road', 'AB654321D'), (m3, 'PAY-CY-773', '1993-07-19', '19 Quiet Way', 'AB112233A')) x(m, p, d, a, ni);
  -- a payroll file of the hotel, one of the whole business
  j := (select jsonb_agg(jsonb_build_object('membership_id', x.m, 'full_name', x.n, 'payroll_id', 'old', 'pay_type', 'hourly', 'paid_minutes', x.w, 'leave_minutes', 480, 'gross_pence', x.g, 'leave_pence', 9312, 'holiday_rate_pence', null,
      'holiday_pence', 0, 'rolled_up_pence', 0, 'sick_days', x.s, 'bonus_pence', x.b, 'tips_pence', 4417, 'salary_period_pence', 0))
    from (values (m1, 'Ada One', 9871, 230317, 3, 15013), (m2, 'Ben Two', 9872, 230341, 0, 0), (m3, 'Cy Three', 9873, 230363, 0, 0)) x(m, n, w, g, s, b));
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members) values (org, date '2026-11-01', date '2026-11-30', loc, 'loc:' || loc, j - 2, array[m1, m2]) returning id into run_h;
  insert into private.pay_runs (organisation_id, from_on, to_on, scope, rows, members) values (org, date '2026-10-01', date '2026-10-31', 'all', j, array[m1, m2, m3]) returning id into run_all;
  insert into private.pay_runs (organisation_id, from_on, to_on, scope, rows, members) values (orgz, date '2026-10-01', date '2026-10-31', 'all', '[]', array[mz]) returning id into run_z;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = excluded.value;
  update private.integration_providers set enabled = true where private.hr_partner_kind_ok(kind);
  -- made-up companies that count as real ones: they stand in for a company that signed one day
  insert into private.integration_providers (key, kind, is_mock, supports_sending, enabled)
  values ('t_payroll', 'payroll', false, true, true), ('t_pension', 'pension', false, true, true), ('t_board', 'job_board', false, true, true), ('t_health', 'health_scheme', false, true, true), ('t_off', 'payroll', false, true, false);
  c1 := pg_temp.r(uh, format('select public.integration_save_connection(%L, null, ''t_payroll'', ''{}'')', org))::uuid;
  perform pg_temp.r(uh, format('select public.integration_set_status(%L, ''active'')', c1));
  cz := pg_temp.r(uz, format('select public.integration_save_connection(%L, null, ''t_payroll'', ''{}'')', orgz))::uuid;

  -- F1 Nothing is allowed at the start: neither a file nor a connection gives anything.
  q := pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L)', org, run_h)) || pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_h));
  j := pg_temp.r(uh, format('select public.hr_partners(%L)', org))::jsonb;
  if q like 'ERR P0001 Say first%ERR P0001 Say first%' and not exists (select 1 from jsonb_path_query(j, '$.**.choices[*]') x where (x ->> 'on')::boolean) and not exists (select 1 from private.hr_partner_batches) then npass := npass + 1; else fails := fails || ('F1 ' || q); end if;

  -- (Random ids are taken out before looking for figures: an id can hold 480 by chance.)
  -- F1 Agreed: the needed ones only, in a file and in what the server gets.
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, null, null, true)', org));
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, null, null, true)', org, c1));
  q := pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L)', org, run_h));
  if (select string_agg(distinct y, ',' order by y) from jsonb_array_elements(q::jsonb -> 'rows') x, jsonb_object_keys(x) y) = 'name,payroll_number,person_ref' and jsonb_array_length(q::jsonb -> 'rows') = 2 and q like '%PAY-ADA-771%'
     and regexp_replace(q, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') !~ '(9871|480|15013|4417|AB123456C|1991-05-17|Secret|Cy Three)' then npass := npass + 1; else fails := fails || ('F1 file ' || q); end if;
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L, true)', c1, run_h))::uuid;
  select id into run from public.integration_sync_runs where hr_batch_id = b;
  perform pg_temp.srv(format('select 1 from public.integration_claim_run(%L)', run));
  q := pg_temp.srv(format('select public.hr_partner_batch(%L)', run));
  if (select string_agg(distinct y, ',' order by y) from jsonb_array_elements(q::jsonb -> 'lines') x, jsonb_object_keys(x -> 'data') y) = 'name,payroll_number,person_ref' and regexp_replace(q, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') !~ '(9871|480|15013|4417|AB123456C|1991-05-17|Secret|Cy Three)' then npass := npass + 1; else fails := fails || ('F1 server ' || q); end if;

  -- F1 One by one: allowed for the connection isn't allowed for files, and the exact values are right.
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''out'', %L, true)', org, c1, f)) from unnest('{worked_minutes,ni_number,birth_on,home_address,sick_days,bonus_pence}'::text[]) f;
  j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  select x -> 'data' into j from jsonb_array_elements(j -> 'lines') x where x -> 'data' ->> 'name' = 'Ada One';
  if j = jsonb_build_object('person_ref', m1, 'name', 'Ada One', 'payroll_number', 'PAY-ADA-771', 'worked_minutes', 9871, 'ni_number', 'AB123456C', 'birth_on', '1991-05-17', 'home_address', '17 Secret Lane, Leeds, LS1 1AA', 'sick_days', 3, 'bonus_pence', 15013)
     and regexp_replace(pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L, true)', org, run_h)), '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') !~ '(9871|AB123456C)' then npass := npass + 1; else fails := fails || ('F1 values ' || j::text); end if;

  -- F1 The code asks for everything: the last step still leaves only what is allowed, and drops a field that the layout doesn't know.
  if private.hr_partner_pick('payroll', 'out', '{"name": "Ada", "ni_number": "X", "bank_number": "1", "worked_minutes": 5}', '{name,bank_number}') = '{"name": "Ada"}'
     and pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, ''out'', ''bank_number'', true)', org)) like 'ERR P0001%' then npass := npass + 1; else fails := fails || 'F1 pick'::text; end if;

  -- F2 A new version of the layout: a new ordinary field, and one whose class changed, stay here; a new needed one stops everything until it is agreed.
  insert into private.hr_partner_shape values ('payroll', 'out', 'gender', 90, 'ordinary', 'pay.manage', 'text');
  update private.hr_partner_shape set class = 'sensitive' where kind = 'payroll' and dir = 'out' and key = 'worked_minutes';
  q := pg_temp.srv(format('select public.hr_partner_batch(%L)', run));
  insert into private.hr_partner_shape values ('payroll', 'out', 'job', 91, 'needed', 'pay.manage', 'text');
  q2 := pg_temp.srv(format('select public.hr_partner_batch(%L)', run)) || pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L, true)', org, run_h));
  if q like '%Ada One%' and q !~ '(gender|worked_minutes|9871)' and q2 like '{"stop": "fields"}ERR P0001 Say first%' then npass := npass + 1; else fails := fails || ('F2 ' || q || q2); end if;
  delete from private.hr_partner_shape where key in ('job', 'gender');
  update private.hr_partner_shape set class = 'ordinary' where key = 'worked_minutes';

  -- F3 Connections alone, no two-step sign-in, an ordinary member, another business: nothing. The connection itself is still seen in Settings.
  q := '';
  for k in select * from (values (ui, 'aal2'), (uh, 'aal1'), (u1, 'aal2'), (uz, 'aal2')) y(u, a) loop
    foreach q2 in array array['public.hr_partners(%1$L)::text', 'public.hr_partner_allow(%1$L, ''payroll'', null, ''out'', ''tips_pence'', true)::text', 'public.hr_partner_sources(%1$L)::text', 'public.hr_partner_history(%1$L)::text', 'public.hr_partner_file(%1$L, ''payroll'', %2$L)::text'] loop
      q2 := pg_temp.r(k.u, 'select ' || format(q2, org, run_h), k.a); if q2 not like 'ERR 42501%' then q := q || k.a || q2; end if;
    end loop;
  end loop;
  q2 := pg_temp.r(ui, format('select count(*) from public.integration_connections where organisation_id = %L', org));
  if q = '' and q2 = '1' and pg_temp.r(ui, format('select public.hr_partner_send(%L, %L)', c1, run_h)) like 'ERR 42501%' then npass := npass + 1; else fails := fails || ('F3 ' || q || q2); end if;

  -- F4 Who may allow what: pay without HR can't allow or read a personal detail; a person of one property can't choose for the business; needed can't be stopped.
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, ''out'', ''birth_on'', true)', org));
  if pg_temp.r(up, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''out'', ''ni_number'', false)', org, c1)) = '' and pg_temp.r(up, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''out'', ''ni_number'', true)', org, c1)) like 'ERR 42501 Somebody who may see%'
     and pg_temp.r(up, format('select public.hr_partner_file(%L, ''payroll'', %L, true)', org, run_h)) like 'ERR 42501 This file has details%'
     and pg_temp.r(ul, format('select public.hr_partner_allow(%L, ''payroll'', null, ''out'', ''tips_pence'', true)', org)) like 'ERR 42501 This is for the whole business%'
     and pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, ''out'', ''name'', false)', org)) like 'ERR P0001 This is always needed%' then npass := npass + 1; else fails := fails || 'F4'::text; end if;

  -- F5 Property limits and other businesses: a file with somebody out of reach is refused, another business's and an unknown id get the same words.
  q := pg_temp.r(ul, format('select public.hr_partner_file(%L, ''payroll'', %L, true)', org, run_all));
  q2 := pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L)', org, run_z));
  if q like 'ERR 42501%' and q2 like 'ERR P0002%' and q2 = pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L)', org, gen_random_uuid()))
     and pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', cz, run_h)) = 'ERR P0002 Connection not found.' and pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', gen_random_uuid(), run_h)) = 'ERR P0002 Connection not found.'
     and pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''out'', ''tips_pence'', true)', org, cz)) = 'ERR P0002 Connection not found.'
     and pg_temp.r(uz, format('select public.hr_partner_disconnect(%L)', c1)) = 'ERR P0002 Connection not found.' and pg_temp.r(uz, format('select public.hr_partner_send_again(%L)', b)) = 'ERR P0002 Not found.'
     and pg_temp.r(ul, format('select public.hr_partner_history(%L)', org)) not like '%' || run_all || '%' then npass := npass + 1; else fails := fails || ('F5 ' || q || q2); end if;

  -- F6 Who allowed what and when is kept, never rewritten; the tables are closed to everybody.
  begin update private.hr_partner_choices set allowed = true; q := 'changed'; exception when others then q := sqlerrm; end;
  select count(*) into n from private.hr_partner_choices where organisation_id = org and connection_id = c1 and key = 'ni_number' and by_id is not null;
  if q like '%is kept as it was%' and n = 2 and not exists (select 1 from information_schema.role_table_grants where table_schema = 'private' and table_name like 'hr\_partner%' and grantee in ('anon', 'authenticated', 'service_role')) then npass := npass + 1; else fails := fails || format('F6 %s %s', q, n); end if;

  if cardinality(fails) > 0 then raise exception 'HR PARTNERS TESTS FAILED (%/11): %', npass, array_to_string(fails, E'\n'); end if;
  raise exception 'HR PARTNERS TESTS PASSED (%/11)', npass;
end;
$t$;
