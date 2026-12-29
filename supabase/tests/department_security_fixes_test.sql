-- Taventra Hub · Department home security fixes (22/12/2026): guards over an empty owner, Action Centre
-- owner notes, a department's checklists, prep lists and the 86 board, property-wide rota and clocking
-- settings, the department on a task, and saved rota templates and staff tags.
-- Migrations 20261223220000 to 20261223220060 and 20261223240000.
-- (Repairs nobody is assigned to: maintenance_test.sql, M13.)
-- Uses the default role templates. Every check runs; the message lists all that fail.
-- Nothing depends on the time of day.
-- Self-rolling-back. success → "DEPARTMENT SECURITY FIXES TESTS PASSED (32/32)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; who record; x record; v text; npass int := 0;
  fails text[] := '{}';
  -- Owner, general manager; department managers of the restaurant, kitchen, bar, housekeeping,
  -- maintenance and reception; head chef; bar supervisor; waiter; cook; cleaner; manager of the inn's
  -- restaurant (the inn has no kitchen); supervisor for the whole property; owner of another business.
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uh uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uq uuid := gen_random_uuid();
  ul uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); uw uuid := gen_random_uuid();
  uz uuid := gen_random_uuid();
  d_rs uuid; d_kt uuid; d_br uuid; d_hk uuid; d_mt uuid; d_rc uuid; d_r2 uuid;
  a0 uuid; a1 uuid; r0 uuid; s0 uuid; f0 uuid; m0 uuid := gen_random_uuid();
  ev uuid; et0 uuid; et1 uuid; tk_k uuid; tk_i uuid; tk_g uuid; tk_w uuid; tk_r uuid; tk_m uuid;
  c_k uuid; c_u uuid; cv uuid; pi uuid; pl uuid; pt uuid; pt_w uuid; e1 uuid; rv uuid; m_w uuid;
  p_k uuid; p_b uuid; p_r uuid; g_b uuid; g_r uuid; g_0 uuid;
  today date := (now() at time zone 'Europe/London')::date;
  t0 timestamptz := now() + interval '10 days';
  items constant text := '[{"kind":"check","label":"Check the fridge"}]';
  wk constant text := '{1,2,3,4,5,6,7}';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal1') returns text language plpgsql as $b$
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
        return 'ERR:' || sqlstate;
      end;
    end $b$ $f$;
  -- One statement that changes something: undone when it works, so the next person starts the same.
  execute $f$
    create function pg_temp.try_as(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      begin
        r := pg_temp.as_user(p_uid, p_sql);
        if r like 'ERR%' then return r; end if;
        raise exception 'undo' using errcode = 'UU001';
      exception when sqlstate 'UU001' then return 'ok:' || r;
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sec-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, um, uk, ub, uh, ux, ur, uc, us, ut, uq, ul, u2, uw, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'SEC A', 'sec-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'SEC B', 'sec-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  update public.organisations set created_at = now() - interval '60 days' where id in (org, org_b);
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, key from public.modules, unnest(array[org, org_b]) o where status = 'available' on conflict do nothing;

  -- Names say nothing: only the kind counts.
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar and grill', 'foh') returning id into d_rs;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Back of house', 'kitchen') returning id into d_kt;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Snug', 'bar') returning id into d_br;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Rooms', 'housekeeping') returning id into d_hk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Estates', 'maintenance') returning id into d_mt;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Desk', 'reception') returning id into d_rc;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Inn restaurant', 'foh') returning id into d_r2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Weddings', 'events');

  for who in select * from (values
      (ug, 'general_manager', loc, null::uuid), (um, 'department_manager', loc, d_rs), (uk, 'department_manager', loc, d_kt),
      (ub, 'department_manager', loc, d_br), (uh, 'department_manager', loc, d_hk), (ux, 'department_manager', loc, d_mt),
      (ur, 'department_manager', loc, d_rc), (uc, 'head_chef', loc, d_kt), (us, 'supervisor', loc, d_br),
      (ut, 'team_member', loc, d_rs), (uq, 'team_member', loc, d_kt), (ul, 'team_member', loc, d_hk),
      (u2, 'department_manager', loc2, d_r2), (uw, 'supervisor', loc, null)) z(u, r, l, d) loop
    with m as (
      insert into public.memberships (organisation_id, user_id, role_id)
      select org, who.u, r.id from public.roles r where r.organisation_id = org and r.key = who.r returning id)
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select org, m.id, who.l, who.d from m;
  end loop;
  select id into m_w from public.memberships where organisation_id = org and user_id = ut;

  -- Records nobody owns (never given to anyone, or the person's account is gone).
  r0 := pg_temp.as_user(uo, format('select public.au_start_run(%L, %L)', pg_temp.as_user(uo, format(
          'select public.au_save_template(%L, null, %L, ''Walk'', null, ''other'', 80, ''weekly'', ''[{"section":"Bar","label":"Clean","weight":1},{"section":"Bar","label":"Dry","weight":1}]'')', org, loc)), loc))::uuid;
  insert into public.au_actions (organisation_id, location_id, run_id, question_id, title, due_on, assigned_to)
  select org, loc, r0, q.id, q.label, today, case q.label when 'Dry' then ut end
  from public.au_questions q join public.au_runs r on r.version_id = q.version_id where r.id = r0;
  select id into a0 from public.au_actions where run_id = r0 and assigned_to is null;
  select id into a1 from public.au_actions where run_id = r0 and assigned_to = ut;
  perform pg_temp.as_user(uo, format('select public.st_save_item(%L, null, %L, ''Gin'', ''alcohol'', ''bottle'', null, null, null, 1850, 5, 2, 10)', org, loc));
  s0 := pg_temp.as_user(uo, format('select public.st_start_stocktake(%L, %L, null, gen_random_uuid())', org, loc))::uuid;
  update public.au_runs set started_by = null where id = r0;
  update public.st_stocktakes set started_by = null where id = s0;
  insert into public.fnb_refusals (organisation_id, location_id, occurred_at, area, product, reason, recorded_by)
  values (org, loc, now(), 'bar', 'alcohol', 'no_id', null) returning id into f0;
  ev := pg_temp.as_user(uo, format('select public.ev_save_event(%L, null, %L, null, ''Wedding'', ''wedding'', %L, %L, 80, null, null, null, null, ''{}'')', org, loc, t0, t0 + interval '6 hours'))::uuid;
  perform pg_temp.as_user(uo, format('select public.ev_set_status(%L, %L, ''confirmed'', null)', org, ev));
  insert into public.ev_tasks (organisation_id, event_id, title, due_on) values (org, ev, 'Book florist', today + 3) returning id into et0;
  insert into public.ev_tasks (organisation_id, event_id, title, due_on, assignee_id) values (org, ev, 'Fold napkins', today + 3, ut) returning id into et1;
  insert into public.ev_menus (id, organisation_id, event_id, version, file_path, file_name, mime_type, size_bytes, uploaded_by)
  values (m0, org, ev, 1, org || '/' || ev || '/' || m0 || '.pdf', 'menu.pdf', 'application/pdf', 10, null);

  -- Overdue tasks for the Action Centre: the kitchen's, the inn's and one for the whole business.
  insert into public.tasks (organisation_id, location_id, department_id, title, due_at) values (org, loc, d_kt, 'Kitchen secret', now() - interval '2 days') returning id into tk_k;
  insert into public.tasks (organisation_id, location_id, department_id, title, due_at) values (org, loc2, d_r2, 'Inn secret', now() - interval '2 days') returning id into tk_i;
  insert into public.tasks (organisation_id, title, due_at) values (org, 'Everybody', now() - interval '2 days') returning id into tk_g;
  v := concat_ws('|', pg_temp.as_user(uo, format('select public.set_action_item(%L, ''task_overdue'', %L, ''assign'', %L)', org, tk_k, uk)),
    pg_temp.as_user(uc, format('select public.set_action_item(%L, ''task_overdue'', %L, ''snooze'', null, now() + interval ''1 day'', ''Oven part ordered'')', org, tk_k)),
    pg_temp.as_user(uo, format('select public.set_action_item(%L, ''task_overdue'', %L, ''take'')', org, tk_i)),
    pg_temp.as_user(uo, format('select public.set_action_item(%L, ''task_overdue'', %L, ''take'')', org, tk_g)));
  if v like '%ERR%' then raise exception 'DEPARTMENT SECURITY FIXES set-up action items %', v; end if;

  c_k := pg_temp.as_user(uo, format('select public.save_checklist_template(%L, null, %L, ''Kitchen open'', null, ''opening'', ''daily'', %L, null, %L, %L)', org, loc, wk, items, d_kt))::uuid;
  c_u := pg_temp.as_user(uo, format('select public.save_checklist_template(%L, null, %L, ''Hotel round'', null, ''opening'', ''daily'', %L, null, %L, null)', org, loc, wk, items))::uuid;
  select current_version_id into cv from public.checklist_templates where id = c_k;

  pi := pg_temp.as_user(uo, format('select public.fnb_prep_item_save(%L, null, %L, ''Stock'', null, ''litre'', 5, null, null, null, 1)', org, loc))::uuid;
  pl := pg_temp.as_user(uo, format('select public.fnb_build_prep_list(%L, %L, %L, ''all_day'')', org, loc, today))::uuid;
  select id into pt from public.fnb_prep_tasks where list_id = pl;
  pt_w := pg_temp.as_user(uo, format('select public.fnb_prep_task_save(%L, null, %L, ''Polish spoons'', 1, ''each'', %L, null)', org, pl, m_w))::uuid;
  e1 := pg_temp.as_user(uo, format('select public.fnb_eighty_six_mark(%L, %L, ''Lamb'', ''kitchen'', ''ran_out'', null, null, null)', org, loc))::uuid;

  insert into public.rota_opening_hours (organisation_id, location_id, weekday, opens_at, closes_at) values (org, loc, 1, '11:00', '23:00');
  insert into public.rota_time_bands (organisation_id, location_id, name, starts_at, ends_at) values (org, loc, 'Dinner', '17:00', '22:00');
  insert into public.rota_events (organisation_id, location_id, kind, name, starts_on, ends_on) values (org, loc, 'blackout', 'Christmas', today + 3, today + 4) returning id into rv;
  insert into public.clock_settings (organisation_id, location_id, method) values (org, loc, 'kiosk');
  insert into public.tasks (organisation_id, location_id, title, assignee_id) values (org, loc, 'Waiter job', ut) returning id into tk_w;
  insert into public.tasks (organisation_id, location_id, department_id, title, assignee_id, recurrence, due_at)
  values (org, loc, d_kt, 'Weekly, kitchen', ut, 'weekly', now() + interval '1 day') returning id into tk_r;
  insert into public.tasks (organisation_id, location_id, department_id, title, assignee_id) values (org, loc, d_rs, 'Restaurant job', um) returning id into tk_m;

  -- Saved rota templates: the kitchen's, one for both departments, the restaurant's; tags: one worn in
  -- both departments, one in the restaurant only, one nobody wears.
  insert into public.rota_templates (organisation_id, location_id, name) values (org, loc, 'Kitchen') returning id into p_k;
  insert into public.rota_templates (organisation_id, location_id, name) values (org, loc, 'Both') returning id into p_b;
  insert into public.rota_templates (organisation_id, location_id, name) values (org, loc, 'Restaurant') returning id into p_r;
  insert into public.rota_template_shifts (organisation_id, template_id, weekday, start_time, end_time, department_id)
  select org, z.t, 1, '09:00', '17:00', z.d from (values (p_k, d_kt), (p_b, d_kt), (p_b, d_rs), (p_r, d_rs)) z(t, d);
  insert into public.rota_tags (organisation_id, name) values (org, 'First aider') returning id into g_b;
  insert into public.rota_tags (organisation_id, name) values (org, 'Barista') returning id into g_r;
  insert into public.rota_tags (organisation_id, name) values (org, 'Unused') returning id into g_0;
  insert into public.rota_tag_members (organisation_id, tag_id, membership_id)
  select org, z.g, m.id from (values (g_b, uq), (g_b, ut), (g_r, ut)) z(g, u) join public.memberships m on m.user_id = z.u and m.organisation_id = org;

  if num_nulls(p_k, p_b, p_r, g_b, g_r, g_0, org_b, a0, a1, r0, s0, f0, ev, et0, et1, c_k, c_u, cv, pi, pl, pt, pt_w, e1, rv, m_w) > 0 then
    raise exception 'DEPARTMENT SECURITY FIXES set-up failed'; end if;

  -- Each row: check, person, statement, expected answer ('ok' = works, 'no' = refused or nothing changed).
  -- A check (its first word) passes only when all its rows do.
  create temp table chk (id text, who text, u uuid, sql text, want text, got text) on commit drop;

  -- ===== N: a record nobody owns is not everybody's =====
  insert into chk select 'N' || w.n, p.w, p.u, w.sql, case p.w when 'owner' then 'ok' else 'no' end
  from (values ('waiter', ut), ('cleaner', ul), ('inn manager', u2), ('other business', uz), ('owner', uo)) p(w, u),
    (values (1, format('select public.au_set_action_status(%L, ''done'', ''Closed it'')', a0)),
      (2, format('select public.ev_set_task_done(%L, %L, true)', org, et0)),
      (3, format('select public.au_cancel_run(%L)', r0)),
      (4, format('select public.st_cancel_stocktake(%L, %L)', org, s0)),
      (5, format('select public.ev_withdraw_menu(%L, %L)', org, m0)),
      (6, format('select public.fnb_add_refusal_note(%L, %L, ''Seen'')', org, f0))) w(n, sql);
  -- The head chef may attach menus, so may withdraw their own: this one is nobody's
  insert into chk values ('N5', 'head chef', uc, format('select public.ev_withdraw_menu(%L, %L)', org, m0), 'no');
  -- The person it was given to still does it
  insert into chk select 'N7', 'waiter, own ' || w.n, ut, w.sql, 'ok'
  from (values ('audit action', format('select public.au_set_action_status(%L, ''done'', ''Closed it'')', a1)),
      ('event task', format('select public.ev_set_task_done(%L, %L, true)', org, et1))) w(n, sql);

  -- ===== A: Action Centre owners and notes =====
  insert into chk select 'A1', p.w, p.u, format('select string_agg(title, '','' order by title) from public.action_item_states where organisation_id = %L', org), p.n
  from (values ('owner', uo, 'Everybody,Inn secret,Kitchen secret'), ('general manager', ug, 'Kitchen secret'), ('kitchen manager who has it', uk, 'Kitchen secret'),
    ('head chef who snoozed it', uc, 'Kitchen secret'), ('restaurant manager', um, ''), ('inn manager', u2, ''), ('bar supervisor', us, ''),
    ('whole-property supervisor', uw, 'Kitchen secret'), ('waiter', ut, ''), ('other business', uz, '')) p(w, u, n);
  -- The Action Centre still gives a department manager the owner's name, the snooze and the note
  insert into chk select 'A2', p.w, p.u, format('select concat_ws(''/'', (owner_id = %L)::text, (owner_name is not null)::text, (snoozed_until is not null)::text, snooze_note)
      from public.action_centre(%L) where ref_id = %L', uk, org, tk_k), p.n
  from (values ('kitchen manager', uk, 'true/true/true/Oven part ordered'), ('head chef', uc, 'true/true/true/Oven part ordered'),
    ('general manager', ug, 'true/true/true/Oven part ordered'), ('restaurant manager', um, '')) p(w, u, n);
  -- Whoever may see the item changes its state, also when somebody else changed it last
  insert into chk select 'A3', p.w || ': ' || a.a, p.u, format('select public.set_action_item(%L, ''task_overdue'', %L, %s)', org, tk_k, a.a), p.n
  from (values ('kitchen manager', uk, 'ok'), ('head chef', uc, 'ok'), ('general manager', ug, 'ok'), ('restaurant manager', um, 'no'), ('inn manager', u2, 'no'), ('waiter', ut, 'no')) p(w, u, n),
    (values ('''take'''), ('''release'''), ('''unsnooze'''), ('''snooze'', null, now() + interval ''2 hours'', ''Later''')) a(a);
  insert into chk select 'A4', p.w, p.u, w.sql, 'no' from (values ('restaurant manager', um), ('kitchen manager', uk)) p(w, u),
    (values (format('with u as (update public.action_item_states set snooze_note = ''x'' where organisation_id = %L returning 1) select 1/count(*) from u', org)),
      (format('insert into public.action_item_states (organisation_id, kind, ref_id) values (%L, ''task_overdue'', gen_random_uuid())', org))) w(sql);
  insert into chk select 'A5', 'property on the row', uo, format('select string_agg(coalesce((location_id = %L)::text, ''-''), '','' order by title) from public.action_item_states where organisation_id = %L', loc, org), '-,false,true';

  -- ===== C: a department's checklists =====
  insert into chk select 'C1', p.w || ': ' || w.n, p.u, w.sql, p.n
  from (values ('owner', uo, 'ok'), ('general manager', ug, 'ok'), ('kitchen manager', uk, 'ok'), ('head chef', uc, 'ok'),
      ('restaurant manager', um, 'no'), ('housekeeping manager', uh, 'no'), ('inn manager', u2, 'no'), ('waiter', ut, 'no')) p(w, u, n),
    (values ('new version', format('select public.save_checklist_template(%L, %L, %L, ''Kitchen open'', null, ''opening'', ''daily'', %L, null, %L, %L, p_seen => (select updated_at from public.checklist_templates where id = %L))', org, c_k, loc, wk, items, d_kt, c_k)),
      ('untag', format('select public.save_checklist_template(%L, %L, %L, ''Kitchen open'', null, ''opening'', ''daily'', %L, null, %L, null, p_seen => (select updated_at from public.checklist_templates where id = %L))', org, c_k, loc, wk, items, c_k)),
      ('untag directly', format('with u as (update public.checklist_templates set department_id = null where id = %L returning 1) select 1/count(*) from u', c_k)),
      ('archive', format('with u as (update public.checklist_templates set archived_at = now() where id = %L returning 1) select 1/count(*) from u', c_k)),
      ('version directly', format('insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (%L, %L, 9)', org, c_k)),
      ('item directly', format('insert into public.checklist_items (organisation_id, version_id, position, kind, label) values (%L, %L, 9, ''check'', ''Extra'')', org, cv)),
      ('new one in the kitchen', format('select public.save_checklist_template(%L, null, %L, ''Close'', null, ''closing'', ''daily'', %L, null, %L, %L)', org, loc, wk, items, d_kt)),
      ('tag', format('with u as (update public.checklist_templates set department_id = %L where id = %L returning 1) select 1/count(*) from u', d_kt, c_u))) w(n, sql);
  -- Without a department: the rule from before. Into their own department: allowed. Out to another's: not.
  insert into chk select 'C2', p.w || ': ' || w.n, p.u, w.sql, 'ok' from (values ('restaurant manager', um, d_rs), ('housekeeping manager', uh, d_hk)) p(w, u, d),
    lateral (values ('edit', format('select public.save_checklist_template(%L, %L, %L, ''Hotel round'', null, ''opening'', ''daily'', %L, null, %L, null, p_seen => (select updated_at from public.checklist_templates where id = %L))', org, c_u, loc, wk, items, c_u)),
      ('archive', format('with u as (update public.checklist_templates set archived_at = now() where id = %L returning 1) select 1/count(*) from u', c_u)),
      ('tag as own', format('select public.save_checklist_template(%L, %L, %L, ''Hotel round'', null, ''opening'', ''daily'', %L, null, %L, %L, p_seen => (select updated_at from public.checklist_templates where id = %L))', org, c_u, loc, wk, items, p.d, c_u))) w(n, sql);
  insert into chk values ('C2', 'kitchen manager gives it to the bar', uk, format('select public.save_checklist_template(%L, %L, %L, ''Kitchen open'', null, ''opening'', ''daily'', %L, null, %L, %L, p_seen => (select updated_at from public.checklist_templates where id = %L))', org, c_k, loc, wk, items, d_br, c_k), 'no');
  -- Reading and completing stay open to the property
  insert into chk select 'C3', p.w || ': ' || w.n, p.u, w.sql, 'ok' from (values ('waiter', ut), ('restaurant manager', um), ('cleaner', ul)) p(w, u),
    (values ('read', format('select 1/count(*) from public.checklist_templates where id = %L', c_k)),
      ('start', format('insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date) values (%L, %L, %L, %L, %L)', org, loc, c_k, cv, today))) w(n, sql);

  -- ===== K: prep lists and the 86 board =====
  insert into chk select 'K1', p.w || ': ' || w.n, p.u, w.sql, p.n
  from (values ('owner', uo, 'ok'), ('general manager', ug, 'ok'), ('kitchen manager', uk, 'ok'), ('head chef', uc, 'ok'), ('restaurant manager', um, 'no'),
      ('bar manager', ub, 'no'), ('housekeeping manager', uh, 'no'), ('maintenance manager', ux, 'no'), ('reception manager', ur, 'no'), ('inn manager', u2, 'no')) p(w, u, n),
    (values ('item', format('select public.fnb_prep_item_save(%L, null, %L, ''Jus'', null, ''litre'', 5, null, null, null, 1)', org, loc)),
      ('archive', format('select public.fnb_prep_item_archive(%L, %L, true)', org, pi)),
      ('build', format('select public.fnb_build_prep_list(%L, %L, %L, ''evening'')', org, loc, today)),
      ('close', format('select public.fnb_prep_list_close(%L, %L)', org, pl)),
      ('task', format('select public.fnb_prep_task_save(%L, null, %L, ''Peel'', 1, ''kg'', null, null)', org, pl)),
      ('tick', format('select public.fnb_prep_task_set_status(%L, %L, ''done'', null)', org, pt))) w(n, sql);
  insert into chk select 'K2', p.w, p.u, format('select public.fnb_prep_task_set_status(%L, %L, ''done'', null)', org, p.t), p.n
  from (values ('cook', uq, pt, 'ok'), ('waiter', ut, pt, 'no'), ('cleaner', ul, pt, 'no'), ('waiter, given to them', ut, pt_w, 'ok'), ('cleaner, given to the waiter', ul, pt_w, 'no')) p(w, u, t, n);
  insert into chk select 'K3', p.w || ': ' || w.n, p.u, w.sql, p.n
  from (values ('owner', uo, 'ok'), ('kitchen manager', uk, 'ok'), ('cook', uq, 'ok'), ('bar manager', ub, 'ok'), ('bar supervisor', us, 'ok'), ('restaurant manager', um, 'ok'), ('waiter', ut, 'ok'),
      ('whole-property supervisor', uw, 'ok'), ('housekeeping manager', uh, 'no'), ('cleaner', ul, 'no'), ('maintenance manager', ux, 'no'), ('reception manager', ur, 'no'), ('inn manager', u2, 'no')) p(w, u, n),
    (values ('mark', format('select public.fnb_eighty_six_mark(%L, %L, ''Cod'', ''kitchen'', ''ran_out'', null, null, null)', org, loc)),
      ('back', format('select public.fnb_eighty_six_back(%L, %L)', org, e1))) w(n, sql);
  -- The inn has no kitchen: whoever holds the permission there
  insert into chk values ('K4', 'inn manager builds', u2, format('select public.fnb_build_prep_list(%L, %L, %L, ''all_day'')', org, loc2, today), 'ok'),
    ('K4', 'inn manager marks', u2, format('select public.fnb_eighty_six_mark(%L, %L, ''Cod'', ''kitchen'', ''ran_out'', null, null, null)', org, loc2), 'ok');
  insert into chk select 'K5', p.w, p.u, format('select concat_ws(''/'', (select count(*) from public.fnb_prep_tasks where list_id = %L), (select count(*) from public.fnb_eighty_six where id = %L))', pl, e1), '2/1'
  from (values ('cleaner', ul), ('reception manager', ur), ('cook', uq)) p(w, u);
  insert into chk select 'K6', p.w, p.u, format('select concat_ws(''/'', prep, eighty_six) from public.my_kitchen_board_locations(%L) where location_id = %L', org, p.l), p.n
  from (values ('owner', uo, loc, 't/t'), ('cook', uq, loc, 't/t'), ('waiter', ut, loc, 'f/t'), ('bar supervisor', us, loc, 'f/t'), ('cleaner', ul, loc, ''), ('inn manager', u2, loc2, 't/t'), ('inn manager, hotel', u2, loc, ''),
    ('other business', uz, loc, '')) p(w, u, l, n);

  -- ===== R: rota settings and clocking for the whole property =====
  insert into chk select 'R1', p.w || ': ' || w.n, p.u, w.sql, p.n
  from (values ('owner', uo, 'ok'), ('general manager', ug, 'ok'), ('kitchen manager', uk, 'no'), ('head chef', uc, 'no'), ('restaurant manager', um, 'no'), ('inn manager', u2, 'no')) p(w, u, n),
    (values ('add blackout', format('insert into public.rota_events (organisation_id, location_id, kind, name, starts_on, ends_on) values (%L, %L, ''blackout'', ''New Year'', %L, %L)', org, loc, today + 9, today + 9)),
      ('add event', format('insert into public.rota_events (organisation_id, location_id, kind, name, starts_on, ends_on) values (%L, %L, ''event'', ''Party'', %L, %L)', org, loc, today + 9, today + 9)),
      ('change blackout', format('with u as (update public.rota_events set ends_on = ends_on + 1 where id = %L returning 1) select 1/count(*) from u', rv)),
      ('remove blackout', format('with u as (delete from public.rota_events where id = %L returning 1) select 1/count(*) from u', rv)),
      ('add hours', format('insert into public.rota_opening_hours (organisation_id, location_id, weekday, opens_at, closes_at) values (%L, %L, 2, ''10:00'', ''12:00'')', org, loc)),
      ('remove hours', format('with u as (delete from public.rota_opening_hours where location_id = %L returning 1) select 1/count(*) from u', loc)),
      ('add band', format('insert into public.rota_time_bands (organisation_id, location_id, name, starts_at, ends_at) values (%L, %L, ''Lunch'', ''11:00'', ''14:00'')', org, loc)),
      ('change band', format('with u as (update public.rota_time_bands set name = ''Tea'' where location_id = %L returning 1) select 1/count(*) from u', loc)),
      ('remove band', format('with u as (delete from public.rota_time_bands where location_id = %L returning 1) select 1/count(*) from u', loc))) w(n, sql);
  insert into chk select 'R2', p.w, p.u, format('select concat_ws(''/'', (select count(*) from public.rota_events where location_id = %1$L), (select count(*) from public.rota_opening_hours where location_id = %1$L),
      (select count(*) from public.rota_time_bands where location_id = %1$L))', loc), '1/1/1'
  from (values ('kitchen manager', uk), ('waiter', ut), ('general manager', ug)) p(w, u);
  insert into chk select 'R3', p.w || ': ' || w.n, p.u, w.sql, p.n
  from (values ('owner', uo, 'ok'), ('general manager', ug, 'ok'), ('kitchen manager', uk, 'no'), ('restaurant manager', um, 'no'), ('inn manager', u2, 'no'), ('whole-property supervisor', uw, 'no')) p(w, u, n),
    (values ('kiosk link', format('select public.create_kiosk_link(%L)', loc)), ('QR code', format('select public.rotate_clock_qr(%L)', loc)),
      ('settings', format('with u as (update public.clock_settings set auto_approve = false where location_id = %L returning 1) select 1/count(*) from u', loc))) w(n, sql);
  insert into chk values ('R3', 'inn restaurant manager sets up the inn', u2, format('insert into public.clock_settings (organisation_id, location_id, method) values (%L, %L, ''kiosk'')', org, loc2), 'no'),
    ('R3', 'general manager moves it to the inn', ug, format('with u as (update public.clock_settings set location_id = %L where location_id = %L returning 1) select 1/count(*) from u', loc2, loc), 'no'),
    ('R3', 'kitchen manager still reads them', uk, format('select 1/count(*) from public.clock_settings where location_id = %L', loc), 'ok');

  -- ===== P: saved rota templates and staff tags =====
  insert into chk select 'P1', p.w, p.u, format('select string_agg(name, '','' order by name) from public.rota_templates where organisation_id = %L', org), p.n
  from (values ('owner', uo, 'Both,Kitchen,Restaurant'), ('general manager', ug, 'Both,Kitchen,Restaurant'), ('restaurant manager', um, 'Both,Restaurant'), ('kitchen manager', uk, 'Both,Kitchen'),
    ('housekeeping manager', uh, ''), ('inn manager', u2, ''), ('waiter', ut, ''), ('other business', uz, '')) p(w, u, n);
  insert into chk select 'P2', p.w || ': ' || w.n, p.u, format(w.sql, p.t), p.n
  from (values ('owner, kitchen', uo, p_k, 'ok'), ('general manager, both', ug, p_b, 'ok'), ('kitchen manager, kitchen', uk, p_k, 'ok'), ('restaurant manager, restaurant', um, p_r, 'ok'),
      ('restaurant manager, kitchen', um, p_k, 'no'), ('restaurant manager, both', um, p_b, 'no'), ('kitchen manager, both', uk, p_b, 'no'), ('housekeeping manager, kitchen', uh, p_k, 'no'),
      ('inn manager, kitchen', u2, p_k, 'no'), ('waiter, restaurant', ut, p_r, 'no'), ('other business', uz, p_k, 'no')) p(w, u, t, n),
    (values ('delete', 'with u as (delete from public.rota_templates where id = %L returning 1) select 1/count(*) from u'),
      ('rename', 'with u as (update public.rota_templates set name = ''X'' where id = %L returning 1) select 1/count(*) from u')) w(n, sql);
  -- Saving a week still works: the new template is seen by its maker before it has shifts
  insert into chk select 'P3', p.w, p.u, format('insert into public.rota_templates (organisation_id, location_id, name) values (%L, %L, ''Mine'')', org, loc), p.n
  from (values ('restaurant manager', um, 'ok'), ('owner', uo, 'ok'), ('inn manager', u2, 'no'), ('waiter', ut, 'no')) p(w, u, n);
  insert into chk select 'P4', p.w || ': ' || w.n, p.u, format(w.sql, p.g), p.n
  from (values ('owner, both', uo, g_b, 'ok'), ('general manager, both', ug, g_b, 'ok'), ('restaurant manager, both', um, g_b, 'no'), ('kitchen manager, both', uk, g_b, 'no'),
      ('restaurant manager, own team', um, g_r, 'ok'), ('kitchen manager, restaurant', uk, g_r, 'no'), ('inn manager, restaurant', u2, g_r, 'no'), ('restaurant manager, unused', um, g_0, 'ok'),
      ('waiter', ut, g_r, 'no'), ('other business', uz, g_0, 'no')) p(w, u, g, n),
    (values ('delete', 'with u as (delete from public.rota_tags where id = %L returning 1) select 1/count(*) from u'),
      ('recolour', 'with u as (update public.rota_tags set colour = ''teal'' where id = %L returning 1) select 1/count(*) from u')) w(n, sql);

  -- ===== T: the department on a task =====
  insert into chk select 'T1', p.w || ', for themselves', p.u, format('insert into public.tasks (organisation_id, location_id, department_id, title, assignee_id) values (%L, %L, %L, ''Mine'', %L)', org, loc, p.d, p.u), p.n
  from (values ('waiter, kitchen', ut, d_kt, 'no'), ('waiter, restaurant', ut, d_rs, 'ok'), ('waiter, no department', ut, null, 'ok'), ('restaurant manager, kitchen', um, d_kt, 'no'),
    ('restaurant manager, restaurant', um, d_rs, 'ok'), ('general manager, kitchen', ug, d_kt, 'ok'), ('owner, kitchen', uo, d_kt, 'ok'), ('whole-property supervisor, kitchen', uw, d_kt, 'ok')) p(w, u, d, n);
  insert into chk select 'T2', p.w, p.u, format('with u as (update public.tasks set department_id = %L where id = %L returning 1) select 1/count(*) from u', p.d, tk_m), p.n
  from (values ('assignee moves it to the kitchen', um, d_kt, 'no'), ('general manager moves it', ug, d_kt, 'ok'), ('assignee takes the department off', um, null, 'ok')) p(w, u, d, n);
  insert into chk values ('T3', 'waiter finishes a repeating kitchen task', ut, format('with u as (update public.tasks set status = ''done'' where id = %L returning 1) select 1/count(*) from u', tk_r), 'ok'),
    ('T3', 'waiter hands over to the kitchen', ut, format('select public.create_handover(%L, %L, %L, ''Evening'', ''Fridge door sticks'', ''[]'')', org, loc, d_kt), 'ok'),
    ('T3', 'waiter finishes their own', ut, format('with u as (update public.tasks set status = ''done'' where id = %L returning 1) select 1/count(*) from u', tk_w), 'ok');

  for x in select ctid, * from chk loop
    v := pg_temp.try_as(x.u, x.sql || case when x.sql like 'insert %' then ' returning 1' else '' end);
    v := case when x.want = 'ok' then case when v like 'ok:%' then 'ok' else v end
              when x.want = 'no' then case when v in ('ERR:42501', 'ERR:P0001', 'ERR:P0002', 'ERR:22012') then 'no' else v end
              else regexp_replace(v, '^ok:', '') end;
    update chk set got = v where ctid = x.ctid;
  end loop;

  -- S1 Privileges: nothing for signed-out people; the plain permission test is nobody's to call
  insert into chk select 'S1', p.f, null, '', p.n, (case when to_regprocedure(p.f) is null then 'missing'
      else concat_ws('/', has_function_privilege('anon', to_regprocedure(p.f), 'execute'), has_function_privilege('authenticated', to_regprocedure(p.f), 'execute')) end)
  from (values ('private.action_item_states_of(uuid)', 'f/t'), ('private.action_item_state_put(uuid,text,uuid,text,text,uuid,uuid,timestamptz,text)', 'f/t'),
    ('private.fnb_holds(uuid,uuid,text)', 'f/f'), ('private.rls_eighty_six_locations()', 'f/t'), ('public.my_kitchen_board_locations(uuid)', 'f/t'),
    ('private.rls_rota_templates(boolean)', 'f/t'), ('private.rls_rota_tags_to_change()', 'f/t')) p(f, n);

  if exists (select 1 from chk where got is distinct from want) then
    select array_agg(c.id || ' ' || c.who || ' → ' || coalesce(c.got, 'null') || ' (wanted ' || c.want || ')' order by c.id, c.who) into fails from chk c where c.got is distinct from c.want;
    raise exception E'DEPARTMENT SECURITY FIXES TESTS FAILED: %', array_to_string(fails, E'\n  ');
  end if;
  select count(distinct id) into npass from chk;
  raise exception 'DEPARTMENT SECURITY FIXES TESTS PASSED (%/32)', npass;
end $t$;
