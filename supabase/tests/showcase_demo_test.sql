-- Taventra Hub · The showcase demo builds, with every step. Many steps of private.build_showcase_demo()
-- catch an error, warn "… skipped" and carry on, so a new access rule could empty part of the demo
-- unnoticed. Here every such warning is made an error (inside this rolled-back transaction).
-- Not tied to the time of day: it checks which records exist, never "today's" ones.
-- LOCAL HARNESS AND CI ONLY: it builds a whole business (about 9 s); never run it on live.
-- Self-rolling-back. success → "SHOWCASE DEMO TESTS PASSED (8/8)".
do $t$
declare
  r record; v_def text; v_login uuid := gen_random_uuid(); v_org uuid; v text; v_stock text; n int; v_day date; v_b uuid; fails text[] := '{}'; npass int := 0;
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
    raise exception E'SHOWCASE DEMO TESTS FAILED (%/8):\n  S2 a step failed: % [%]%', npass, sqlerrm, split_part(v, E'\n', 1),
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
  if v_stock is distinct from 'typed typed typed typed, typed typed typed typed' then v := v || ' stock ' || coalesce(v_stock, 'nothing'); end if;
  if exists (select 1 from jsonb_array_elements(public.fin_money_held(v_org, null, v_day) -> 'kinds') k where k ->> 'kind' in ('spa_vouchers', 'tips', 'room_deposits', 'event_deposits') and coalesce((k ->> 'end_pence')::bigint, 0) = 0) then v := v || ' money held ' || (public.fin_money_held(v_org, null, v_day) ->> 'kinds'); end if;
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from public.spa_vouchers w where w.organisation_id = v_org and w.paid_pence is null) or (select count(*) from public.spa_vouchers w where w.organisation_id = v_org) < 4 then v := v || ' vouchers'; end if;
  if (select string_agg(distinct d.colour, ',') from public.departments d where d.organisation_id = v_org and d.name = 'Spa') is distinct from 'pink' then v := v || ' the Spa''s colour'; end if;
  if v = '' then npass := npass + 1; else fails := fails || ('S7' || v); end if;

  -- S8 nobody who signs in can run any step of the builder
  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'private' and p.proname ~ '(^demo_|showcase_demo)' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  if v is null then npass := npass + 1; else fails := fails || ('S8 can be run: ' || v); end if;

  if cardinality(fails) > 0 then raise exception E'SHOWCASE DEMO TESTS FAILED (%/8):\n  %', npass, array_to_string(fails, E'\n  '); end if;
  raise exception 'SHOWCASE DEMO TESTS PASSED (%/8)', npass;
end $t$;
