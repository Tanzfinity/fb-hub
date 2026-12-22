-- Taventra Hub · Alerts match access (22/12/2026): an Action Centre item, a notification or a search
-- result about repairs, stock, refusals or licences goes only to people whose work it is, and always
-- reaches someone. Compares every person with every item at three properties: the hotel (all kinds of
-- department), the inn (a restaurant only) and the lodge (a bar only).
-- Plan: docs/superpowers/plans/2026-12-22-department-home.md, task 10.
-- Self-rolling-back. success → "DEPARTMENT ALERTS MATCH TESTS PASSED (12/12)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; hotel uuid; inn uuid; lodge uuid; p record; s record; v text; fails text[] := '{}'; npass int := 0;
  uo uuid := gen_random_uuid(); dish uuid; it uuid; j uuid; n int; sent int;
  ck record; tpl uuid; run uuid; act uuid; act_hk uuid; act_old uuid; act_none uuid;
  today date := (now() at time zone 'Europe/London')::date;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_role text default 'authenticated') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', p_role, true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlerrm;
      end;
    end $b$ $f$;

  create temp table person (who text, u uuid default gen_random_uuid(), role text) on commit drop;
  create temp table place (who text, loc uuid, kind text) on commit drop;
  insert into person (who, u, role) values ('owner', uo, 'owner');
  insert into person (who, role) values
    ('gm hotel', 'general_manager'), ('gm all', 'general_manager'), ('duty hotel', 'duty_manager'),
    ('restaurant', 'dm_plus'), ('kitchen', 'dm_plus'), ('bar', 'dm_plus'), ('housekeeping', 'dm_plus'), ('maintenance', 'dm_plus'),
    ('management', 'dm_plus'), ('inn restaurant', 'dm_plus'), ('lodge bar', 'dm_plus'), ('kitchen and inn', 'dm_plus'),
    -- Whole inn, restaurant only at the hotel: not a department's manager to the Action Centre
    ('inn whole, hotel restaurant', 'dm_plus'),
    -- Holds the permissions without being a department's manager (no reports.view)
    ('specialist', 'specialist'), ('waiter', 'team_member'), ('no department', 'dm_plus');
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'alm-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from person;
  insert into public.access_grants (email) select email from auth.users where email like 'alm-%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel'')', 'ALM', 'alm-' || sfx))::uuid;
  select id into hotel from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn') returning id into inn;
  insert into public.locations (organisation_id, name) values (org, 'Lodge') returning id into lodge;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org, key from public.modules where status = 'available' on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind)
  select org, hotel, 'Dept ' || k, k from unnest(array['foh', 'kitchen', 'bar', 'housekeeping', 'maintenance', 'management']) k;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, inn, 'Dining', 'foh'), (org, lodge, 'Snug', 'bar');
  -- The default department manager with every permission the limited work needs
  insert into public.roles (organisation_id, key, name) values (org, 'dm_plus', 'Manager plus'), (org, 'specialist', 'Specialist');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, k from public.roles r cross join lateral (
    select rp.permission_key as k from public.role_permissions rp join public.roles d on d.id = rp.role_id
    where r.key = 'dm_plus' and d.organisation_id = org and d.key = 'department_manager'
    union select unnest(array['stock.manage', 'maintenance.manage', 'fnb.refusals_view', 'regulatory.view', 'regulatory.licences'])) x
  where r.organisation_id = org and r.key in ('dm_plus', 'specialist');

  insert into place values ('gm hotel', hotel, null), ('gm all', hotel, null), ('gm all', inn, null), ('gm all', lodge, null), ('duty hotel', hotel, 'foh'),
    ('restaurant', hotel, 'foh'), ('kitchen', hotel, 'kitchen'), ('bar', hotel, 'bar'), ('housekeeping', hotel, 'housekeeping'),
    ('maintenance', hotel, 'maintenance'), ('management', hotel, 'management'), ('inn restaurant', inn, 'foh'), ('lodge bar', lodge, 'bar'),
    ('kitchen and inn', hotel, 'kitchen'), ('kitchen and inn', inn, 'foh'),
    ('inn whole, hotel restaurant', inn, null), ('inn whole, hotel restaurant', hotel, 'foh'),
    ('specialist', hotel, 'foh'), ('waiter', hotel, 'foh');
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from person x join public.roles r on r.organisation_id = org and r.key = x.role where x.who <> 'owner';
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, pl.loc, d.id from place pl join person x on x.who = pl.who
  join public.memberships m on m.organisation_id = org and m.user_id = x.u
  left join public.departments d on d.organisation_id = org and d.location_id = pl.loc and d.kind = pl.kind;

  -- One item of every kind at every property, and a licence for the whole business.
  insert into public.allergen_recipes (organisation_id, name) values (org, 'Alm jelly') returning id into dish;
  for s in select id, name from public.locations where organisation_id = org order by id <> hotel, name loop -- the hotel first: the dish is costed there
    perform set_config('request.jwt.claims', '', true);
    insert into public.mt_jobs (organisation_id, location_id, title, priority) values (org, s.id, 'Alm urgent', 'urgent');
    insert into public.mt_jobs (organisation_id, location_id, title, due_on) values (org, s.id, 'Alm overdue', today - 2);
    insert into public.mt_assets (organisation_id, location_id, name, last_serviced_on, service_interval_months, warranty_until) values (org, s.id, 'Alm boiler', (today - interval '12 months')::date, 12, today + 5);
    it := pg_temp.as_user(uo, format('select public.st_save_item(%L, null, %L, ''Alm gin'', ''alcohol'', ''bottle'', null, null, null, 1850, 5, 2, 10)', org, s.id))::uuid;
    if s.id = hotel then
      v := pg_temp.as_user(uo, format('select public.rc_save_costing(%L, %L, 1, 70, %L)', org, dish, jsonb_build_array(jsonb_build_object('item_id', it, 'quantity', 1, 'unit', 'bottle'))));
      if v like 'ERR%' then raise exception 'DEPARTMENT ALERTS MATCH set-up costing %', v; end if;
    end if;
    insert into public.rc_prices (recipe_id, location_id, organisation_id, price_pence) values (dish, s.id, org, 1900);
    insert into public.st_stocktakes (organisation_id, location_id, status, started_by, started_at, submitted_by, submitted_at)
    values (org, s.id, 'submitted', uo, now() - interval '1 day', uo, now());
    insert into public.st_stocktakes (organisation_id, location_id, status, started_by, started_at, category)
    values (org, s.id, 'in_progress', uo, now() - interval '1 day', 'alcohol');
    v := pg_temp.as_user(uo, format('select public.fnb_record_refusal(%L, %L, now(), ''bar'', ''alcohol'', ''no_id'', null, ''Tall'', null)', org, s.id));
    if v like 'ERR%' then raise exception 'DEPARTMENT ALERTS MATCH set-up refusal %', v; end if;
    insert into public.reg_licences (organisation_id, location_id, type, reference, expires_on) values (org, s.id, 'premises', 'Alm ' || s.name, today + 10);
  end loop;
  update public.mt_jobs set due_on = today - 2 where organisation_id = org and title = 'Alm overdue';
  update public.st_items set reorder_level = on_hand, par_level = on_hand + 1 where organisation_id = org;
  insert into public.reg_licences (organisation_id, location_id, type, reference, expires_on) values (org, null, 'other', 'Alm business', today + 10);

  -- What each person may do, asked of the rules themselves, one row for each kind of work and property
  create temp table may (who text, area text, loc uuid, ok boolean) on commit drop;
  create temp table alert (who text, kind text, ref uuid, loc uuid) on commit drop;
  create temp table hit (who text, kind text, id uuid) on commit drop;
  grant all on may, alert, hit to authenticated;
  create temp table broken (who text, why text) on commit drop;
  for p in select * from person loop
    v := pg_temp.as_user(p.u, format($q$insert into may select %L, a.area, l.id, coalesce(case a.area
        when 'maintenance' then private.mt_is_manager(%L, l.id)
        when 'stock' then l.id is not null and private.st_can(%L, l.id, 'stock.manage')
        when 'refusals' then private.fnb_sees_refusals(%L, l.id)
        else private.has_permission(%L, 'regulatory.licences') and private.reg_licence_place(%L, l.id) end, false)
      from (values ('maintenance'), ('stock'), ('refusals'), ('licences')) a(area),
           unnest(array[%L, %L, %L, null]::uuid[]) l(id) returning 1$q$, p.who, org, org, org, org, org, hotel, inn, lodge), 'none'); -- the rules' functions, which signed-in people cannot call directly
    if v like 'ERR%' then insert into broken values (p.who, 'may: ' || v); end if;
    v := pg_temp.as_user(p.u, format($q$insert into alert select %L, kind, ref_id, location_id from public.action_centre(%L) returning 1$q$, p.who, org));
    if v like 'ERR%' then insert into broken values (p.who, 'Action Centre: ' || v); end if;
    v := pg_temp.as_user(p.u, format($q$insert into hit select %L, kind, id from public.search_workspace(%L, 'alm') returning 1$q$, p.who, org));
    if v like 'ERR%' then insert into broken values (p.who, 'search: ' || v); end if;
  end loop;
  create temp table area_kind (kind text, area text) on commit drop;
  insert into area_kind values ('maintenance_urgent', 'maintenance'), ('maintenance_overdue', 'maintenance'), ('service_due', 'maintenance'),
    ('warranty_expiring', 'maintenance'), ('stock_low', 'stock'), ('stocktake_approval', 'stock'), ('stocktake_open', 'stock'),
    ('dish_gp_below_target', 'stock'), ('refusal_review', 'refusals'), ('reg_licence_due', 'licences');

  -- A1 the Action Centre and the search open for everyone
  select string_agg(who || ' ' || why, '; ') into v from broken;
  if v is null then npass := npass + 1; else fails := fails || ('A1 ' || v); end if;

  -- A2 nobody has an item they are refused when they open it (a stocktake they started themselves is theirs)
  select string_agg(distinct a.who || ' ' || a.kind || ' ' || coalesce(l.name, 'business'), ', ') into v
  from alert a join area_kind k on k.kind = a.kind join may m on m.who = a.who and m.area = k.area and m.loc is not distinct from a.loc
  left join public.locations l on l.id = a.loc
  where not m.ok and not (a.kind = 'stocktake_open' and a.who = 'owner');
  if v is null then npass := npass + 1; else fails := fails || ('A2 told but refused: ' || v); end if;

  -- A3 every item reaches the owner, and the general manager who covers all three properties
  select string_agg(x.who || ' ' || k.kind || ' ' || l.name, ', ') into v
  from (values ('owner'), ('gm all')) x(who) cross join area_kind k cross join public.locations l
  where l.organisation_id = org and not (x.who = 'gm all' and not exists (select 1 from may m where m.who = x.who and m.area = k.area and m.ok))
    and not exists (select 1 from alert a where a.who = x.who and a.kind = k.kind and a.loc = l.id);
  if v is null and exists (select 1 from alert where who = 'owner' and kind = 'reg_licence_due' and loc is null) then npass := npass + 1;
  else fails := fails || ('A3 not reached: ' || coalesce(v, 'business licence')); end if;

  -- A4 the only people allowed but not told: the restaurant for refusals (by choice), the bar for dishes
  -- where there is a kitchen, and someone who is given no department
  select string_agg(distinct m.who || ' ' || k.kind || ' ' || l.name, ', ') into v
  from may m join area_kind k on k.area = m.area join public.locations l on l.id = m.loc
  where m.ok and not exists (select 1 from alert a where a.who = m.who and a.kind = k.kind and a.loc = m.loc)
    and not (k.kind = 'refusal_review' and m.who in ('restaurant', 'inn restaurant', 'kitchen and inn'))
    and not (k.kind = 'dish_gp_below_target' and m.who = 'bar');
  if v is null then npass := npass + 1; else fails := fails || ('A4 allowed but not told: ' || v); end if;

  -- A5 the department that does the work is told: kitchen, bar, maintenance, management and small sites
  select string_agg(x.w || ' ' || x.k, ', ') into v
  from (values ('kitchen', 'stock_low', hotel), ('bar', 'stocktake_approval', hotel), ('maintenance', 'maintenance_urgent', hotel),
          ('management', 'reg_licence_due', hotel), ('bar', 'refusal_review', hotel), ('inn restaurant', 'maintenance_overdue', inn),
          ('inn restaurant', 'stock_low', inn), ('inn restaurant', 'stocktake_approval', inn), ('kitchen and inn', 'dish_gp_below_target', hotel),
          ('lodge bar', 'dish_gp_below_target', lodge), ('specialist', 'refusal_review', hotel)) x(w, k, l)
  where not exists (select 1 from alert a where a.who = x.w and a.kind = x.k and a.loc = x.l);
  if v is null then npass := npass + 1; else fails := fails || ('A5 not told: ' || v); end if;

  -- A6 one answer for each person, whoever asks: the rule used for notifications equals the rule of the screens
  if to_regprocedure('private.person_work_locations(uuid,uuid,text)') is null then
    fails := fails || 'A6 no rule by person'::text;
  else
    execute format($q$select string_agg(x.who || ' ' || m.area || ' ' || coalesce(l.name, 'business'), ', ')
      from person x join may m on m.who = x.who left join public.locations l on l.id = m.loc
      where exists (select 1 from public.memberships mb join public.role_permissions rp on rp.role_id = mb.role_id
                    where mb.organisation_id = %1$L and mb.user_id = x.u and rp.permission_key = case m.area when 'maintenance' then 'maintenance.manage'
                      when 'stock' then 'stock.manage' when 'refusals' then 'fnb.refusals_view' else 'regulatory.licences' end)
        and m.ok is distinct from (case when m.loc is null then m.area = 'licences' and exists (select 1 from private.person_work_locations(%1$L, x.u, 'whole_property'))
                                        else m.loc in (select private.person_work_locations(%1$L, x.u, m.area)) end)$q$, org) into v;
    if v is null then npass := npass + 1; else fails := fails || ('A6 rules differ: ' || v); end if;
  end if;

  -- A7 a new repair is notified to people who manage repairs there, and to someone
  delete from public.notifications where organisation_id = org;
  perform set_config('request.jwt.claims', '', true);
  v := null; n := 0;
  for s in select id, name from public.locations where organisation_id = org loop
    insert into public.mt_jobs (organisation_id, location_id, title, priority) values (org, s.id, 'New leak ' || s.name, 'high') returning id into j;
    select concat_ws(', ', v, string_agg(x.who || ' ' || s.name, ', ')) into v from public.notifications nt join person x on x.u = nt.recipient_id
    join may m on m.who = x.who and m.area = 'maintenance' and m.loc = s.id where nt.link like '%' || j and not m.ok;
    select count(*) into sent from public.notifications nt where nt.link like '%' || j;
    if sent = 0 then v := concat_ws(', ', v, 'nobody ' || s.name); end if;
    if s.id = inn and not exists (select 1 from public.notifications nt join person x on x.u = nt.recipient_id where x.who = 'inn restaurant' and nt.link like '%' || j) then
      v := concat_ws(', ', v, 'inn restaurant not told'); end if;
  end loop;
  if nullif(v, '') is null then npass := npass + 1; else fails := fails || ('A7 repair notices: ' || v); end if;

  -- A8 licence reminders: only people who may open the licence, and always someone
  delete from public.notifications where organisation_id = org;
  perform private.reg_licence_reminders();
  select string_agg(distinct x.who || ' ' || rl.reference, ', ') into v
  from public.reg_licences rl join public.notifications nt on nt.link like '%/regulatory/licences/' || rl.id join person x on x.u = nt.recipient_id
  join may m on m.who = x.who and m.area = 'licences' and m.loc is not distinct from rl.location_id
  where rl.organisation_id = org and not m.ok;
  if v is null and not exists (select 1 from public.reg_licences rl where rl.organisation_id = org
       and not exists (select 1 from public.notifications nt where nt.link like '%/regulatory/licences/' || rl.id))
    and exists (select 1 from public.notifications nt join person x on x.u = nt.recipient_id where x.who = 'management' and nt.kind = 'regulatory.licence_due') then
    npass := npass + 1;
  else fails := fails || ('A8 licence reminders: ' || coalesce(v, 'nobody told, or not the management department')); end if;

  -- A9 search: licences only for people who may open them; stock and repairs as the Action Centre
  select string_agg(distinct h.who || ' ' || h.kind, ', ') into v
  from hit h left join public.reg_licences rl on h.kind = 'licences' and rl.id = h.id
  left join public.st_items i on h.kind = 'stock_items' and i.id = h.id
  join person x on x.who = h.who
  join may m on m.who = h.who and m.area = case h.kind when 'licences' then 'licences' else 'stock' end
    and m.loc is not distinct from case h.kind when 'licences' then rl.location_id else i.location_id end
  where h.kind in ('licences', 'stock_items') and x.role = 'dm_plus' and x.who <> 'inn whole, hotel restaurant' and not m.ok;
  if v is null then npass := npass + 1; else fails := fails || ('A9 found but refused: ' || v); end if;

  -- A10 search finds stock where the person runs it, small sites included
  select string_agg(m.who || ' ' || l.name, ', ') into v
  from may m join public.locations l on l.id = m.loc join public.st_items i on i.location_id = m.loc
  where m.area = 'stock' and m.ok and not exists (select 1 from hit h where h.who = m.who and h.kind = 'stock_items' and h.id = i.id);
  if v is null then npass := npass + 1; else fails := fails || ('A10 not found: ' || v); end if;

  -- A11 an out-of-range reading in a department's checklist is in the Action Centre of the people who are
  -- notified of it, and still of everyone who had it before; without a current department it is as before
  delete from public.notifications where organisation_id = org;
  for ck in select * from (values ('hk', 'housekeeping'), ('old', 'maintenance'), ('none', null)) x(k, dept) loop
    perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
    tpl := public.save_checklist_template(org, null, hotel, 'Alm ' || ck.k, null, 'opening', 'daily', '{1,2,3,4,5,6,7}', '00:00',
      '[{"kind":"temperature","label":"Fridge","min":"0","max":"5","unit":"C"}]',
      (select d.id from public.departments d where d.organisation_id = org and d.location_id = hotel and d.kind = ck.dept));
    insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
    select org, hotel, tpl, t.current_version_id, today from public.checklist_templates t where t.id = tpl returning id into run;
    if ck.k = 'old' then update public.departments d set archived_at = now() where d.organisation_id = org and d.location_id = hotel and d.kind = 'maintenance'; end if;
    insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number, responded_at, comment)
    select gen_random_uuid(), org, run, i.id, 9, now(), 'Alm' from public.checklist_items i join public.checklist_templates t on t.current_version_id = i.version_id
    where t.id = tpl returning id into j;
    select ca.id into act from public.corrective_actions ca where ca.source_type = 'checklist' and ca.source_id = j;
    if ck.k = 'hk' then act_hk := act; elsif ck.k = 'old' then act_old := act; else act_none := act; end if;
  end loop;
  create temp table shown (who text, ref uuid) on commit drop;
  grant all on shown to authenticated;
  for p in select * from person loop
    v := pg_temp.as_user(p.u, format($q$insert into shown select %L, ref_id from public.action_centre(%L) where kind = 'corrective_action' returning 1$q$, p.who, org));
  end loop;
  select string_agg(coalesce(h.who, o.who), ', ') into v
  from (select who from shown where ref = act_hk and who <> 'housekeeping') h
  full join (select who from shown where ref = act_none) o on o.who = h.who where h.who is null or o.who is null;
  if v is null then
    select 'archived: ' || string_agg(coalesce(h.who, o.who), ', ') into v
    from (select who from shown where ref = act_old) h full join (select who from shown where ref = act_none) o on o.who = h.who where h.who is null or o.who is null;
  end if;
  if v is null and exists (select 1 from shown where ref = act_hk and who = 'housekeeping')
    and (select count(*) from shown where ref = act_hk and who in ('kitchen', 'restaurant', 'bar', 'owner', 'gm hotel')) = 5
    and exists (select 1 from public.notifications nt join person x on x.u = nt.recipient_id where x.who = 'housekeeping')
    and not exists (select 1 from public.notifications nt join person x on x.u = nt.recipient_id
                    where nt.kind = 'corrective_action.created' and not exists (select 1 from shown h where h.who = x.who)) then npass := npass + 1;
  else fails := fails || ('A11 readings: ' || coalesce(v, 'housekeeping: ' || (select string_agg(distinct who, ', ') from shown where ref = act_hk))); end if;

  -- A12 the page it links to shows it to them, and they can close it
  v := pg_temp.as_user((select u from person where who = 'housekeeping'), format($q$select count(*) from public.corrective_actions where id = %L and status = 'open'$q$, act_hk))
    || pg_temp.as_user((select u from person where who = 'housekeeping'), format($q$update public.corrective_actions set status = 'resolved', resolution = 'Moved the food' where id = %L returning status$q$, act_hk));
  if v = '1resolved' then npass := npass + 1; else fails := fails || ('A12 ' || v); end if;

  if cardinality(fails) > 0 then raise exception E'DEPARTMENT ALERTS MATCH TESTS FAILED (%/12):\n  %', npass, array_to_string(fails, E'\n  '); end if;
  raise exception 'DEPARTMENT ALERTS MATCH TESTS PASSED (%/12)', npass;
end $t$;
