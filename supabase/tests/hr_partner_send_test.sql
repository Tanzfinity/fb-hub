-- Taventra Hub · Sending to companies that HR works with, trying again, and what comes back (plan "HR: the 7 pillars", task 24;
-- migrations 20270117080300 and 080400). t_… companies stand in for real ones here; none exists in the app.
-- Self-rolling-back. success → "HR PARTNER SEND TESTS PASSED (24/25)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); fails text[] := '{}'; npass int := 0; q text; q2 text; n int; j jsonb; j2 jsonb; k record; b uuid; b2 uuid; run uuid; run2 uuid;
  uo uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); up uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  org uuid; orgz uuid; loc uuid; loc2 uuid; m1 uuid; m2 uuid; m3 uuid; mz uuid; run_h uuid; run_all uuid; run_z uuid; run_next uuid;
  c1 uuid; cpen uuid; cb uuid; ch uuid; cp uuid; cz uuid; pen uuid; health uuid; pos uuid; v1 uuid; v2 uuid; l1 uuid; l2 uuid; i1 uuid; sid uuid; word text;
  secrets text[] := '{PAY-ADA-771,PAY-BEN-772,AB123456C,1991-05-17,17 Secret Lane,Ada One,Ben Two,9871,15013,4417,s3cret-credential}';
