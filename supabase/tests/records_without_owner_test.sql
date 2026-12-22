-- Taventra Hub · Records nobody owns are changed by managers only (22/12/2026): audit actions, event tasks,
-- audits, stocktakes, event menus and refusals without an owner. Migration 20261222160010.
-- (Repairs: maintenance_test.sql, M13.) Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "RECORDS WITHOUT OWNER TESTS PASSED (8/8)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; who record; x record; v text; npass int := 0;
  fails text[] := '{}';
  -- Owner; head chef and waiter at the hotel; waiter at the other property; owner of another business.
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  a0 uuid; a1 uuid; r0 uuid; s0 uuid; f0 uuid; m0 uuid := gen_random_uuid(); ev uuid; et0 uuid; et1 uuid;
  today date := (now() at time zone 'Europe/London')::date;
  t0 timestamptz := now() + interval '10 days';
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
         'own-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uc, ut, u2, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'OWN A', 'own-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'OWN B', 'own-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, key from public.modules, unnest(array[org, org_b]) o where status = 'available' on conflict do nothing;
  for who in select * from (values (uc, 'head_chef', loc), (ut, 'team_member', loc), (u2, 'team_member', loc2)) z(u, r, l) loop
    with m as (
      insert into public.memberships (organisation_id, user_id, role_id)
      select org, who.u, r.id from public.roles r where r.organisation_id = org and r.key = who.r returning id)
    insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, who.l from m;
  end loop;

  -- The head chef keeps the right to attach menus (events.menu) but not to run events, whatever the defaults are.
  delete from public.role_permissions rp using public.roles r
  where r.id = rp.role_id and r.organisation_id = org and r.key = 'head_chef' and rp.permission_key = 'events.manage';

  -- Records nobody owns (never given to anyone, or the person's account is gone), and two that are the waiter's.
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

  if num_nulls(org_b, a0, a1, r0, s0, f0, ev, et0, et1) > 0 then
    raise exception 'RECORDS WITHOUT OWNER TEST FAILED: set-up'; end if;

  -- O1 to O6: refused to staff here, at another property and in another business; the owner still can.
  -- O5 also as the head chef, who may withdraw a menu they attached themselves: this one is nobody's.
  -- O7, O8: the person it was given to still does it.
  for x in
    select 'O' || w.n as id, p.w as person, p.u, w.sql, p.w = 'owner' as allowed
    from (values ('waiter', ut), ('waiter elsewhere', u2), ('other business', uz), ('head chef', uc), ('owner', uo)) p(w, u),
      (values (1, format('select public.au_set_action_status(%L, ''done'', ''Closed it'')', a0)),
        (2, format('select public.ev_set_task_done(%L, %L, true)', org, et0)),
        (3, format('select public.au_cancel_run(%L)', r0)),
        (4, format('select public.st_cancel_stocktake(%L, %L)', org, s0)),
        (5, format('select public.ev_withdraw_menu(%L, %L)', org, m0)),
        (6, format('select public.fnb_add_refusal_note(%L, %L, ''Seen'')', org, f0))) w(n, sql)
    where p.w <> 'head chef' or w.n = 5
    union all select 'O7', 'waiter, own audit action', ut, format('select public.au_set_action_status(%L, ''done'', ''Closed it'')', a1), true
    union all select 'O8', 'waiter, own event task', ut, format('select public.ev_set_task_done(%L, %L, true)', org, et1), true
  loop
    v := pg_temp.try_as(x.u, x.sql);
    -- Refused means refused for permission (or not found, for a refusal in another business), never another error.
    if (case when x.allowed then v like 'ok:%' else v in ('ERR:42501', 'ERR:P0002') end) is not true then
      fails := fails || format('%s %s: %s', x.id, x.person, v);
    end if;
  end loop;
  select 8 - count(distinct split_part(f, ' ', 1)) into npass from unnest(fails) f;
  if cardinality(fails) > 0 then
    raise exception 'RECORDS WITHOUT OWNER TEST FAILED (%/8): %', npass, array_to_string(fails, '; ');
  end if;
  raise exception 'RECORDS WITHOUT OWNER TESTS PASSED (%/8)', npass;
end;
$t$;
