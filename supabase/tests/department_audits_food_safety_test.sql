-- Taventra Hub · Department limits on food-safety set-up and audits (22/12/2026).
-- Food-safety set-up (equipment, cleaning schedule, HACCP plans, supplier approval) belongs to the
-- property's kitchen and to people who cover the whole property; an audit's actions, cancelling,
-- approving and templates belong to people who cover the whole property and to whoever started or made it.
-- Migrations 20261223240010 and 20261223240020. Every check runs; the message lists all that fail.
-- Nothing depends on the time of day.
-- Self-rolling-back. success → "DEPARTMENT AUDITS FOOD SAFETY TESTS PASSED (23/23)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc3 uuid; who record; x record; v text; npass int := 0; fails text[];
  -- Owner, general manager, spa manager, restaurant manager, kitchen manager, bar manager, head chef,
  -- kitchen supervisor, duty manager, department manager for the whole property, restaurant manager at the
  -- inn (no kitchen), manager of the spa and the kitchen, kitchen here but spa at the lodge, waiter, other business.
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ur uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  d_sp uuid; d_rs uuid; d_kt uuid; d_br uuid; d_r2 uuid; d_s3 uuid;
  e1 uuid; e2 uuid; e3 uuid; c1 uuid; c2 uuid; c3 uuid; hv uuid; hp uuid; hd uuid; sup uuid; doc uuid;
  t_o uuid; t_s uuid; t_all uuid; t_0 uuid; t_2 uuid;
  r_k uuid; r_s uuid; r_v uuid; r_ks uuid; r_ss uuid; r_0 uuid; r_2 uuid; a_k uuid; a_s uuid; a_0 uuid; a_2 uuid; a_d uuid;
  today date := (now() at time zone 'Europe/London')::date;
  qs constant text := '[{"section":"Main","label":"Clean","weight":1},{"section":"Main","label":"Dry","weight":1}]';
  draft constant text := '{"scope":"Kitchen","guide":"sfbb","prerequisites":{"cleaning":true},"steps":[{"name":"Storage","description":"Fridges","hazards":[{"type":"physical","description":"Damage","control":"Check"}],"ccp":null}]}';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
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
  -- An audit, submitted with one failed point (which becomes an action) when p_owner is given.
  execute $f$
    create function pg_temp.audit(p_uid uuid, p_template uuid, p_location uuid, p_owner uuid) returns uuid language plpgsql as $b$
    declare v_run text; q record; v text;
    begin
      v_run := pg_temp.as_user(p_uid, format('select public.au_start_run(%L, %L, gen_random_uuid())', p_template, p_location));
      if p_owner is null then return v_run::uuid; end if;
      for q in select qu.id, qu.label from public.au_questions qu join public.au_runs r on r.version_id = qu.version_id where r.id = v_run::uuid loop
        v := pg_temp.as_user(p_uid, format('select public.au_record_answer(%L, %L, %L, ''Seen'', null, %L, null, gen_random_uuid())',
               v_run, q.id, case q.label when 'Dry' then 'fail' else 'pass' end, case q.label when 'Dry' then p_owner end));
        if v like 'ERR%' then raise exception 'set-up answer %', v; end if;
      end loop;
      v := pg_temp.as_user(p_uid, format('select public.au_submit_run(%L, null)', v_run));
      if v like 'ERR%' then raise exception 'set-up submit %', v; end if;
      return v_run::uuid;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'daf-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, us, ur, uk, ub, uh, uv, ud, uw, u2, u3, ux, ut, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'DAF A', 'daf-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'DAF B', 'daf-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.locations (organisation_id, name) values (org, 'Lodge A') returning id into loc3;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  -- Daily operations stays off: the rules must not depend on it.
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org, org_b]) o, unnest(array['food_safety', 'audits', 'stock']) k on conflict do nothing;
  delete from public.organisation_modules where organisation_id = org and module_key = 'daily_operations';

  -- Names say nothing: only the kind counts. The inn has only an archived kitchen.
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen garden spa', 'other') returning id into d_sp;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar and grill', 'foh') returning id into d_rs;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Back of house', 'kitchen') returning id into d_kt;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Snug', 'bar') returning id into d_br;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Inn restaurant', 'foh') returning id into d_r2;
  insert into public.departments (organisation_id, location_id, name, kind, archived_at) values (org, loc2, 'Old kitchen', 'kitchen', now());
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc3, 'Lodge kitchen', 'kitchen');
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc3, 'Lodge spa', 'other') returning id into d_s3;

  for who in select * from (values
      (ug, 'general_manager'), (us, 'department_manager'), (ur, 'department_manager'), (uk, 'department_manager'),
      (ub, 'department_manager'), (uh, 'head_chef'), (uv, 'supervisor'), (ud, 'duty_manager'), (uw, 'department_manager'),
      (u2, 'department_manager'), (u3, 'department_manager'), (ux, 'department_manager'), (ut, 'team_member')) z(u, r) loop
    insert into public.memberships (organisation_id, user_id, role_id)
    select org, who.u, r.id from public.roles r where r.organisation_id = org and r.key = who.r;
  end loop;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, z.l, z.d from (values
      (ug, loc, null::uuid), (us, loc, d_sp), (ur, loc, d_rs), (uk, loc, d_kt), (ub, loc, d_br), (uh, loc, d_kt), (uv, loc, d_kt),
      (ud, loc, null), (uw, loc, null), (u2, loc2, d_r2), (u3, loc, d_sp), (u3, loc, d_kt), (ux, loc, d_kt), (ux, loc3, d_s3),
      (ut, loc, d_rs)) z(u, l, d) join public.memberships m on m.organisation_id = org and m.user_id = z.u;

  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org, loc, 'Walk-in', 'fridge', 8) returning id into e1;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org, loc2, 'Inn fridge', 'fridge', 8) returning id into e2;
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (org, loc3, 'Lodge fridge', 'fridge', 8) returning id into e3;
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency) values (org, loc, 'Hood', 'daily') returning id into c1;
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency) values (org, loc2, 'Inn floor', 'daily') returning id into c2;
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency) values (org, loc3, 'Lodge floor', 'daily') returning id into c3;
  hv := pg_temp.as_user(uo, format('select public.fs_haccp_start(%L, %L, ''england'', %L)', org, loc, draft))::uuid;
  select plan_id into hp from public.fs_haccp_versions where id = hv;
  v := pg_temp.as_user(uo, format('select public.fs_haccp_publish(%L, %L, null, (select saved_at from public.fs_haccp_versions where id = %L))', org, hv, hv));
  if v like 'ERR%' then raise exception 'DEPARTMENT AUDITS FOOD SAFETY set-up publish %', v; end if;
  perform pg_temp.as_user(uo, format('select public.fs_haccp_new_draft(%L, %L)', org, hp));
  select id into hd from public.fs_haccp_versions where plan_id = hp and status = 'draft';
  sup := pg_temp.as_user(uo, format('select public.st_save_supplier(%L, null, ''Fresh Co'', null, null, null, null, null, null, null)', org))::uuid;
  insert into public.fs_supplier_documents (organisation_id, supplier_id, doc_type, title, path)
  values (org, sup, 'other', 'Cert', org || '/' || sup || '/' || gen_random_uuid() || '.pdf') returning id into doc;

  -- Templates: the owner's, the spa manager's own, one for every property, one whose maker is gone, the inn's.
  t_o := pg_temp.as_user(uo, format('select public.au_save_template(%L, null, %L, ''Kitchen walk'', null, ''other'', 80, ''weekly'', %L)', org, loc, qs))::uuid;
  t_s := pg_temp.as_user(us, format('select public.au_save_template(%L, null, %L, ''Spa walk'', null, ''other'', 80, ''weekly'', %L)', org, loc, qs))::uuid;
  t_all := pg_temp.as_user(uo, format('select public.au_save_template(%L, null, null, ''Everywhere'', null, ''other'', 80, ''weekly'', %L)', org, qs))::uuid;
  t_0 := pg_temp.as_user(uo, format('select public.au_save_template(%L, null, %L, ''Old'', null, ''other'', 80, ''weekly'', %L)', org, loc, qs))::uuid;
  t_2 := pg_temp.as_user(uo, format('select public.au_save_template(%L, null, %L, ''Inn walk'', null, ''other'', 80, ''weekly'', %L)', org, loc2, qs))::uuid;
  update public.au_templates set created_by = null where id = t_0;
  -- Audits: finished ones by the kitchen manager, the spa manager, somebody whose account is gone and
  -- the owner at the inn; then ones in progress by the kitchen manager, the spa manager and the supervisor.
  r_ks := pg_temp.audit(uk, t_o, loc, ut);
  r_ss := pg_temp.audit(us, t_s, loc, ut);
  r_0 := pg_temp.audit(uo, t_0, loc, ut);
  r_2 := pg_temp.audit(uo, t_2, loc2, uo);
  r_k := pg_temp.audit(uk, t_o, loc, null);
  r_s := pg_temp.audit(us, t_s, loc, null);
  r_v := pg_temp.audit(uv, t_all, loc, null);
  update public.au_runs set started_by = null where id = r_0;
  select id into a_k from public.au_actions where run_id = r_ks;
  select id into a_s from public.au_actions where run_id = r_ss;
  select id into a_0 from public.au_actions where run_id = r_0;
  select id into a_2 from public.au_actions where run_id = r_2;
  update public.au_actions set assigned_to = null where id = a_0;
  -- A second action from the kitchen's audit, given to the spa manager.
  insert into public.au_actions (organisation_id, location_id, run_id, question_id, title, due_on, assigned_to)
  select org, loc, r_ks, q.id, 'Spa towels', today, us from public.au_questions q
  join public.au_runs r on r.version_id = q.version_id where r.id = r_ks and q.label = 'Clean' returning id into a_d;

  if num_nulls(org_b, e1, e2, e3, c1, c2, c3, hv, hp, hd, sup, doc, t_o, t_s, t_all, t_0, t_2, r_k, r_s, r_v, r_ks, r_ss, r_0, r_2, a_k, a_s, a_0, a_2, a_d) > 0 then
    raise exception 'DEPARTMENT AUDITS FOOD SAFETY set-up failed'; end if;

  -- Each row: check, person, statement, expected answer ('ok' = works, 'no' = refused or nothing changed).
  -- A check (its first word) passes only when all its rows do. Rows named "stock off" run with Stock switched off.
  create temp table chk (id text, who text, u uuid, sql text, want text, got text) on commit drop;
  -- Who may change food-safety set-up at the hotel (h), the inn (i), the lodge (l) and for the business (b).
  create temp table cast_ (who text, u uuid, h text, i text, l text, b text) on commit drop;
  insert into cast_ values ('owner', uo, 'ok', 'ok', 'ok', 'ok'), ('general manager', ug, 'ok', 'no', 'no', 'ok'),
    ('spa manager', us, 'no', 'no', 'no', 'no'), ('restaurant manager', ur, 'no', 'no', 'no', 'no'),
    ('kitchen manager', uk, 'ok', 'no', 'no', 'ok'), ('bar manager', ub, 'no', 'no', 'no', 'no'),
    ('head chef', uh, 'ok', 'no', 'no', 'ok'), ('kitchen supervisor', uv, 'no', 'no', 'no', 'no'),
    ('duty manager', ud, 'no', 'no', 'no', 'no'), ('whole-property manager', uw, 'ok', 'no', 'no', 'ok'),
    ('inn manager, no kitchen there', u2, 'no', 'ok', 'no', 'ok'), ('spa and kitchen manager', u3, 'ok', 'no', 'no', 'ok'),
    ('kitchen here, spa at the lodge', ux, 'ok', 'no', 'no', 'ok'), ('waiter', ut, 'no', 'no', 'no', 'no'),
    ('other business', uz, 'no', 'no', 'no', 'no');

  -- ===== F: food-safety set-up =====
  insert into chk select w.id, c.who || ', ' || p.n, c.u, format(w.sql, p.e, p.c, org, p.l), case p.n when 'hotel' then c.h when 'inn' then c.i else c.l end
  from cast_ c, (values ('hotel', loc, e1, c1), ('inn', loc2, e2, c2), ('lodge', loc3, e3, c3)) p(n, l, e, c),
    (values ('F1', 'insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (%3$L, %4$L, ''New'', ''fridge'', 8)'),
      ('F2', 'with u as (update public.fs_equipment set name = ''Renamed'' where id = %1$L returning 1) select 1/count(*) from u'),
      ('F2', 'with u as (update public.fs_equipment set archived_at = now() where id = %1$L returning 1) select 1/count(*) from u'),
      ('F3', 'insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency) values (%3$L, %4$L, ''New'', ''daily'')'),
      ('F4', 'with u as (update public.fs_cleaning_tasks set archived_at = now() where id = %2$L returning 1) select 1/count(*) from u')) w(id, sql);
  insert into chk select 'F5', c.who || ', ' || p.n, c.u, format('select public.fs_haccp_start(%L, %L, ''england'', %L)', org, p.l, draft), case p.n when 'inn' then c.i else c.l end
  from cast_ c, (values ('inn', loc2), ('lodge', loc3)) p(n, l);
  insert into chk select 'F6', c.who || ': ' || w.n, c.u, w.sql, c.h
  from cast_ c, (values ('save', format('select public.fs_haccp_save_draft(%L, %L, %L, (select saved_at from public.fs_haccp_versions where id = %L))', org, hd, draft, hd)),
    ('publish', format('select public.fs_haccp_publish(%L, %L, null, (select saved_at from public.fs_haccp_versions where id = %L))', org, hd, hd)), ('new draft', format('select public.fs_haccp_new_draft(%L, %L)', org, hp)),
    ('change', format('select public.fs_haccp_record_change(%L, %L, ''dish'', ''New dish'')', org, hp))) w(n, sql);
  insert into chk select 'F7', c.who || ': ' || w.n, c.u, w.sql, c.b
  from cast_ c, (values ('approve', format('select public.fs_set_supplier_status(%L, %L, ''approved'', ''{}'')', org, sup)),
    ('add document', format('select public.fs_add_supplier_document(%L, %L, ''other'', ''Doc'', %L, null)', org, sup, org || '/' || sup || '/' || gen_random_uuid() || '.pdf')),
    ('remove document', format('select public.fs_remove_supplier_document(%L, %L)', org, doc))) w(n, sql);
  -- The shared supplier list: with Stock on, the bar keeps its own right to it; with Stock off, only set-up people.
  insert into chk select 'F8', c.who || ', stock ' || s.n || ': ' || w.n, c.u, w.sql, case when s.n = 'on' and c.u = ub then 'ok' else c.b end
  from cast_ c, (values ('on'), ('off')) s(n), (values
    ('add', format('select public.st_save_supplier(%L, null, ''New Co'', null, null, null, null, null, null, null)', org)),
    ('rename', format('select public.st_save_supplier(%L, %L, ''Fresher Co'', null, null, null, null, null, null, null)', org, sup)),
    ('archive', format('select public.st_set_supplier_archived(%L, %L, true)', org, sup))) w(n, sql);

  -- ===== R: recording and reading stay as they were =====
  insert into chk select 'R1', p.w || ': ' || w.n, p.u, w.sql, p.n
  from (values ('spa manager', us, 'ok'), ('restaurant manager', ur, 'ok'), ('kitchen manager', uk, 'ok'), ('kitchen supervisor', uv, 'ok'),
      ('duty manager', ud, 'ok'), ('waiter', ut, 'ok'), ('inn manager', u2, 'no'), ('other business', uz, 'no')) p(w, u, n),
    (values ('temperature', format('insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (%L, %L, 4)', org, e1)),
      ('delivery', format('insert into public.fs_deliveries (organisation_id, location_id, supplier_name, packaging_ok, dates_ok, outcome) values (%L, %L, ''Fresh Co'', true, true, ''accepted'')', org, loc)),
      ('cleaning', format('insert into public.fs_cleaning_signoffs (organisation_id, task_id, period_start) values (%L, %L, %L)', org, c1, today)),
      ('monitoring', format('select count(*) from public.fs_haccp_ccp_monitoring(%L, %L, %L, %L)', org, hv, today - 7, today))) w(n, sql);
  insert into chk select 'R2', p.w || ': ' || w.n, p.u, 'select 1/count(*) from ' || w.sql, p.n
  from (values ('spa manager', us, 'ok'), ('restaurant manager', ur, 'ok'), ('kitchen manager', uk, 'ok'), ('head chef', uh, 'ok'), ('other business', uz, 'no')) p(w, u, n),
    (values ('equipment', format('public.fs_equipment where id = %L', e1)), ('cleaning', format('public.fs_cleaning_tasks where id = %L', c1)),
      ('plan', format('public.fs_haccp_versions where id = %L', hv)), ('supplier', format('public.suppliers where id = %L', sup)),
      ('supplier document', format('public.fs_supplier_documents where id = %L', doc)), ('template', format('public.au_templates where id = %L', t_o)),
      ('run', format('public.au_runs where id = %L', r_ks)), ('action', format('public.au_actions where id = %L', a_k))) w(n, sql);

  -- ===== A: audits =====
  -- An action: whole property, the person who started its audit, and (marking it done) the person it is given to.
  insert into chk select 'A1', p.w || ', ' || a.n, p.u, format('select public.au_set_action_status(%L, ''done'', ''Fixed it'')', a.id), case a.n when 'kitchen' then p.k when 'spa' then p.s else p.o end
  from (values ('owner', uo, 'ok', 'ok', 'ok'), ('general manager', ug, 'ok', 'ok', 'ok'), ('whole-property manager', uw, 'ok', 'ok', 'ok'),
      ('spa manager', us, 'no', 'ok', 'no'), ('restaurant manager', ur, 'no', 'no', 'no'), ('kitchen manager', uk, 'ok', 'no', 'no'),
      ('head chef', uh, 'no', 'no', 'no'), ('spa and kitchen manager', u3, 'no', 'no', 'no'), ('kitchen supervisor', uv, 'no', 'no', 'no'),
      ('duty manager', ud, 'no', 'no', 'no'), ('inn manager', u2, 'no', 'no', 'no'), ('waiter, given to them', ut, 'ok', 'ok', 'no'), ('other business', uz, 'no', 'no', 'no')) p(w, u, k, s, o),
    (values ('kitchen', a_k), ('spa', a_s), ('nobody''s', a_0)) a(n, id);
  insert into chk values ('A2', 'spa manager finishes the one given to them', us, format('select public.au_set_action_status(%L, ''done'', ''Fixed it'')', a_d), 'ok'),
    ('A2', 'spa manager cancels the one given to them', us, format('select public.au_set_action_status(%L, ''cancelled'', ''No need'')', a_d), 'no'),
    ('A2', 'spa manager passes on the one given to them', us, format('select public.au_manage_action(%L, %L, %L)', a_d, ut, today + 2), 'no'),
    ('A2', 'waiter cancels', ut, format('select public.au_set_action_status(%L, ''cancelled'', ''No need'')', a_k), 'no'),
    ('A2', 'spa manager cancels one from their own audit', us, format('select public.au_set_action_status(%L, ''cancelled'', ''No need'')', a_s), 'ok'),
    ('A2', 'inn manager, the owner''s audit there', u2, format('select public.au_set_action_status(%L, ''done'', ''Fixed it'')', a_2), 'no');
  insert into chk select 'A3', p.w || ', ' || a.n, p.u, format('select public.au_manage_action(%L, %L, %L)', a.id, uw, today + 9), case a.n when 'kitchen' then p.k when 'spa' then p.s else p.o end
  from (values ('owner', uo, 'ok', 'ok', 'ok'), ('general manager', ug, 'ok', 'ok', 'ok'), ('whole-property manager', uw, 'ok', 'ok', 'ok'),
      ('spa manager', us, 'no', 'ok', 'no'), ('restaurant manager', ur, 'no', 'no', 'no'), ('kitchen manager', uk, 'ok', 'no', 'no'),
      ('head chef', uh, 'no', 'no', 'no'), ('waiter', ut, 'no', 'no', 'no'), ('other business', uz, 'no', 'no', 'no')) p(w, u, k, s, o),
    (values ('kitchen', a_k), ('spa', a_s), ('nobody''s', a_0)) a(n, id);
  insert into chk select 'A4', p.w || ', ' || r.n, p.u, format('select public.au_cancel_run(%L)', r.id), case r.n when 'kitchen' then p.k when 'spa' then p.s else p.v end
  from (values ('owner', uo, 'ok', 'ok', 'ok'), ('general manager', ug, 'ok', 'ok', 'ok'), ('whole-property manager', uw, 'ok', 'ok', 'ok'),
      ('spa manager', us, 'no', 'ok', 'no'), ('kitchen manager', uk, 'ok', 'no', 'no'), ('head chef', uh, 'no', 'no', 'no'),
      ('restaurant manager', ur, 'no', 'no', 'no'), ('supervisor, their own', uv, 'no', 'no', 'ok'), ('duty manager', ud, 'no', 'no', 'no'),
      ('waiter', ut, 'no', 'no', 'no'), ('other business', uz, 'no', 'no', 'no')) p(w, u, k, s, v),
    (values ('kitchen', r_k), ('spa', r_s), ('supervisor''s', r_v)) r(n, id);
  -- Approving: never your own, so in practice whole-property people.
  insert into chk select 'A5', p.w || ', ' || r.n, p.u, format('select public.au_approve_run(%L)', r.id), p.n
  from (values ('owner', uo, 'ok'), ('general manager', ug, 'ok'), ('whole-property manager', uw, 'ok'), ('spa manager', us, 'no'), ('kitchen manager', uk, 'no'),
      ('head chef', uh, 'no'), ('restaurant manager', ur, 'no'), ('spa and kitchen manager', u3, 'no'), ('duty manager', ud, 'no'), ('waiter', ut, 'no'), ('other business', uz, 'no')) p(w, u, n),
    (values ('kitchen', r_ks), ('spa', r_ss), ('nobody''s', r_0)) r(n, id);
  insert into chk values ('A6', 'owner, their own', uo, format('select public.au_approve_run(%L)', r_2), 'no');
  insert into chk select 'A7', p.w || ', ' || t.n || ': ' || w.n, p.u, format(w.sql, org, t.id, t.l, qs), case t.n when 'owner''s' then p.o when 'spa''s' then p.s when 'everywhere' then p.a else p.g end
  from (values ('owner', uo, 'ok', 'ok', 'ok', 'ok'), ('general manager', ug, 'ok', 'ok', 'no', 'ok'), ('whole-property manager', uw, 'ok', 'ok', 'no', 'ok'),
      ('spa manager', us, 'no', 'ok', 'no', 'no'), ('kitchen manager', uk, 'no', 'no', 'no', 'no'), ('head chef', uh, 'no', 'no', 'no', 'no'),
      ('supervisor', uv, 'no', 'no', 'no', 'no'), ('inn manager', u2, 'no', 'no', 'no', 'no'), ('waiter', ut, 'no', 'no', 'no', 'no'), ('other business', uz, 'no', 'no', 'no', 'no')) p(w, u, o, s, a, g),
    (values ('owner''s', t_o, loc), ('spa''s', t_s, loc), ('everywhere', t_all, null::uuid), ('nobody''s', t_0, loc)) t(n, id, l),
    (values ('edit', 'select public.au_save_template(%1$L, %2$L, %3$L, ''Renamed'', null, ''other'', 80, ''weekly'', %4$L, (select updated_at from public.au_templates where id = %2$L))'),
      ('archive', 'select public.au_set_template_archived(%2$L, true)')) w(n, sql);
  -- Taking over a template by saving it at a property where they would be allowed is refused too.
  insert into chk values ('A7', 'inn manager moves the hotel''s to the inn', u2, format('select public.au_save_template(%L, %L, %L, ''Mine'', null, ''other'', 80, ''weekly'', %L, p_seen => (select updated_at from public.au_templates where id = %L))', org, t_o, loc2, qs, t_o), 'no');
  -- Starting an audit, making a template, answering and submitting your own: unchanged.
  insert into chk select 'A8', p.w || ' starts', p.u, format('select public.au_start_run(%L, %L, gen_random_uuid())', t_all, loc), p.n
  from (values ('spa manager', us, 'ok'), ('kitchen manager', uk, 'ok'), ('supervisor', uv, 'ok'), ('duty manager', ud, 'ok'), ('waiter', ut, 'no'), ('other business', uz, 'no')) p(w, u, n);
  insert into chk select 'A8', p.w || ' makes a template', p.u, format('select public.au_save_template(%L, null, %L, ''Fresh'', null, ''other'', 80, ''weekly'', %L)', org, loc, qs), p.n
  from (values ('spa manager', us, 'ok'), ('kitchen manager', uk, 'ok'), ('head chef', uh, 'ok'), ('supervisor', uv, 'no'), ('inn manager', u2, 'no')) p(w, u, n);
  insert into chk select 'A9', p.w, p.u, format('select public.au_submit_run(%L, null)', r_k), 'no'
  from (values ('spa manager', us), ('owner, not the auditor', uo), ('general manager', ug)) p(w, u);
  insert into chk select 'A10', p.w || ': ' || t.n, p.u, t.sql, 'no'
  from (values ('owner', uo), ('spa manager', us), ('waiter', ut), ('other business', uz)) p(w, u),
    (values ('close', format('with u as (update public.au_actions set status = ''done'' where id = %L returning 1) select 1/count(*) from u', a_k)),
      ('cancel', format('with u as (update public.au_runs set status = ''cancelled'' where id = %L returning 1) select 1/count(*) from u', r_k)),
      ('rename', format('with u as (update public.au_templates set name = ''X'' where id = %L returning 1) select 1/count(*) from u', t_o)),
      ('supplier', format('insert into public.suppliers (organisation_id, name) values (%L, ''Direct'')', org)),
      ('plan', format('with u as (update public.fs_haccp_versions set status = ''draft'' where id = %L returning 1) select 1/count(*) from u', hv))) t(n, sql);

  for x in select c.ctid, c.* from chk c order by (c.who like '%stock off%') loop
    if x.who like '%stock off%' then delete from public.organisation_modules where organisation_id = org and module_key = 'stock'; end if;
    v := pg_temp.try_as(x.u, x.sql || case when x.sql like 'insert %' then ' returning 1' else '' end);
    v := case when x.want = 'ok' then case when v like 'ok:%' then 'ok' else v end
              else case when v in ('ERR:42501', 'ERR:P0001', 'ERR:P0002', 'ERR:22012') then 'no' else v end end;
    update chk set got = v where ctid = x.ctid;
  end loop;

  -- S1 A refusal about who you are is a permission error, not another message that happens to stop it
  insert into chk select 'S1', p.w, p.u, p.sql, 'ERR:42501', pg_temp.try_as(p.u, p.sql)
  from (values ('spa manager approves a supplier', us, format('select public.fs_set_supplier_status(%L, %L, ''approved'', ''{}'')', org, sup)),
    ('spa manager publishes', us, format('select public.fs_haccp_publish(%L, %L, null, (select saved_at from public.fs_haccp_versions where id = %L))', org, hd, hd)),
    ('spa manager closes the kitchen''s action', us, format('select public.au_set_action_status(%L, ''done'', ''Fixed it'')', a_k)),
    ('spa manager edits the owner''s template', us, format('select public.au_save_template(%L, %L, %L, ''X1'', null, ''other'', 80, ''weekly'', %L, p_seen => (select updated_at from public.au_templates where id = %L))', org, t_o, loc, qs, t_o)),
    ('spa manager approves the kitchen''s audit', us, format('select public.au_approve_run(%L)', r_ks)),
    ('spa manager cancels the kitchen''s audit', us, format('select public.au_cancel_run(%L)', r_k)),
    ('spa manager adds equipment', us, format('insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c) values (%L, %L, ''N2'', ''fridge'', 8) returning 1', org, loc))) p(w, u, sql);

  -- S2 Privileges: nothing for signed-out people; the audit helper is nobody's to call directly
  insert into chk select 'S2', p.f, null, '', p.n, (case when to_regprocedure(p.f) is null then 'missing'
      else concat_ws('/', has_function_privilege('anon', to_regprocedure(p.f), 'execute'), has_function_privilege('authenticated', to_regprocedure(p.f), 'execute')) end)
  from (values ('private.au_can_change(uuid,uuid,uuid)', 'f/f'), ('public.au_set_action_status(uuid,text,text,text)', 'f/t'), ('public.au_approve_run(uuid,text)', 'f/t'),
    ('public.au_cancel_run(uuid)', 'f/t'), ('public.au_manage_action(uuid,uuid,date)', 'f/t'), ('public.au_set_template_archived(uuid,boolean)', 'f/t')) p(f, n);
  -- S3 The food-safety policies use the set of properties, never a call for each row
  insert into chk select 'S3', p.policyname, null, '', 'set', case when coalesce(p.with_check, '') like '%rls_department_kind_or_absent_locations(''kitchen''%'
      and (p.cmd = 'INSERT' or p.qual like '%rls_department_kind_or_absent_locations(''kitchen''%')
      and concat(p.qual, p.with_check) !~ 'private\.\w+\([^)]*(organisation_id|location_id)' then 'set' else 'not set' end
  from pg_policies p where p.schemaname = 'public' and p.tablename in ('fs_equipment', 'fs_cleaning_tasks') and p.cmd in ('INSERT', 'UPDATE');

  if exists (select 1 from chk where got is distinct from want) then
    select array_agg(c.id || ' ' || c.who || ' → ' || coalesce(c.got, 'null') || ' (wanted ' || c.want || ')' order by c.id, c.who) into fails from chk c where c.got is distinct from c.want;
    select count(*) into npass from (select id from chk group by id having bool_and(got is not distinct from want)) z;
    raise exception E'DEPARTMENT AUDITS FOOD SAFETY TESTS FAILED (% of % passed): %', npass, (select count(distinct id) from chk), E'\n  ' || array_to_string(fails, E'\n  ');
  end if;
  select count(distinct id) into npass from chk;
  raise exception 'DEPARTMENT AUDITS FOOD SAFETY TESTS PASSED (%/23)', npass;
end $t$;