begin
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
  execute $f$create function pg_temp.claimed(p_batch uuid) returns uuid language plpgsql as $b$
    declare i uuid;
    begin
      select id into i from public.integration_sync_runs where hr_batch_id = p_batch and status = 'queued' order by attempt desc limit 1;
      perform pg_temp.srv(format('select 1 from public.integration_claim_run(%L)', i));
      return i;
    end $b$ $f$;
  for k in select * from (values ('t_payroll'), ('t_pension'), ('t_board'), ('t_health'), ('mock_payroll')) y(p) loop
    q := pg_temp.r(uh, format('select public.integration_save_connection(%L, null, %L, ''{}'')', org, k.p));
    perform pg_temp.r(uh, format('select public.integration_set_status(%L, ''active'')', q));
    perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, %L, %L, null, null, true)', org, (select kind from private.integration_providers where key = k.p), q));
  end loop;
  select id into c1 from public.integration_connections where organisation_id = org and provider = 't_payroll'; select id into cpen from public.integration_connections where organisation_id = org and provider = 't_pension';
  select id into cb from public.integration_connections where organisation_id = org and provider = 't_board'; select id into ch from public.integration_connections where organisation_id = org and provider = 't_health';
  select id into cp from public.integration_connections where organisation_id = org and provider = 'mock_payroll';
  perform pg_temp.r(uh, format('select public.integration_set_credential(%L, ''s3cret-credential'')', c1));
  select credential_secret_id into sid from public.integration_connections where id = c1;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''out'', %L, true)', org, c1, f)) from unnest('{worked_minutes,ni_number,birth_on,home_address,bonus_pence,tips_pence}'::text[]) f;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''in'', ''pay_slip_on'', true)', org, c1));

  -- O1 It stops halfway: the answered line isn't sent again, the other one is, with the same keys. One try more, one job more.
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_h))::uuid;
  run := pg_temp.claimed(b);
  j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  l1 := (select (x ->> 'key')::uuid from jsonb_array_elements(j -> 'lines') x where x -> 'data' ->> 'name' = 'Ada One'); l2 := (select (x ->> 'key')::uuid from jsonb_array_elements(j -> 'lines') x where x -> 'data' ->> 'name' = 'Ben Two');
  perform pg_temp.srv(format('select public.hr_partner_answers(%L, %L)', run, jsonb_build_array(jsonb_build_object('key', l1, 'ok', true))));
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''failed'', 0, 0, 0, 0, ''timeout'', null)', run));
  run2 := pg_temp.srv(format('select public.integration_retry_run(%L, 0)', run))::uuid;
  perform pg_temp.srv(format('select 1 from public.integration_claim_run(%L)', run2));
  j2 := pg_temp.srv(format('select public.hr_partner_batch(%L)', run2))::jsonb;
  if j ->> 'key' = b::text and j2 ->> 'key' = b::text and jsonb_array_length(j -> 'lines') = 2 and jsonb_array_length(j2 -> 'lines') = 1 and j2 -> 'lines' -> 0 ->> 'key' = l2::text
     and (select attempt from private.hr_partner_outbox where id = l1) = 1 and (select attempt from private.hr_partner_outbox where id = l2) = 2 then npass := npass + 1; else fails := fails || ('O1 ' || j2::text); end if;
  -- an answer about a line that isn't open, isn't in the batch or isn't a line changes nothing
  perform pg_temp.srv(format('select public.hr_partner_answers(%L, %L)', run2, jsonb_build_array(jsonb_build_object('key', l1, 'ok', false), jsonb_build_object('key', gen_random_uuid(), 'ok', true), '"x"'::jsonb, jsonb_build_object('key', l2, 'ok', 'yes'))));
  if (select state from private.hr_partner_outbox where id = l1) = 'received' and (select state from private.hr_partner_outbox where id = l2) = 'sent' then npass := npass + 1; else fails := fails || 'O1 answers'::text; end if;

  -- O2 One refused, the rest go; the company's own words are never kept. Then "Send again" sends the refused one only, with its key.
  q := pg_temp.srv(format('select public.hr_partner_answers(%L, %L)', run2, jsonb_build_array(jsonb_build_object('key', l2, 'ok', false, 'code', 'Ben Two AB654321D is wrong'))));
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''succeeded'', 2, 0, 0, 0, null, null)', run2));
  j := pg_temp.r(uh, format('select public.hr_partner_history(%L)', org))::jsonb -> 0;
  if j ->> 'received' = '1' and j ->> 'refused' = '1' and (select answer_code from private.hr_partner_outbox where id = l2) = 'other' and j -> 'refusals' -> 0 ->> 'name' = 'Ben Two' and jsonb_array_length(j -> 'tries') = 2 then npass := npass + 1; else fails := fails || ('O2 ' || j::text); end if;
  q := pg_temp.r(uh, format('select public.hr_partner_send_again(%L)', b)); q2 := pg_temp.r(uh, format('select public.hr_partner_send_again(%L)', b));
  run := pg_temp.claimed(b);
  j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  perform pg_temp.srv(format('select public.hr_partner_answers(%L, %L)', run, jsonb_build_array(jsonb_build_object('key', l2, 'ok', true))));
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''succeeded'', 1, 0, 0, 0, null, null)', run));
  if q = '1' and q2 like 'ERR P0001 This is being sent already%' and jsonb_array_length(j -> 'lines') = 1 and j -> 'lines' -> 0 ->> 'key' = l2::text and pg_temp.r(uh, format('select public.hr_partner_send_again(%L)', b)) like 'ERR P0001 Everybody was received%' then npass := npass + 1; else fails := fails || ('O2 again ' || q || q2 || j::text); end if;

  -- O1 Not twice for the same days: the same file, a newer one, another connection's or a file by hand needs a tick; taking the file back asks, as after a download.
  update private.pay_runs set state = 'replaced', closed_at = now() where id = run_h;
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members, replaces_id) select org, from_on, to_on, loc, scope, rows, members, id from private.pay_runs where id = run_h returning id into run_next;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, null, null, true)', org));
  q := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_next)) || pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L)', org, run_next));
  b2 := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L, true)', c1, run_next))::uuid;
  if q like 'ERR P0001 These people%ERR P0001 These people%' and (select replaces_id from private.hr_partner_batches where id = b2) = b and pg_temp.r(uh, format('select public.hr_partner_send(%L, %L, true)', c1, run_h)) like 'ERR P0001%newer one%'
     and pg_temp.r(uh, format('select public.pay_take_back_run(%L, false)', run_next)) like 'ERR P0001%was downloaded%' then npass := npass + 1; else fails := fails || ('O1 twice ' || q); end if;

  -- O4 A field taken back, a person's number taken away and a file taken back between the press and the sending.
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''out'', ''ni_number'', false)', org, c1));
  update private.staff_personal set payroll_id = null where membership_id = m2;
  run := pg_temp.claimed(b2);
  j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  if jsonb_array_length(j -> 'lines') = 1 and j -> 'lines' -> 0 -> 'data' ->> 'name' = 'Ada One' and not j -> 'lines' -> 0 -> 'data' ? 'ni_number' and j::text !~ 'AB123456C' and (select answer_code from private.hr_partner_outbox where batch_id = b2 and membership_id = m2) = 'no_payroll_number' then npass := npass + 1; else fails := fails || ('O4 field ' || j::text); end if;
  perform pg_temp.r(uh, format('select public.pay_take_back_run(%L, true)', run_next));
  j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  if j -> 'lines' = '[]' and (select state || answer_code from private.hr_partner_outbox where batch_id = b2 and membership_id = m1) = 'no_answergone' then npass := npass + 1; else fails := fails || ('O4 file ' || j::text); end if;
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''succeeded'', 0, 0, 0, 0, null, null)', run));

  -- O4 The switches and the module are asked again at the moment of sending.
  b2 := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_all))::uuid; run := pg_temp.claimed(b2); q := '';
  update private.app_settings set value = 'off' where key = 'integrations_enabled'; q := q || pg_temp.srv(format('select public.hr_partner_batch(%L)', run)); update private.app_settings set value = 'on' where key = 'integrations_enabled';
  update private.integration_providers set enabled = false where key = 't_payroll'; q := q || pg_temp.srv(format('select public.hr_partner_batch(%L)', run)); update private.integration_providers set enabled = true where key = 't_payroll';
  update public.integration_connections set status = 'disabled' where id = c1; q := q || pg_temp.srv(format('select public.hr_partner_batch(%L)', run)); update public.integration_connections set status = 'active' where id = c1;
  update public.organisation_modules set disabled_at = now() where organisation_id = org and module_key = 'hr_pay'; q := q || pg_temp.srv(format('select public.hr_partner_batch(%L)', run)); update public.organisation_modules set disabled_at = null where organisation_id = org and module_key = 'hr_pay';
  if q = repeat('{"stop": "off"}', 4) and (select bool_and(attempt = 0) from private.hr_partner_outbox where batch_id = b2) then npass := npass + 1; else fails := fails || ('O4 switches ' || q); end if;

  -- Nobody signed in reaches what the server uses, and the server role reads no table.
  q := pg_temp.r(uo, format('select public.hr_partner_batch(%L)', run)) || pg_temp.r(uo, format('select public.hr_partner_answers(%L, ''[]'')', run)) || pg_temp.r(uo, format('select public.hr_partner_come_in(%L, ''[]'')', run)) || pg_temp.srv('select count(*) from private.hr_partner_outbox');
  if q ~ '^(ERR 42501 permission denied[^E]*){4}$' then npass := npass + 1; else fails := fails || ('roles ' || q); end if;

  -- What comes back: received or refused at once, the pay slip's day waits. Only about people that were sent here, only what may come in.
  perform pg_temp.srv(format('select public.hr_partner_batch(%L)', run));
  q := pg_temp.srv(format('select public.hr_partner_come_in(%L, %L)', run, jsonb_build_array(jsonb_build_object('person_ref', m1, 'pay_slip_on', '2026-11-05', 'net_pay', '1234.56'), jsonb_build_object('person_ref', m1, 'pay_slip_on', '2026-11-05'),
    jsonb_build_object('person_ref', mz, 'pay_slip_on', '2026-11-05'), jsonb_build_object('person_ref', (select id from public.memberships where organisation_id = org and user_id = uh), 'pay_slip_on', '2026-11-05'), jsonb_build_object('person_ref', m3, 'pay_slip_on', '05/11/2026'), '7'::jsonb)));
  if q::jsonb = '{"new": 1, "known": 0, "answered": 0, "refused": [{"row": 2, "code": "repeated"}, {"row": 3, "code": "unknown_person"}, {"row": 4, "code": "unknown_person"}, {"row": 5, "code": "date"}, {"row": 6, "code": "layout"}]}' and not exists (select 1 from public.notifications where kind = 'hr.pay_slip' and recipient_id = u1) then npass := npass + 1; else fails := fails || ('in slip ' || q); end if;
  select id into i1 from private.hr_partner_inbox where organisation_id = org;
  q := pg_temp.r(uh, format('select public.hr_partner_decide(array[%L]::uuid[], true)', i1)); q2 := pg_temp.r(uh, format('select public.hr_partner_decide(array[%L]::uuid[], true)', i1));
  if q = '{"done": 1, "failed": []}' and q2 like '%"done": 0%answered already%' and (select count(*) from public.notifications where kind = 'hr.pay_slip' and recipient_id = u1 and body is null) = 1 then npass := npass + 1; else fails := fails || ('in accept ' || q || q2); end if;
  perform pg_temp.srv(format('select public.integration_finish_run(%L, ''failed'', 0, 0, 0, 0, ''rate_limited'', null)', run));

  -- O5 No value in anything that is kept: batches, lines, runs, jobs, logs, inbox, notices.
  q := (select string_agg(x.t, ' ') from (select b3::text as t from private.hr_partner_batches b3 where organisation_id = org union all select o::text from private.hr_partner_outbox o where organisation_id = org union all select r3::text from public.integration_sync_runs r3 where organisation_id = org
    union all select w::text from private.jobs w where organisation_id = org union all select a::text from public.audit_logs a where organisation_id = org and entity_type like 'integration%' union all select h::text from private.hr_access_log h where organisation_id = org
    union all select s::text from private.hr_partner_inbox s where organisation_id = org union all select s::text from public.notifications s where organisation_id = org and kind like 'hr.%') x);
  -- an amount counts only as a number of its own: a random id or a time can hold the same digits
  n := 0; foreach word in array secrets loop if (case when word ~ '^[0-9]+$' then q ~ ('(^|[^0-9a-zA-Z.-])' || word || '([^0-9a-zA-Z-]|$)') else position(word in q) > 0 end) then n := n + 1; fails := fails || ('O5 kept: ' || word); end if; end loop;
  if n = 0 and length(q) > 1000 then npass := npass + 1; end if;

  -- O3 Disconnected: what waits is cancelled, what had no answer says so, the credential is gone, the numbers stay.
  update public.integration_connections set status = 'active' where id = c1;
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members) select org, date '2026-12-01', date '2026-12-31', loc, scope, rows, members from private.pay_runs where id = run_h returning id into run_next;
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', c1, run_next))::uuid;
  q := pg_temp.r(uh, format('select public.hr_partner_disconnect(%L)', c1), 'aal1') || pg_temp.r(uh, format('select public.hr_partner_disconnect(%L)', c1));
  if q like 'ERR 42501%' and not exists (select 1 from public.integration_connections where id = c1) and not exists (select 1 from vault.secrets where id = sid) and (select string_agg(distinct state, ',') from private.hr_partner_outbox where batch_id = b) = 'cancelled'
     and (select string_agg(distinct state, ',') from private.hr_partner_outbox where batch_id = b2) = 'no_answer,refused' and (select people from private.hr_partner_batches where id = b and stopped_at is not null) = 2 and not exists (select 1 from public.integration_sync_runs where hr_batch_id in (b, b2))
     and pg_temp.r(uh, format('select public.hr_partner_send_again(%L)', b)) like 'ERR P0001 This company is not connected%' then npass := npass + 1; else fails := fails || ('O3 ' || q); end if;

  -- O7 Practice: made-up people only, whoever asks, by function or by hand; and never the other way round. Accepting changes nothing.
  q := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', cp, run_all));
  begin insert into private.hr_partner_batches (organisation_id, kind, connection_id, source_kind, source_id) values (org, 'payroll', cp, 'pay_run', run_all); q := q || 'made'; exception when others then q := q || sqlerrm; end;
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, null)', cp))::uuid;
  begin insert into private.hr_partner_outbox (organisation_id, batch_id, membership_id) values (org, b, m1); q := q || 'made'; exception when others then q := q || sqlerrm; end;
  begin insert into private.hr_partner_outbox (organisation_id, batch_id, practice_key) values (org, b2, 'practice-01'); q := q || 'made'; exception when others then q := q || sqlerrm; end;
  run := pg_temp.claimed(b); j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  if q = 'ERR P0001 ' || repeat('A practice connection sends made-up people only.', 4) and (j ->> 'practice')::boolean and jsonb_array_length(j -> 'lines') = 7 and j::text not like '%Ada One%' and j::text not like '%' || m1 || '%' and (select refused from private.hr_partner_batches where id = b) = 1 then npass := npass + 1; else fails := fails || ('O7 ' || q || j::text); end if;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, ''in'', ''pay_slip_on'', true)', org, cp));
  q := pg_temp.srv(format('select public.hr_partner_come_in(%L, %L)', run, jsonb_build_array(jsonb_build_object('person_ref', 'practice-01', 'result', 'received', 'pay_slip_on', '2026-12-05'), jsonb_build_object('person_ref', m1, 'pay_slip_on', '2026-12-05'))));
  j := pg_temp.r(uh, format('select public.hr_partner_inbox(%L)', org))::jsonb;
  q2 := pg_temp.r(uh, format('select public.hr_partner_decide(array[%L]::uuid[], true)', j -> 0 ->> 'id'));
  if q::jsonb = '{"new": 1, "known": 0, "answered": 1, "refused": [{"row": 2, "code": "unknown_person"}]}' and j -> 0 ->> 'name' = 'Pat Practice' and (j -> 0 ->> 'practice')::boolean and q2 like '{"done": 1%' and (select count(*) from public.notifications where kind = 'hr.pay_slip' and organisation_id = org) = 1 then npass := npass + 1; else fails := fails || ('O7 in ' || q || j::text); end if;

  -- O8 A real company that Taventra hasn't switched on can't be switched on by a business; and nobody signed in can change the list.
  q := pg_temp.r(uh, format('select public.integration_save_connection(%L, null, ''t_off'', ''{}'')', org));
  q2 := pg_temp.r(uh, format('select public.integration_set_status(%L, ''active'')', q)) || pg_temp.r(uh, 'update private.integration_providers set enabled = true returning key');
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', %L, null, null, true)', org, q));
  if q2 like 'ERR P0001%ERR 42501%' and pg_temp.r(uh, format('select public.hr_partner_send(%L, %L, true)', q, run_all)) like 'ERR P0001 Switch the connection on first%' then npass := npass + 1; else fails := fails || ('O8 ' || q2); end if;

  -- Pension and health cover: sent as agreed; what comes in waits, shows what would change, and is written through the list of benefits.
  pen := pg_temp.r(uh, format('select public.hr_save_benefit(%L, null, null, ''{"kind": "pension", "name": "Pension"}'')', org)); health := pg_temp.r(uh, format('select public.hr_save_benefit(%L, null, null, ''{"kind": "health", "name": "Health cover"}'')', org));
  perform pg_temp.r(uh, format('select public.hr_set_benefit_member(%L, %L, ''{"state": "offered", "on_date": "2026-01-05", "note": "Asked twice"}'')', pen, m1));
  perform pg_temp.r(uh, format('select public.hr_set_benefit_member(%L, %L, %L)', health, x.m, x.p)) from (values (m1, '{"state": "joined", "on_date": "2026-02-01"}'), (m2, '{"state": "offered", "on_date": "2026-02-01"}'), (m3, '{"state": "left", "on_date": "2026-03-01"}')) x(m, p);
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''pension'', %L, ''out'', %L, true)', org, cpen, f)) from unnest('{pay_pence,holiday_pay_pence}'::text[]) f;
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', cpen, run_all))::uuid; run := pg_temp.claimed(b); j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  b2 := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', ch, health))::uuid; run2 := pg_temp.claimed(b2); j2 := pg_temp.srv(format('select public.hr_partner_batch(%L)', run2))::jsonb;
  if (select x -> 'data' from jsonb_array_elements(j -> 'lines') x where x -> 'data' ->> 'name' = 'Ada One') = jsonb_build_object('person_ref', m1, 'name', 'Ada One', 'pay_pence', 230317, 'holiday_pay_pence', 9312)
     and (select string_agg(x -> 'data' ->> 'name' || coalesce(x -> 'data' ->> 'left_on', ''), ',' order by x -> 'data' ->> 'name') from jsonb_array_elements(j2 -> 'lines') x) = 'Ada One,Cy Three2026-03-01' then npass := npass + 1; else fails := fails || ('pension ' || j::text || j2::text); end if;
  q := pg_temp.srv(format('select public.hr_partner_come_in(%L, %L)', run, jsonb_build_array(jsonb_build_object('person_ref', m1, 'state', 'joined', 'state_on', '2026-11-02'), jsonb_build_object('person_ref', m3, 'state', 'opted_out', 'state_on', '2026-11-03'), jsonb_build_object('person_ref', m2, 'state', 'ill', 'state_on', '2026-11-03'))))
    || pg_temp.srv(format('select public.hr_partner_come_in(%L, %L)', run2, jsonb_build_array(jsonb_build_object('person_ref', m1, 'state', 'accepted', 'state_on', '2026-02-01', 'reason', 'asthma'), jsonb_build_object('person_ref', m3, 'state', 'ended', 'state_on', '2026-02-01', 'reason', 'claim'))));
  n := (select count(*) from private.hr_benefit_members where organisation_id = org and state in ('joined', 'declined') and benefit_id = pen);
  j := pg_temp.r(uh, format('select public.hr_partner_inbox(%L)', org))::jsonb; j2 := pg_temp.r(ul, format('select public.hr_partner_inbox(%L)', org))::jsonb;
  q2 := pg_temp.r(uh, format('select public.hr_partner_decide(array(select (x ->> ''id'')::uuid from jsonb_array_elements(%L::jsonb) x), true)', j));
  if n = 0 and jsonb_array_length(j) = 3 and j -> 0 -> 'now' ->> 'state' = 'offered' and j::text !~ '(asthma|claim)' and j2::text like '%Ada One%' and j2::text not like '%Cy Three%' and q2::jsonb ->> 'done' = '2' and q2 like '%something newer%'
     and (select string_agg(state || coalesce(note, ''), ',' order by state) from private.hr_benefit_members where benefit_id = pen) = 'declined,joinedAsked twice' then npass := npass + 1; else fails := fails || ('pension in ' || q || n || j::text || q2); end if;

  -- A person limited to one property can't answer about somebody else's people; another business and an unknown id get the same words.
  select id into i1 from private.hr_partner_inbox where organisation_id = org and membership_id = m3 and state = 'waiting';
  q := pg_temp.r(ul, format('select public.hr_partner_decide(array[%L]::uuid[], true)', i1)) || pg_temp.r(uz, format('select public.hr_partner_decide(array[%L]::uuid[], true)', i1)) || pg_temp.r(uh, format('select public.hr_partner_decide(array[%L]::uuid[], true)', gen_random_uuid()));
  if i1 is not null and q = repeat('ERR P0002 Not found.', 3) then npass := npass + 1; else fails := fails || ('answers ' || q); end if;

  -- O6 Job boards: only an approved vacancy goes out, pay only when it is public; an applicant waits here, is blanked when answered and follows the ordinary deletion.
  insert into public.job_positions (organisation_id, name) values (org, 'Chef PC') returning id into pos;
  perform pg_temp.r(uh, format('select public.hr_save_setup(%L, (select (public.hr_setup(%L) ->> ''version'')::int), %L)', org, org, jsonb_build_object('dpia', jsonb_build_object('applicants', current_date - 1), 'parts', '{"applicants": true}'::jsonb)));
  insert into private.hr_vacancies (organisation_id, position_id, location_id, places, pay_from_pence, about, why, state, note) values (org, pos, loc, 2, 1555, 'Cook for guests', 'new', 'open', 'Internal words') returning id into v1;
  insert into private.hr_vacancies (organisation_id, position_id, location_id, places, about, why, state) values (org, pos, loc, 1, 'Not yet', 'new', 'asked') returning id into v2;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''job_board'', %L, %L, %L, true)', org, cb, x.d, x.f)) from (values ('out', 'pay'), ('in', 'name'), ('in', 'email'), ('in', 'advert_state'), ('in', 'advert_on')) x(d, f);
  b := pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', cb, v1))::uuid; run := pg_temp.claimed(b); j := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  update private.hr_vacancies set show_pay = true where id = v1; j2 := pg_temp.srv(format('select public.hr_partner_batch(%L)', run))::jsonb;
  if j -> 'lines' -> 0 -> 'data' = jsonb_build_object('vacancy_ref', v1, 'title', 'Chef PC', 'about', 'Cook for guests', 'place', 'Hotel A', 'pay', null) and j2 -> 'lines' -> 0 -> 'data' ->> 'pay' = '£15.55 an hour'
     and pg_temp.r(uh, format('select public.hr_partner_send(%L, %L)', cb, v2)) like 'ERR P0001 Only an approved%' then npass := npass + 1; else fails := fails || ('O6 out ' || j::text || j2::text); end if;
  q := pg_temp.srv(format('select public.hr_partner_come_in(%L, %L)', run, jsonb_build_array(jsonb_build_object('vacancy_ref', v1, 'name', '=HYPERLINK("x")', 'email', 'dana@example.test', 'phone', '01632 960000', 'health', 'secret'), jsonb_build_object('vacancy_ref', v2, 'name', 'Eve', 'email', 'eve@example.test'),
    jsonb_build_object('vacancy_ref', v1, 'name', 'No Contact'), jsonb_build_object('vacancy_ref', v1, 'advert_state', 'live', 'advert_on', '2026-12-01'), jsonb_build_object('vacancy_ref', v1, 'name', 'Old One', 'email', 'old@example.test'))));
  n := (select count(*) from private.hr_applicants where organisation_id = org);
  select id into i1 from private.hr_partner_inbox where contact ->> 'email' = 'dana@example.test';
  j := (select contact from private.hr_partner_inbox where id = i1);
  q2 := pg_temp.r(uh, format('select public.hr_partner_decide(array[%L]::uuid[], true)', i1));
  if n = 0 and q::jsonb -> 'refused' = '[{"row": 2, "code": "unknown_vacancy"}, {"row": 3, "code": "contact"}]' and j ->> 'phone' is null and not j ? 'health' and q2 like '{"done": 1%' and (select contact from private.hr_partner_inbox where id = i1) is null
     and exists (select 1 from private.hr_applicants where vacancy_id = v1 and source = 'job_board' and email = 'dana@example.test' and stage = 'new') then npass := npass + 1; else fails := fails || ('O6 in ' || q || q2 || j::text); end if;
  update private.hr_partner_inbox set came_at = now() - make_interval(months => private.hr_keep_months(org, 'applicants'), days => 1) where organisation_id = org and contact ->> 'email' = 'old@example.test';
  perform private.integration_purge();
  n := (select count(*) from private.hr_partner_inbox where organisation_id = org and what = 'applicant' and state = 'waiting');
  delete from private.hr_vacancies where id = v1;
  if n = 0 and not exists (select 1 from private.hr_partner_inbox where organisation_id = org and what in ('applicant', 'advert')) then npass := npass + 1; else fails := fails || format('O6 deletion %s', n); end if;

  -- A file coming in: for this business only, for a file made here, once; answers a line and nothing else.
  -- Whoever has no payroll number is left out of the file and said, not sent as an empty line.
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, null, null, true)', org));
  j := pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L, true)', org, run_all))::jsonb;
  if jsonb_array_length(j -> 'rows') = 2 and j ->> 'left_out' = '1' and j::text not like '%Ben Two%' and (select state || answer_code from private.hr_partner_outbox where batch_id = (j ->> 'batch')::uuid and membership_id = m2) = 'refusedno_payroll_number' then npass := npass + 1; else fails := fails || ('file number ' || j::text); end if;
  update private.staff_personal set payroll_id = 'PAY-BEN-772' where membership_id = m2;
  perform pg_temp.r(uh, format('select public.hr_partner_allow(%L, ''payroll'', null, ''in'', ''pay_slip_on'', true)', org));
  j := pg_temp.r(uh, format('select public.hr_partner_file(%L, ''payroll'', %L, true)', org, run_all))::jsonb;
  j2 := jsonb_build_array(jsonb_build_object('person_ref', m1, 'result', 'received', 'pay_slip_on', '2026-11-28'), jsonb_build_object('person_ref', m2, 'result', 'refused', 'reason', 'unknown_person'), jsonb_build_object('person_ref', mz, 'result', 'received'));
  q := pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, %L, %L)', org, org, j ->> 'batch', j2)); q2 := pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, %L, %L)', org, org, j ->> 'batch', j2));
  if q::jsonb = '{"new": 1, "known": 0, "answered": 2, "refused": [{"row": 3, "code": "unknown_person"}]}' and q2::jsonb ->> 'new' = '0' and q2::jsonb ->> 'known' = '1' and (select received || '-' || refused from private.hr_partner_batches where id = (j ->> 'batch')::uuid) = '1-1' then npass := npass + 1; else fails := fails || ('file in ' || q || q2); end if;
  q := pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, null, %L)', org, orgz, j2)) || pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', ''x'', null, %L)', org, j2)) || pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, %L, %L)', org, org, gen_random_uuid(), j2))
    || pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, %L, %L)', org, org, b, j2)) || pg_temp.r(uh, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, null, ''[]'')', org, org)) || pg_temp.r(uz, format('select public.hr_partner_bring_in(%L, ''payroll'', %L, null, %L)', org, org, j2));
  if q like 'ERR P0001 This file is for another%ERR P0001 This file is for another%ERR P0002 Not found.ERR P0002 Not found.ERR P0001 This file has nothing%ERR 42501%' then npass := npass + 1; else fails := fails || ('file refused ' || q); end if;

  if cardinality(fails) > 0 then raise exception 'HR PARTNER SEND TESTS FAILED (%/25): %', npass, array_to_string(fails, E'\n'); end if;
  raise exception 'HR PARTNER SEND TESTS PASSED (%/25)', npass;
end;
$t$;
