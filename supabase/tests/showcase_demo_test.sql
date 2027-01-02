-- Taventra Hub · The showcase demo builds, with every step. Many steps of private.build_showcase_demo()
-- catch an error, warn "… skipped" and carry on, so a new access rule could empty part of the demo
-- unnoticed. Here every such warning is made an error (inside this rolled-back transaction).
-- Not tied to the time of day: it checks which records exist, never "today's" ones.
-- LOCAL HARNESS AND CI ONLY: it builds a whole business (about 45 s for two builds); never run it on live.
-- Self-rolling-back. success → "SHOWCASE DEMO TESTS PASSED (15/15)".
do $t$
declare
  r record; v_def text; v_login uuid := gen_random_uuid(); v_org uuid; v text; v_stock text; n int; v_day date; v_b uuid; fails text[] := '{}'; npass int := 0;
  -- S9 to S15: a real business beside the demo
  v_other uuid := gen_random_uuid(); v_real uuid; v_role uuid; v_demo2 uuid; v_token text := repeat('a', 40); v_slug text; r2 record;
begin
  if exists (select 1 from private.showcase_demo s join auth.users u on u.id = s.login_user_id where u.email not like '%.test') then
    raise exception 'SHOWCASE DEMO TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
  end if;

  -- S1 no step hides an error without a warning. Clearing old shifts is the one that may.
  select string_agg(p.proname, ', ') into v
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'private' and p.proname ~ 'demo' and p.proname <> 'demo_drop_shifts_after'
    and p.prosrc ~* 'when\s+others\s+then\s+(?!\s|raise\s+(warning|exception))';
  if v is null then npass := npass + 1; else fails := fails || ('S1 hides errors: ' || v); end if;

  n := 0;
  for r in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'private' and p.proname ~ 'demo' and p.prosrc ~* 'raise\s+warning' loop
    v_def := regexp_replace(pg_get_functiondef(r.oid), 'raise\s+warning', 'raise exception', 'gi');
    execute v_def;
    n := n + 1;
  end loop;

  -- S2 it builds from start to finish
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_login, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'showcase-' || substr(v_login::text, 1, 8) || '@example.test', now(), '{}', '{"full_name":"Alex Taylor"}', now(), now());
  insert into private.showcase_demo (login_user_id) values (v_login)
  on conflict (singleton) do update set login_user_id = excluded.login_user_id;
  begin
    perform private.build_showcase_demo();
    select organisation_id into v_org from private.showcase_demo;
  exception when others then
    get stacked diagnostics v = pg_exception_context;
    raise exception E'SHOWCASE DEMO TESTS FAILED (%/15):\n  S2 a step failed: % [%]%', npass, sqlerrm, split_part(v, E'\n', 1),
      coalesce(E'\n  ' || nullif(array_to_string(fails, E'\n  '), ''), '');
  end;
  if v_org is not null and n > 0 then npass := npass + 1; else fails := fails || 'S2 no business, or no warnings to watch'::text; end if;

  -- S3 no part of it came out empty
  v := null;
  for r in select x.t from unnest(array[
      'public.checklist_templates', 'public.checklist_runs', 'public.checklist_responses', 'public.corrective_actions', 'public.handovers', 'public.tasks',
      'public.incident_reports', 'public.guest_recoveries', 'public.fs_temperature_logs', 'public.fs_cleaning_signoffs', 'public.fs_haccp_plans',
      'public.fs_supplier_documents', 'public.fs_deliveries', 'public.fnb_refusals', 'public.fnb_refusal_notes', 'public.fnb_prep_tasks', 'public.fnb_eighty_six',
      'public.st_items', 'public.st_movements', 'public.st_stocktake_counts', 'public.mt_assets', 'public.mt_jobs', 'public.mt_job_notes', 'public.mt_job_costs',
      'public.reg_licences', 'public.reg_licence_conditions', 'public.reg_licence_events', 'public.au_runs', 'public.au_actions', 'public.ev_events',
      'public.ev_event_details', 'public.ev_sheet_versions', 'public.ev_tasks', 'public.hk_rooms', 'public.hk_room_events', 'public.hk_lost_items',
      'public.spa_appointments', 'public.spa_bookings', 'public.spa_consents', 'public.spa_vouchers', 'public.spa_waitlist', 'public.shifts',
      'public.time_entries', 'public.leave_requests', 'public.rota_budgets', 'public.rota_forecasts', 'public.rota_regular_shifts', 'public.pms_daily_figures',
      'public.assigned_qualifications', 'public.certificates', 'public.sop_documents', 'public.allergen_recipes', 'public.job_positions', 'public.clock_pins',
      'public.notifications']) x(t) loop
    execute format('select count(*) from %s where organisation_id = %L', r.t, v_org) into n;
    if n = 0 then v := concat_ws(', ', v, r.t); end if;
  end loop;
  if v is null then npass := npass + 1; else fails := fails || ('S3 empty: ' || v); end if;

  -- S4 the bar count is signed off by someone who may; checklists name their departments
  if exists (select 1 from public.st_stocktakes s join public.memberships m on m.organisation_id = v_org and m.user_id = s.approved_by
             join public.roles ro on ro.id = m.role_id where s.organisation_id = v_org and s.status = 'approved' and ro.key = 'general_manager')
    and exists (select 1 from public.st_stocktakes where organisation_id = v_org and status = 'submitted')
    and (select count(distinct department_id) from public.checklist_templates where organisation_id = v_org) >= 3 then npass := npass + 1;
  else fails := fails || 'S4 the stocktakes or the checklists'' departments'::text; end if;

  -- S5 the spa takes bookings online: a menu, two requests waiting, and times on most of the coming days
  select count(*) into n from generate_series(private.org_today(v_org) + 2, private.org_today(v_org) + 13, interval '1 day') d(day)
  where cardinality(private.spa_online_starts('oakmere-spa', d.day::date,
    (select 't:' || t.id from public.spa_treatments t where t.organisation_id = v_org and t.name = 'Swedish massage'), 1, now())) > 0;
  if n >= 8 and jsonb_array_length(public.spa_public_menu('oakmere-spa') -> 'items') = 7
    and (select count(*) from public.spa_bookings where organisation_id = v_org and source = 'online' and status = 'requested') = 2
    then npass := npass + 1;
  else fails := fails || format('S5 spa online: %s days with times', n); end if;

  -- S6 Events invoices: a paid deposit and one still to pay, all marked as a demonstration, with a bank account of zeros
  if (select array_agg(i.kind || ' ' || i.number || ' ' || i.total_pence order by i.seq) from public.ev_invoices i where i.organisation_id = v_org)
      = array['deposit OAK-0001 50000', 'interim OAK-0002 150000']
    and not exists (select 1 from public.ev_invoices i where i.organisation_id = v_org
      and (i.content ->> 'demo' is distinct from 'true' or i.content -> 'payment' -> 'bank' ->> 'account_number' <> '00000000'))
    and (select sum(p.amount_pence) from public.ev_invoice_payments p where p.organisation_id = v_org) = 50000
    then npass := npass + 1;
  else fails := fails || 'S6 events invoices'::text; end if;

  -- S7 Finance day by day: the Brasserie closes its days, yesterday waits for a signature, and the money and the stock are counted
  v := ''; v_day := private.org_today(v_org); select l.id into v_b from public.locations l where l.organisation_id = v_org and l.name = 'Oakmere Brasserie';
  if (select count(*) from private.fin_days d where d.organisation_id = v_org and d.status = 'closed') <> v_day - (date_trunc('month', v_day) - interval '1 month')::date - 1 then v := v || ' closed days'; end if;
  if (select string_agg(d.day || ' ' || d.status, ', ') from private.fin_days d where d.organisation_id = v_org and d.status <> 'closed') is distinct from (v_day - 1) || ' handed_in' then v := v || ' yesterday'; end if;
  if exists (select 1 from private.fin_days d where d.organisation_id = v_org and d.signed_by = d.submitted_by) or exists (select 1 from private.fin_day_closes z where z.organisation_id = v_org and z.one_person) then v := v || ' signed by the same person'; end if;
  if not exists (select 1 from private.fin_day_closes z where z.organisation_id = v_org and (z.figures #>> '{totals,cash_difference}')::int <> 0) or not exists (select 1 from private.fin_paid_out x where x.organisation_id = v_org) then v := v || ' no difference, or nothing paid out'; end if;
  if exists (select 1 from private.fin_days_changed(v_org, v_b, (date_trunc('month', v_day) - interval '1 month')::date, v_day)) then v := v || ' changed after closing'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select string_agg(coalesce(x #>> '{lines,stock_food,start_state}', '?') || ' ' || coalesce(x #>> '{lines,stock_food,end_state}', '?') || ' ' || coalesce(x #>> '{lines,stock_drink,start_state}', '?') || ' ' || coalesce(x #>> '{lines,stock_drink,end_state}', '?')
      || case when x #>> '{split,food_pence}' is null then ' no split' else '' end, ', ') into v_stock
  from jsonb_array_elements(public.fin_gross_profit(v_org, null, (date_trunc('month', v_day) - interval '1 month')::date) -> 'properties') x where x ->> 'location_id' is not null;
  -- a stocktake on the last day of the month counts instead of the typed value
  if v_stock is null or v_stock !~ '^((typed|counted) ){3}(typed|counted), ((typed|counted) ){3}(typed|counted)$' then v := v || ' stock ' || coalesce(v_stock, 'nothing'); end if;
  if exists (select 1 from jsonb_array_elements(public.fin_money_held(v_org, null, v_day) -> 'kinds') k where k ->> 'kind' in ('spa_vouchers', 'tips', 'room_deposits', 'event_deposits') and coalesce((k ->> 'end_pence')::bigint, 0) = 0) then v := v || ' money held ' || (public.fin_money_held(v_org, null, v_day) ->> 'kinds'); end if;
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from public.spa_vouchers w where w.organisation_id = v_org and w.paid_pence is null) or (select count(*) from public.spa_vouchers w where w.organisation_id = v_org) < 4 then v := v || ' vouchers'; end if;
  if (select string_agg(distinct d.colour, ',') from public.departments d where d.organisation_id = v_org and d.name = 'Spa') is distinct from 'pink' then v := v || ' the Spa''s colour'; end if;
  -- the bills: one of each kind, a difference with the delivery, a credit asked for, and somebody for each to do something
  select string_agg(b.supplier_name || ' ' || b.approval, ', ' order by b.supplier_name, b.approval) into v_stock from private.fin_bills b where b.organisation_id = v_org and b.approval <> 'not_needed';
  if v_stock is distinct from 'City Power waiting, Harbour Glass sent_back, Marlow Butchers approved, Marlow Butchers waiting, Northgate Linen waiting' then v := v || ' bills ' || coalesce(v_stock, 'none'); end if;
  if (select count(*) from private.fin_bills b cross join lateral private.fin_bill_checks(b.id) c where b.organisation_id = v_org and b.approval = 'waiting' and (c.short_pence > 0 or c.price_pence > 0)) <> 2 then v := v || ' differences'; end if;
  if (select sum(q.pence) from private.fin_credits_asked q where q.organisation_id = v_org) is distinct from 1300 then v := v || ' credit'; end if;
  if (select count(*) from public.st_orders q where q.organisation_id = v_org and q.status = 'ordered') <> 2 then v := v || ' order'; end if;
  if v = '' then npass := npass + 1; else fails := fails || ('S7' || v); end if;

  -- S13 HR & Payroll: every part has something to look at, the tips agree with Finance, and the HR people decide nothing about themselves
  v := '';
  for r in select x.t, x.least from (values ('hr_letters', 3), ('hr_goals', 4), ('hr_meetings', 2), ('hr_feedback', 1), ('hr_development', 1), ('hr_successors', 1), ('hr_surveys', 2), ('hr_activities', 2), ('hr_thanks', 2),
      ('hr_questions', 2), ('hr_accidents', 1), ('hr_cases', 1), ('hr_benefits', 3), ('hr_vacancies', 3), ('hr_applicants', 14), ('hr_interviews', 3), ('hr_statement_editions', 1), ('pay_rates', 40), ('pay_bands', 4), ('pay_requests', 3), ('hr_headcount', 7)) x(t, least) loop
    execute format('select count(*) from private.%I where organisation_id = %L', r.t, v_org) into n;
    if n < r.least then v := v || format(' %s %s', r.t, n); end if;
  end loop;
  if (select t.pence from private.tip_periods t where t.organisation_id = v_org) is distinct from
     (select sum(q.pence) from private.fin_day_other q join public.locations l on l.id = q.location_id where q.organisation_id = v_org and q.kind = 'tips' and l.name = 'Oakmere Brasserie'
        and q.day >= date_trunc('month', private.org_today(v_org)) - interval '1 month' and q.day < date_trunc('month', private.org_today(v_org))) then v := v || ' tips and Finance differ'; end if;
  if not exists (select 1 from private.hr_surveys s where s.organisation_id = v_org and s.finished and s.counted = 12) then v := v || ' no survey result'; end if;
  select string_agg(p.full_name, ', ') into r from public.memberships m join public.profiles p on p.id = m.user_id
  where m.organisation_id = v_org and m.status = 'suspended' and m.deleted_at is null and not exists (select 1 from private.pay_rates x where x.membership_id = m.id);
  if r.string_agg is not null then v := v || ' no pay rate, so no payroll file: ' || r.string_agg; end if;
  if v = '' then npass := npass + 1; else fails := fails || ('S13' || v); end if;

  -- S14 strangers share the sign-in, and HR, pay and finance open without two-step (owner decision of 30/12/2026; every record is made up). The case still does not, no report reaches this sign-in,
  -- nobody added here can sign in or be written to, and nothing leads outside: no job page, no connection, no file, no bank account or National Insurance number
  v := '';
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if not (private.hr_can(v_org, 'hr.view') and private.hr_can(v_org, 'pay.manage') and private.hr_can(v_org, 'hr.cases') and private.hr_can(v_org, 'hr.hire') and private.fin_can(v_org, 'finance.view')) then v := v || ' asks for two-step'; end if;
  begin
    perform private.hr_case_get((select c.id from private.hr_cases c where c.organisation_id = v_org), false);
    v := v || ' the case opens';
  exception when others then
    if sqlstate not in ('42501', 'P0002', 'P0001') then v := v || ' ' || sqlerrm; end if;
  end;
  perform set_config('request.jwt.claims', '', true);
  if (select m.id from public.memberships m where m.organisation_id = v_org and m.user_id = v_login) = any ((private.hr_settings_of(v_org)).report_readers) then v := v || ' receives reports'; end if;
  if exists (select 1 from private.hr_case_handlers h where h.organisation_id = v_org and h.user_id = v_login) then v := v || ' handles a case'; end if;
  if exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id where m.organisation_id = v_org and u.id <> v_login and (u.encrypted_password <> '' or u.email not like '%.test')) then v := v || ' somebody can sign in or be written to'; end if;
  if exists (select 1 from private.hr_applications a where a.organisation_id = v_org and (a.email not like '%.example' or a.phone not like '01632 960%')) then v := v || ' an applicant could be real'; end if;
  if exists (select 1 from private.hr_job_pages g where g.organisation_id = v_org) or exists (select 1 from private.hr_vacancies x where x.organisation_id = v_org and x.on_page) then v := v || ' a job page'; end if;
  if exists (select 1 from public.integration_connections c where c.organisation_id = v_org and c.kind in (select s.kind from private.hr_partner_shape s)) then v := v || ' a connection'; end if;
  if exists (select 1 from private.hr_case_files f where f.organisation_id = v_org) or exists (select 1 from private.staff_personal p where p.organisation_id = v_org and p.ni_number_enc is not null) then v := v || ' a file or an NI number'; end if;
  -- a visitor who switches the job page on still shows the public nothing
  begin
    update private.hr_settings t set job_page = coalesce(t.job_page, '{}') || '{"on": true}' where t.organisation_id = v_org;
    insert into private.hr_job_names (slug, organisation_id) values ('example-jobs-s14', v_org);
    insert into private.hr_job_pages (organisation_id, slug, phone, privacy_url) values (v_org, 'example-jobs-s14', '01632 960199', 'https://example.test/privacy');
    if not private.hr_part_on(v_org, 'job_page') then v := v || ' the job page test did not switch the page on'; end if;
    if private.hr_job_org('example-jobs-s14') is not null then v := v || ' the public can open a job page'; end if;
    raise exception using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null; end;
  if v = '' then npass := npass + 1; else fails := fails || ('S14' || v); end if;

  -- S8 nobody who signs in can run any step of the builder
  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'private' and p.proname ~ '(^demo_|showcase_demo)' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  if v is null then npass := npass + 1; else fails := fails || ('S8 can be run: ' || v); end if;

  -- S9 to S12: a business that is not a demo is never deleted by a build, and the demo sign-in never joins one
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (v_other, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'real-' || substr(v_other::text, 1, 8) || '@example.test', now(), now(), now());
  insert into public.profiles (id) values (v_other) on conflict do nothing;
  insert into public.organisations (name, slug) values ('The Real Inn', 'real-' || substr(v_other::text, 1, 8)) returning id, slug into v_real, v_slug;
  insert into public.roles (organisation_id, key, name, is_system) values (v_real, 'owner', 'Owner', true) returning id into v_role;
  insert into public.memberships (organisation_id, user_id, role_id) values (v_real, v_other, v_role);

  insert into public.access_grants (email) select u.email from auth.users u where u.id = v_login;

  -- S9 each way in is refused with words that say what to do; anybody else, and the demo itself, are not affected
  v := '';
  insert into public.invitations (organisation_id, email, role_id, token_hash, invited_by, expires_at)
  select v_real, u.email, v_role, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_other, now() + interval '1 day' from auth.users u where u.id = v_login;
  for r2 in select * from (values
      ('direct', format('insert into public.memberships (organisation_id, user_id, role_id) values (%L, %L, %L)', v_real, v_login, v_role)),
      ('suspended', format('insert into public.memberships (organisation_id, user_id, role_id, status) values (%L, %L, %L, ''suspended'')', v_real, v_login, v_role)),
      ('moved', format('update public.memberships set user_id = %L where organisation_id = %L', v_login, v_real)),
      ('invitation', format('select public.accept_invitation(%L)', v_token)),
      ('new business', format('select public.create_organisation(''Another Inn'', ''another-%s'')', substr(v_other::text, 1, 8)))) x(way, cmd) loop
    begin
      if r2.way in ('invitation', 'new business') then perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true); end if;
      execute r2.cmd;
      raise exception 'let in';
    exception when others then
      if sqlerrm not like 'This is the sign-in of the example business%' then v := v || format(' %s: %s', r2.way, sqlerrm); end if;
    end;
    perform set_config('request.jwt.claims', '', true);
  end loop;
  if exists (select 1 from public.memberships m where m.user_id = v_login and m.organisation_id <> v_org) then v := v || ' a membership is there'; end if;
  if v = '' then npass := npass + 1; else fails := fails || ('S9' || v); end if;

  -- S10 a membership from before the rule: the build stops before it deletes anything, and says what to do. It can be ended, not started again
  v := '';
  update private.showcase_demo set login_user_id = v_other;
  insert into public.memberships (organisation_id, user_id, role_id) values (v_real, v_login, v_role);
  update private.showcase_demo set login_user_id = v_login;
  begin
    perform private.build_showcase_demo();
    v := v || ' it was built';
  exception when others then
    if sqlerrm not like '%is a member of a business that is not a demo%' || v_slug || '%Take the demo sign-in out of it%' then v := v || ' ' || sqlerrm; end if;
  end;
  if (select count(*) from public.organisations g where g.id in (v_real, v_org)) <> 2 then v := v || ' something was deleted'; end if;
  begin
    update public.memberships set status = 'suspended' where organisation_id = v_real and user_id = v_login;
    begin
      update public.memberships set status = 'active' where organisation_id = v_real and user_id = v_login;
      v := v || ' started again';
    exception when others then
      if sqlerrm not like 'This is the sign-in of the example business%' then v := v || ' ' || sqlerrm; end if;
    end;
    delete from public.memberships where organisation_id = v_real and user_id = v_login;
  exception when others then v := v || ' cannot be ended: ' || sqlerrm;
  end;
  if v = '' then npass := npass + 1; else fails := fails || ('S10' || v); end if;

  -- S11 the web address, or the business written down as the demo, is a real one: the same
  v := '';
  if exists (select 1 from public.organisations g where g.id = v_real) then
    update private.showcase_demo set organisation_id = v_real;
    begin
      perform private.build_showcase_demo();
      v := v || ' written down: it was built';
    exception when others then
      if sqlerrm not like '%' || v_slug || '%is not a demo%' then v := v || ' written down: ' || sqlerrm; end if;
    end;
    update private.showcase_demo set organisation_id = v_org;
    begin
      update public.organisations set slug = 'oakmere-old' where id = v_org;
      update public.organisations set slug = 'oakmere-demo' where id = v_real;
      begin
        perform private.build_showcase_demo();
        v := v || ' web address: it was built';
      exception when others then
        if sqlerrm not like '%oakmere-demo%is not a demo%' then v := v || ' web address: ' || sqlerrm; end if;
      end;
      if (select count(*) from public.organisations g where g.id in (v_real, v_org)) <> 2 then v := v || ' something was deleted'; end if;
      update public.organisations set slug = v_slug where id = v_real;
      update public.organisations set slug = 'oakmere-demo' where id = v_org;
    exception when others then v := v || ' ' || sqlerrm;
    end;
  else v := ' the real business is gone';
  end if;
  if v = '' then npass := npass + 1; else fails := fails || ('S11' || v); end if;

  -- S12 without any of that it is built again: the old demo and other demos of the sign-in go, the real business stays. The clean-up of visitors' demos leaves it alone too
  v := '';
  insert into public.organisations (name, slug) values ('A visitor''s demo', 'demo-' || substr(v_other::text, 1, 8)) returning id into v_demo2;
  update public.organisations set is_demo = true, demo_expires_at = now() + interval '1 day' where id = v_demo2;
  insert into public.roles (organisation_id, key, name, is_system) values (v_demo2, 'owner', 'Owner', true) returning id into v_role;
  insert into public.memberships (organisation_id, user_id, role_id) values (v_demo2, v_login, v_role);
  update public.organisations set demo_expires_at = now() - interval '1 hour' where id in (v_real, v_demo2);
  drop table if exists pg_temp.demo_people; -- the first build of this transaction left them
  analyze; -- else the plans of the second build are made for the empty tables of before the first
  -- (for S15 the last part of the HR step fails in this build, and it only warns again)
  execute replace(pg_get_functiondef('private.build_oakmere(uuid,uuid)'::regprocedure), 'raise exception ''demo HR step skipped', 'raise warning ''demo HR step skipped');
  v_def := pg_get_functiondef('public.hr_make_offer(uuid,integer,integer,text,date)'::regprocedure);
  execute regexp_replace(v_def, '\mbegin\M', E'begin\n  raise exception ''broken on purpose'';', 'i');
  begin
    perform private.build_showcase_demo();
    if exists (select 1 from public.organisations g where g.id in (v_org, v_demo2)) then v := v || ' an old demo is left'; end if;
    if not exists (select 1 from public.organisations g join private.showcase_demo d on d.organisation_id = g.id where g.slug = 'oakmere-demo' and g.is_demo) then v := v || ' no new demo'; end if;
    perform private.cleanup_demos();
  exception when others then v := v || ' ' || sqlerrm;
  end;
  if not exists (select 1 from public.organisations g where g.id = v_real) or not exists (select 1 from public.memberships m where m.organisation_id = v_real and m.user_id = v_other) then v := v || ' the real business is gone'; end if;
  if v = '' then npass := npass + 1; else fails := fails || ('S12' || v); end if;

  -- S15 when the HR step fails, all of it is undone and the rest is there
  v := ''; select d.organisation_id into v_org from private.showcase_demo d;
  if exists (select 1 from private.hr_letters x where x.organisation_id = v_org) or exists (select 1 from private.hr_vacancies x where x.organisation_id = v_org) or exists (select 1 from private.pay_rates x where x.organisation_id = v_org)
     or exists (select 1 from auth.users u where u.email like 'hr1@%') then v := v || ' half of it is left'; end if;
  if not exists (select 1 from public.shifts x where x.organisation_id = v_org) or not exists (select 1 from private.fin_days x where x.organisation_id = v_org) then v := v || ' the rest is missing'; end if;
  if v = '' then npass := npass + 1; else fails := fails || ('S15' || v); end if;

  if cardinality(fails) > 0 then raise exception E'SHOWCASE DEMO TESTS FAILED (%/15):\n  %', npass, array_to_string(fails, E'\n  '); end if;
  raise exception 'SHOWCASE DEMO TESTS PASSED (%/15)', npass;
end $t$;
