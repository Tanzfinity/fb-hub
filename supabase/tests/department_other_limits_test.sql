-- Taventra Hub · Department limits for licences, refusals, stock and costs, maintenance, business-wide
-- checklists, takings, reports and downloads (22/12/2026).
-- Plan: docs/superpowers/plans/2026-12-22-department-home.md, task 10.
-- Uses the default role templates. Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "DEPARTMENT OTHER LIMITS TESTS PASSED (30/30)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; who record; x record; v text; npass int := 0;
  fails text[] := '{}';
  -- Owner, general manager, duty manager; department managers of the restaurant, kitchen, bar,
  -- housekeeping, maintenance, reception and management; head chef; supervisor; waiter; manager of the
  -- Inn's restaurant (no kitchen, bar or maintenance there); supervisor for the whole property; hotel
  -- restaurant manager with takings (own role); owner and general manager of a one-site business.
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  um uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); ur uuid := gen_random_uuid();
  uj uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); uw uuid := gen_random_uuid();
  uq uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); uy uuid := gen_random_uuid();
  d_rs uuid; d_kt uuid; d_br uuid; d_hk uuid; d_mt uuid; d_rc uuid; d_mg uuid; d_r2 uuid; r_tk uuid;
  l1 uuid; l2 uuid; l0 uuid; lh uuid; c1 uuid; rf uuid; it uuid; it2 uuid; st uuid; j1 uuid; j2 uuid; j3 uuid; asset uuid;
  tw uuid; tp uuid; tb uuid; sick uuid; dish uuid;
  today date := (now() at time zone 'Europe/London')::date;
  items constant text := '[{"kind":"check","label":"Lock the door"}]';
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
         'oth-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, um, uk, ub, uh, ux, ur, uj, uc, us, ut, u2, uw, uq, uz, uy]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'OTH A', 'oth-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'OTH B', 'oth-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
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
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Office', 'management') returning id into d_mg;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Inn restaurant', 'foh') returning id into d_r2;
  insert into public.roles (organisation_id, key, name) values (org, 'takings_dm', 'Restaurant with takings') returning id into r_tk;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_tk, rp.permission_key from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org and r.key = 'department_manager' union select org, r_tk, 'takings.manage';

  for who in select * from (values
      (org, ug, 'general_manager', loc, null::uuid), (org, ud, 'duty_manager', loc, d_rs), (org, um, 'department_manager', loc, d_rs),
      (org, uk, 'department_manager', loc, d_kt), (org, ub, 'department_manager', loc, d_br), (org, uh, 'department_manager', loc, d_hk),
      (org, ux, 'department_manager', loc, d_mt), (org, ur, 'department_manager', loc, d_rc), (org, uj, 'department_manager', loc, d_mg),
      (org, uc, 'head_chef', loc, d_kt), (org, us, 'supervisor', loc, d_rs), (org, ut, 'team_member', loc, d_rs),
      (org, u2, 'department_manager', loc2, d_r2), (org, uw, 'supervisor', loc, null), (org, uq, 'takings_dm', loc, d_rs),
      (org_b, uy, 'general_manager', loc_b, null)) z(o, u, r, l, d) loop
    with m as (
      insert into public.memberships (organisation_id, user_id, role_id)
      select who.o, who.u, r.id from public.roles r where r.organisation_id = who.o and r.key = who.r returning id)
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select who.o, m.id, who.l, who.d from m;
  end loop;

  -- Set-up by the owner.
  l1 := pg_temp.as_user(uo, format('select public.reg_licence_save(%L, %L)', org, jsonb_build_object('type', 'premises', 'location_id', loc, 'reference', 'PL-1')))::uuid;
  l2 := pg_temp.as_user(uo, format('select public.reg_licence_save(%L, %L)', org, jsonb_build_object('type', 'premises', 'location_id', loc2, 'reference', 'PL-2')))::uuid;
  l0 := pg_temp.as_user(uo, format('select public.reg_licence_save(%L, %L)', org, jsonb_build_object('type', 'other', 'reference', 'ALL')))::uuid;
  lh := pg_temp.as_user(uo, format('select public.reg_licence_save(%L, %L)', org, jsonb_build_object('type', 'personal', 'location_id', loc2, 'reference', 'PERS',
          'holder_membership_id', (select id from public.memberships where user_id = um and organisation_id = org))))::uuid;
  perform pg_temp.as_user(uo, format('select public.reg_licence_condition_save(%L, %L)', org, jsonb_build_object('licence_id', l, 'text', 'Close at midnight')))
  from unnest(array[l1, l2, l0]) l;
  select id into c1 from public.reg_licence_conditions where licence_id = l1;
  insert into storage.objects (bucket_id, name) select 'regulatory-licences', org || '/' || l || '/copy.pdf' from unnest(array[l1, l2, l0]) l;
  rf := pg_temp.as_user(ut, format('select public.fnb_record_refusal(%L, %L, now(), ''bar'', ''alcohol'', ''no_id'', null, ''Tall'', null)', org, loc))::uuid;
  it := pg_temp.as_user(uo, format('select public.st_save_item(%L, null, %L, ''Gin'', ''alcohol'', ''bottle'', null, null, null, 1850, 5, 2, 10)', org, loc))::uuid;
  it2 := pg_temp.as_user(uo, format('select public.st_save_item(%L, null, %L, ''Inn gin'', ''alcohol'', ''bottle'', null, null, null, 1900, 5, 2, 10)', org, loc2))::uuid;
  perform pg_temp.as_user(uo, format('select public.st_record_waste(%L, %L, 2, ''damaged'', null, gen_random_uuid())', org, it));
  st := pg_temp.as_user(uo, format('select public.st_start_stocktake(%L, %L, null, gen_random_uuid())', org, loc))::uuid;
  perform pg_temp.as_user(uo, format('select public.st_record_count(%L, %L, %L, 7, gen_random_uuid())', org, st, it));
  perform pg_temp.as_user(uo, format('select public.st_submit_stocktake(%L, %L, null)', org, st));
  asset := pg_temp.as_user(uo, format('insert into public.mt_assets (organisation_id, location_id, name) values (%L, %L, ''Boiler'') returning id', org, loc))::uuid;
  j1 := pg_temp.as_user(uo, format('insert into public.mt_jobs (organisation_id, location_id, title, asset_id) values (%L, %L, ''Leak'', %L) returning id', org, loc, asset))::uuid;
  perform pg_temp.as_user(uo, format('select public.mt_set_job_status(%L, ''fixed'', ''New valve'', 12500)', j1));
  j2 := pg_temp.as_user(um, format('insert into public.mt_jobs (organisation_id, location_id, title) values (%L, %L, ''Loose tile'') returning id', org, loc))::uuid;
  j3 := pg_temp.as_user(u2, format('insert into public.mt_jobs (organisation_id, location_id, title) values (%L, %L, ''Inn tap'') returning id', org, loc2))::uuid;
  tw := pg_temp.as_user(uo, format('select public.save_checklist_template(%L, null, null, ''Everywhere'', null, ''opening'', ''daily'', ''{1,2,3,4,5,6,7}'', null, %L)', org, items))::uuid;
  tp := pg_temp.as_user(uo, format('select public.save_checklist_template(%L, null, %L, ''Hotel only'', null, ''opening'', ''daily'', ''{1,2,3,4,5,6,7}'', null, %L)', org, loc, items))::uuid;
  tb := pg_temp.as_user(uz, format('select public.save_checklist_template(%L, null, null, ''One site'', null, ''opening'', ''daily'', ''{1,2,3,4,5,6,7}'', null, %L)', org_b, items))::uuid;
  v := pg_temp.as_user(uo, format('select public.takings_save(%L, %L, %L, ''food_drink'', 500000, 90, null)', org, loc, today - 1));
  if v like 'ERR%' then raise exception 'DEPARTMENT OTHER LIMITS set-up takings %', v; end if;
  select id into sick from public.leave_types where organisation_id = org and system_key = 'sick';
  v := pg_temp.as_user(uo, format('select public.record_leave(%L, %L, %L, %L, %L)', org,
         (select id from public.memberships m where m.organisation_id = org and m.user_id = uh), sick, today - 3, today - 2));
  if v like 'ERR%' then raise exception 'DEPARTMENT OTHER LIMITS set-up sickness %', v; end if;
  insert into public.allergen_recipes (organisation_id, name) values (org, 'Gin jelly') returning id into dish;
  v := pg_temp.as_user(uo, format('select public.rc_save_costing(%L, %L, 1, 70, %L)', org, dish, jsonb_build_array(jsonb_build_object('item_id', it, 'quantity', 1, 'unit', 'bottle'))));
  if v like 'ERR%' then raise exception 'DEPARTMENT OTHER LIMITS set-up costing %', v; end if;
  v := pg_temp.as_user(uo, format('select public.rc_save_price(%L, %L, %L, 9000, 20::smallint)', org, dish, loc));
  if num_nulls(l1, l2, l0, lh, c1, rf, it, it2, st, asset, j1, j2, j3, tw, tp, tb, dish) > 0 or v like 'ERR%' then
    raise exception 'DEPARTMENT OTHER LIMITS set-up failed'; end if;

  -- Each row: check, person, statement, expected answer ('ok' = works, 'no' = refused or nothing changed).
  -- A check (its first word) passes only when all its rows do.
  create temp table chk (id text, who text, u uuid, sql text, want text, got text) on commit drop;

  -- ===== Licences: PL-1 (hotel), PL-2 (inn), ALL (business-wide), PERS (inn; the restaurant manager holds it) =====
  insert into chk select 'L1', p.w, p.u, format('select string_agg(reference, '','' order by reference) from public.reg_licences where organisation_id = %L', org), p.n
  from (values ('owner', uo, 'ALL,PERS,PL-1,PL-2'), ('general manager', ug, 'ALL,PL-1'), ('management department', uj, 'PL-1'),
    ('restaurant manager who holds one', um, 'PERS'), ('kitchen manager', uk, ''), ('bar manager', ub, ''), ('inn manager', u2, ''),
    ('waiter', ut, ''), ('other business', uz, '')) p(w, u, n);
  insert into chk select 'L2', p.w, p.u, format('select concat_ws(''/'', (select count(*) from public.reg_licence_conditions where organisation_id = %1$L),
      (select count(distinct licence_id) from public.reg_licence_events where organisation_id = %1$L),
      (select count(*) from storage.objects where bucket_id = ''regulatory-licences'' and name like %2$L))', org, org || '/%'), p.n
  from (values ('owner', uo, '3/4/3'), ('general manager', ug, '2/2/2'), ('management department', uj, '1/1/1'),
    ('kitchen manager', uk, '0/0/0'), ('restaurant manager', um, '0/1/0')) p(w, u, n);
  insert into chk select 'L3', p.w, p.u, w.sql, p.n from (values ('general manager, hotel', ug, l1, 'ok'), ('general manager, inn', ug, l2, 'no'),
      ('general manager, business', ug, l0, 'ok'), ('owner, inn', uo, l2, 'ok')) p(w, u, l, n),
    lateral (values (format('select public.reg_licence_save(%L, jsonb_build_object(''id'', %L, ''type'', ''other'', ''location_id'', (%L)::text))', org, p.l,
        case p.l when l1 then loc when l2 then loc2 end)),
      (format('select public.reg_licence_condition_save(%L, jsonb_build_object(''licence_id'', %L, ''text'', ''New''))', org, p.l)),
      (format('select public.reg_licence_file_set(%L, %L, %L)', org, p.l, org || '/' || p.l || '/copy.pdf'))) w(sql);
  -- Moving a hotel licence to the inn, or deleting the inn's stored copy as "unused"
  insert into chk values ('L3', 'general manager moves it', ug, format('select public.reg_licence_save(%L, %L)', org,
      jsonb_build_object('id', l1, 'type', 'premises', 'location_id', loc2)), 'no'),
    ('L3', 'general manager deletes the inn copy', ug, format('with d as (delete from storage.objects where bucket_id = ''regulatory-licences'' and name = %L returning 1) select count(*) from d',
      org || '/' || l2 || '/copy.pdf'), '0');

  -- ===== Refusals =====
  insert into chk select 'R1', p.w, p.u, format('select count(*) from public.fnb_refusals where organisation_id = %L', org), p.n
  from (values ('owner', uo, '1'), ('general manager', ug, '1'), ('duty manager', ud, '1'), ('restaurant manager', um, '1'), ('bar manager', ub, '1'),
    ('recorder', ut, '1'), ('kitchen manager', uk, '0'), ('housekeeping manager', uh, '0'), ('maintenance manager', ux, '0'),
    ('inn manager', u2, '0'), ('supervisor', us, '0')) p(w, u, n);
  insert into chk select 'R2', p.w, p.u, w.sql, p.n from (values ('bar manager', ub, 'ok'), ('general manager', ug, 'ok'), ('housekeeping manager', uh, 'no'), ('kitchen manager', uk, 'no')) p(w, u, n),
    (values (format('select public.fnb_review_refusal(%L, %L)', org, rf)), (format('select public.fnb_add_refusal_note(%L, %L, ''Seen'')', org, rf))) w(sql);
  insert into chk select 'R3', p.w, p.u, format('select public.fnb_record_refusal(%L, %L, now(), ''bar'', ''alcohol'', ''no_id'', null, null, null)', org, loc), 'ok'
  from (values ('housekeeping manager', uh), ('kitchen manager', uk), ('waiter', ut), ('supervisor', us)) p(w, u);

  -- ===== Stock =====
  insert into chk select 'S1', p.w, p.u, format('select string_agg(unit_cost_pence::text, '','' order by unit_cost_pence) from public.st_item_costs(%L, null)', org), p.n
  from (values ('owner', uo, '1850,1900'), ('general manager', ug, '1850'), ('kitchen manager', uk, '1850'), ('bar manager', ub, '1850'), ('head chef', uc, '1850'),
    ('inn manager, no kitchen or bar there', u2, '1900'), ('restaurant manager', um, ''), ('housekeeping manager', uh, ''), ('waiter', ut, ''), ('duty manager', ud, '')) p(w, u, n);
  insert into chk select 'S2', p.w || ': ' || w.n, p.u, w.sql, p.n from (values ('kitchen manager', uk, 'ok'), ('bar manager', ub, 'ok'), ('general manager', ug, 'ok'),
      ('restaurant manager', um, 'no'), ('housekeeping manager', uh, 'no'), ('inn manager', u2, 'no')) p(w, u, n),
    (values ('archive', format('select public.st_set_item_archived(%L, %L, true)', org, it)),
      ('edit', format('select public.st_save_item(%L, %L, %L, ''Gin'', ''alcohol'', ''bottle'', null, null, null, 1, null, null)', org, it, loc)),
      ('add', format('select public.st_save_item(%L, null, %L, ''Rum'', ''alcohol'', ''bottle'', null, null, null, 1, null, null)', org, loc)),
      ('adjust', format('select public.st_adjust(%L, %L, 3, ''correction'', ''Found some'', gen_random_uuid())', org, it)),
      ('sign off a count', format('select public.st_approve_stocktake(%L, %L, null)', org, st)),
      ('waste of the week', format('select count(*) from public.st_waste_week(%L, %L, %L)', org, loc, date_trunc('week', today)::date))) w(n, sql);
  -- What counting and recording waste needs stays, without money
  insert into chk select 'S3', p.w || ': ' || w.n, p.u, w.sql, 'ok' from (values ('restaurant manager', um), ('housekeeping manager', uh), ('waiter', ut), ('duty manager', ud), ('supervisor', us)) p(w, u),
    (values ('waste', format('select public.st_record_waste(%L, %L, 1, ''spoiled'', null, gen_random_uuid())', org, it)),
      ('delivery', format('select public.st_book_delivery(%L, %L, null, null, %L, gen_random_uuid())', org, loc, jsonb_build_array(jsonb_build_object('item_id', it, 'quantity', 2)))),
      ('start a count', format('select public.st_start_stocktake(%L, %L, null, gen_random_uuid())', org, loc))) w(n, sql);
  insert into chk select 'S4', p.w, p.u, format('select counted || ''/'' || coalesce(value_pence::text, ''-'') from public.st_stocktake_lines(%L, %L)', org, st), p.n
  from (values ('kitchen manager', uk, '7.000/-1850'), ('owner', uo, '7.000/-1850'), ('restaurant manager', um, '7.000/-'), ('waiter', ut, '7.000/-'), ('inn manager', u2, '')) p(w, u, n);
  insert into chk select 'S5', p.w || ': ' || w.n, p.u, w.sql, p.n from (values ('kitchen manager', uk, 'ok'), ('general manager', ug, 'ok'), ('owner', uo, 'ok'),
      ('restaurant manager', um, 'no'), ('housekeeping manager', uh, 'no')) p(w, u, n),
    (values ('gp', format('select count(*) from public.rc_costing(%L, %L)', org, loc)),
      ('dish lines', format('select count(*) from public.rc_dish_lines(%L, %L, %L)', org, dish, loc)),
      ('price', format('select public.rc_save_price(%L, %L, %L, 9100, 20::smallint)', org, dish, loc))) w(n, sql);
  insert into chk select 'S5', p.w || ': tables', p.u, format('select concat_ws(''/'', (select count(*) from public.rc_costings where organisation_id = %1$L),
      (select count(*) from public.rc_lines where organisation_id = %1$L), (select count(*) from public.rc_prices where organisation_id = %1$L))', org), p.n
  from (values ('bar manager', ub, '1/1/1'), ('owner', uo, '1/1/1'), ('restaurant manager', um, '0/0/0'), ('inn manager', u2, '1/1/0')) p(w, u, n);
  insert into chk select 'S6', p.w, p.u, format('select concat_ws(''/'', jsonb_array_length(r -> ''properties''), r -> ''properties'' -> 0 ->> ''waste_pence'') from public.report_stock(%L, %L, %L, %L) r', org, today - 2, today, p.l), p.n
  from (values ('kitchen manager', uk, loc, '1/3700'), ('general manager', ug, null, '1/3700'), ('owner', uo, loc, '1/3700'), ('restaurant manager', um, loc, 'no'),
    ('restaurant manager, all', um, null, 'no'), ('inn manager, hotel', u2, loc, 'no'), ('supervisor, as before', us, loc, '0')) p(w, u, l, n);

  -- ===== Maintenance =====
  insert into chk select 'M1', p.w || ': ' || w.n, p.u, w.sql, p.n from (values ('maintenance manager', ux, 'ok'), ('general manager', ug, 'ok'), ('owner', uo, 'ok'),
      ('restaurant manager', um, 'no'), ('kitchen manager', uk, 'no'), ('housekeeping manager', uh, 'no'), ('inn manager', u2, 'no')) p(w, u, n),
    (values ('priority', format('select public.mt_manage_job(%L, ''urgent'', null, ''Fixers'', null)', j2)),
      ('cancel', format('select public.mt_set_job_status(%L, ''cancelled'', ''Not needed'')', j2)),
      ('add equipment', format('insert into public.mt_assets (organisation_id, location_id, name) values (%L, %L, ''Lift'') returning id', org, loc)),
      ('change equipment', format('with c as (update public.mt_assets set name = ''Old boiler'' where id = %L returning 1) select 1 / count(*) from c', asset)),
      ('plan a service', format('insert into public.mt_jobs (organisation_id, location_id, title, kind) values (%L, %L, ''Yearly service'', ''service'') returning id', org, loc))) w(n, sql);
  insert into chk select 'M2', p.w || ': ' || w.n, p.u, w.sql, 'ok' from (values ('restaurant manager', um), ('kitchen manager', uk), ('waiter', ut), ('duty manager', ud), ('supervisor', us)) p(w, u),
    (values ('report', format('insert into public.mt_jobs (organisation_id, location_id, title) values (%L, %L, ''Broken lamp'') returning id', org, loc)),
      ('follow', format('select 1 / count(*) from public.mt_jobs where id = %L and status = ''fixed''', j1)),
      ('note', format('insert into public.mt_job_notes (organisation_id, job_id, body) values (%L, %L, ''Still dripping'') returning id', org, j1)),
      ('see equipment', format('select 1 / count(*) from public.mt_assets where id = %L', asset))) w(n, sql);
  insert into chk select 'M3', p.w, p.u, format('select (j.cost_pence is not null or exists (select 1 from public.mt_job_notes n where n.job_id = j.id and n.meta ? ''cost_pence'')) from public.mt_jobs j where j.id = %L', j1), 'false'
  from (values ('restaurant manager', um), ('waiter', ut), ('supervisor', us), ('duty manager', ud), ('owner, now read from the costs table', uo)) p(w, u);
  insert into chk select 'M4', p.w, p.u, format('select string_agg(cost_pence::text, '','' order by note_id nulls first) from public.mt_job_costs where job_id = %L', j1), p.n
  from (values ('maintenance manager', ux, '12500,12500'), ('general manager', ug, '12500,12500'), ('owner', uo, '12500,12500'), ('restaurant manager', um, ''),
    ('duty manager', ud, ''), ('waiter', ut, ''), ('inn manager', u2, ''), ('other business', uz, '')) p(w, u, n);
  -- A property with no maintenance department: its manager still runs the repairs there
  insert into chk values ('M5', 'inn manager', u2, format('select public.mt_manage_job(%L, ''high'', null, null, null)', j3), 'ok');

  -- ===== Business-wide checklists =====
  insert into chk select 'C1', p.w || ': ' || w.n, p.u, w.sql, p.n from (values ('owner', uo, 'ok'), ('general manager of one of two', ug, 'no'), ('restaurant manager', um, 'no'), ('inn manager', u2, 'no')) p(w, u, n),
    (values ('change', format('select public.save_checklist_template(%L, %L, null, ''Mine'', null, ''opening'', ''daily'', ''{1}'', null, %L, p_seen => (select updated_at from public.checklist_templates where id = %L))', org, tw, items, tw)),
      ('archive', format('with c as (update public.checklist_templates set archived_at = now() where id = %L returning 1) select 1 / count(*) from c', tw)),
      ('new version', format('insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (%L, %L, 9) returning id', org, tw)),
      ('add one for everywhere', format('select public.save_checklist_template(%L, null, null, ''New'', null, ''opening'', ''daily'', ''{1}'', null, %L)', org, items)),
      ('take it for one property', format('select public.save_checklist_template(%L, %L, %L, ''Mine'', null, ''opening'', ''daily'', ''{1}'', null, %L, p_seen => (select updated_at from public.checklist_templates where id = %L))', org, tw, loc, items, tw))) w(n, sql);
  insert into chk select 'C2', p.w, p.u, w.sql, 'ok' from (values ('general manager of a one-site business', uy, org_b, tb, null::uuid), ('restaurant manager, own property', um, org, tp, loc)) p(w, u, o, t, l),
    lateral (values (format('select public.save_checklist_template(%L, %L, %L, ''Changed'', null, ''opening'', ''daily'', ''{1}'', null, %L, p_seen => (select updated_at from public.checklist_templates where id = %L))', p.o, p.t, p.l, items, p.t)),
      (format('with c as (update public.checklist_templates set archived_at = now() where id = %L returning 1) select 1 / count(*) from c', p.t))) w(sql);
  insert into chk select 'C2', p.w || ' still sees it', p.u, format('select count(*) from public.checklist_templates where id = %L', tw), '1' from (values ('waiter', ut), ('restaurant manager', um)) p(w, u);

  -- ===== Takings, performance, downloads =====
  insert into chk select 'T1', p.w, p.u, format('select concat_ws(''/'', (select sum(net_pence) from public.sales_records where organisation_id = %1$L), (select sum(net_pence) from public.sales_daily(%1$L, %2$L, %3$L)))', org, today - 2, today), p.n
  from (values ('owner', uo, '500000/500000'), ('general manager', ug, '500000/500000'), ('restaurant manager', um, ''), ('restaurant manager with takings', uq, ''), ('duty manager', ud, '')) p(w, u, n);
  insert into chk select 'T2', p.w, p.u, format('select public.takings_save(%L, %L, %L, ''food_drink'', 1, null, null)', org, loc, today - 1), p.n
  from (values ('general manager', ug, 'ok'), ('restaurant manager with takings', uq, 'no'), ('restaurant manager', um, 'no')) p(w, u, n);
  insert into chk select 'P1', p.w, p.u, format('select concat_ws(''/'', coalesce(takings_pence::text, ''-''), coalesce(sick_days::text, ''-''), coalesce(waste_pence::text, ''-''), coalesce(waste_top::text, ''-'') <> ''-'')
      from public.performance_summary(%L, %L, %L) where location_id = %L', org, today - 5, today, loc), p.n
  from (values ('owner', uo, '500000/2/3700/t'), ('general manager', ug, '500000/2/3700/t'), ('duty manager', ud, '-/2/-/f'), ('kitchen manager', uk, '-/-/3700/t'),
    ('restaurant manager', um, '-/-/-/f'), ('restaurant manager with takings', uq, '-/-/-/f'), ('housekeeping manager', uh, '-/-/-/f'), ('supervisor', us, '-/-/-/f')) p(w, u, n);
  insert into chk select 'X1', p.w || ': ' || p.k, p.u, format('select public.log_export(%L, %L, %L)', org, p.k, jsonb_build_object('format', 'csv', 'location_id', p.l)), p.n
  from (values ('restaurant manager', um, 'maintenance', loc, 'no'), ('restaurant manager', um, 'stock', loc, 'no'), ('restaurant manager', um, 'dish_costing', loc, 'no'),
    ('restaurant manager', um, 'events', loc, 'ok'), ('restaurant manager', um, 'housekeeping', loc, 'no'), ('restaurant manager', um, 'labour_budget', loc, 'no'),
    ('restaurant manager', um, 'refusals', loc, 'ok'), ('restaurant manager, all properties', um, 'stock', null, 'no'), ('kitchen manager', uk, 'refusals', loc, 'no'),
    ('kitchen manager', uk, 'stock', loc, 'ok'), ('kitchen manager', uk, 'dish_costing', loc, 'ok'), ('maintenance manager', ux, 'maintenance', loc, 'ok'),
    ('housekeeping manager', uh, 'housekeeping', loc, 'ok'), ('housekeeping manager', uh, 'stock', loc, 'no'), ('inn manager', u2, 'stock', loc, 'no'), ('inn manager', u2, 'stock', loc2, 'ok'),
    ('restaurant manager', um, 'operations', loc, 'ok'), ('restaurant manager', um, 'rota', loc, 'ok'), ('restaurant manager', um, 'leave', null, 'ok'), ('restaurant manager', um, 'audits', loc, 'ok'),
    ('restaurant manager', um, 'timesheets', loc, 'ok'), ('restaurant manager', um, 'payroll', loc, 'no'), ('restaurant manager', um, 'labour_cost', loc, 'no'), ('waiter', ut, 'operations', loc, 'no')) p(w, u, k, l, n);
  insert into chk select 'X2', p.w || ': ' || k, p.u, format('select public.log_export(%L, %L, %L)', org, k, jsonb_build_object('format', 'csv', 'location_id', loc)), 'ok'
  from (values ('owner', uo), ('general manager', ug)) p(w, u), unnest(array['maintenance', 'stock', 'dish_costing', 'events', 'housekeeping', 'labour_budget', 'refusals', 'operations', 'spa', 'rota']) k;
  -- Reports that count people's work already follow the department: the restaurant manager sees none of
  -- housekeeping's sickness, and nobody without pay access reads a wage figure.
  insert into chk select 'X3', p.w, p.u, format('select count(*) from public.absence_report(%L, %L, %L)', org, today - 7, today), p.n
  from (values ('restaurant manager', um, '0'), ('housekeeping manager', uh, '0'), ('general manager', ug, '1')) p(w, u, n);
  insert into chk select 'X4', 'restaurant manager', um, w.sql, 'no' from (values
      (format('select count(*) from public.labour_cost(%L, %L, %L, %L)', org, loc, today - 7, today)), (format('select count(*) from public.labour_cost_breakdown(%L, %L, %L)', org, today - 7, today)),
      (format('select count(*) from public.sickness_cost(%L, %L, %L)', org, today - 7, today)), (format('select count(*) from public.payroll_export(%L, %L, %L, %L)', org, today - 7, today, loc)),
      (format('select count(*) from public.report_events(%L, %L, %L, %L)', org_b, today - 7, today, loc_b)), (format('select count(*) from public.report_stock(%L, %L, %L, %L)', org_b, today - 7, today, loc_b))) w(sql);
  insert into chk values ('X5', 'restaurant manager, daily totals', um, format('select count(*) from public.metrics_daily where organisation_id = %L', org), '0');

  -- ===== What the screens are told =====
  insert into chk select 'Y1', p.w, p.u, format('select concat_ws(''/'', whole_property::int, whole_business::int, stock::int, maintenance::int, refusals::int, licences::int, rota_property::int)
      from public.my_property_limits(%L) where location_id = %L', org, p.l), p.n
  from (values ('owner', uo, loc2, '1/1/1/1/1/1/1'), ('general manager', ug, loc, '1/0/1/1/1/1/1'), ('restaurant manager', um, loc, '0/0/0/0/1/0/0'), ('kitchen manager', uk, loc, '0/0/1/0/0/0/0'),
    ('bar manager', ub, loc, '0/0/1/0/1/0/0'), ('maintenance manager', ux, loc, '0/0/0/1/0/0/0'), ('management department', uj, loc, '0/0/0/0/0/1/0'), ('inn manager', u2, loc2, '0/0/1/1/1/0/0'),
    ('inn manager, hotel', u2, loc, ''), ('other business', uz, loc, '')) p(w, u, l, n);

  -- The stand-in storage refuses plain deletes (the storage service does them); the policy is what counts here.
  perform set_config('storage.allow_delete_query', 'true', true);
  for x in select ctid, * from chk loop
    v := pg_temp.try_as(x.u, x.sql);
    v := case when x.want = 'ok' then case when v like 'ok:%' then 'ok' else v end
              when x.want = 'no' then case when v in ('ERR:42501', 'ERR:P0001', 'ERR:P0002', 'ERR:22012') then 'no' else v end
              else regexp_replace(v, '^ok:', '') end;
    update chk set got = v where ctid = x.ctid;
  end loop;

  -- S7 A manager of the restaurant booking a delivery in cannot change an item's cost
  v := pg_temp.as_user(um, format('select public.st_book_delivery(%L, %L, null, null, %L, gen_random_uuid())', org, loc,
         jsonb_build_array(jsonb_build_object('item_id', it, 'quantity', 1, 'unit_cost_pence', 1))));
  insert into chk select 'S7', 'cost after a delivery', um, '', '1850', (select unit_cost_pence::text from public.st_items where id = it);
  -- M6 Signed-out people read nothing; nobody writes costs directly
  insert into chk select 'M6', 'anon', null, '', 'false', has_table_privilege('anon', to_regclass('public.mt_job_costs')::oid, 'select')::text;
  insert into chk select 'M6', 'direct write', uo, '', 'ERR:42501', pg_temp.as_user(uo, format('update public.mt_job_costs set cost_pence = 1 where job_id = %L', j1));

  if (select bool_or(true) from chk where got is distinct from want) then
    select array_agg(id || ' ' || c.who || ' → ' || coalesce(c.got, 'null') || ' (wanted ' || c.want || ')' order by id, c.who) into fails from chk c where c.got is distinct from c.want;
    raise exception E'DEPARTMENT OTHER LIMITS TESTS FAILED: %', array_to_string(fails, E'\n  ');
  end if;
  select count(distinct id) into npass from chk;
  raise exception 'DEPARTMENT OTHER LIMITS TESTS PASSED (%/30)', npass;
end $t$;
