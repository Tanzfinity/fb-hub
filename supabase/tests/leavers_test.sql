-- Taventra Hub · Somebody who left, or was taken off a property, doesn't stop the work of the others (code check, 01/01/2027).
-- R1–R16 the rota: it can be published, shifts that nobody can work become open, and the manager hears whose; the last day, a suspended person,
-- department limits, shifts published before, undoing, swaps. T1–T4 tasks. O1–O4 giving an open shift to somebody who asked. H1–H5 forgotten hours.
-- C1–C4 a checklist counts the latest answer.
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "LEAVERS TESTS PASSED (33/33)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  org uuid; loc uuid; loc2 uuid; kitchen uuid; bar uuid; mo uuid; mk uuid; mb uuid; ml uuid; ms uuid;
  today date; mon date; wk2 date; j jsonb; r text; n int; passed int := 0; fails text[] := '{}';
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid; t1 uuid; t2 uuid; c1 uuid; c2 uuid; v uuid; item uuid; run uuid; run2 uuid;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
    -- a draft shift, as the owner would make it
    create function pg_temp.shift(p_org uuid, p_loc uuid, p_dep uuid, p_member uuid, p_day date, p_hour int default 9) returns uuid language sql as $b$
      insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
      values (p_org, p_loc, p_dep, p_member, (p_day + make_time(p_hour, 0, 0)) at time zone 'Europe/London', (p_day + make_time(p_hour + 6, 0, 0)) at time zone 'Europe/London') returning id $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'lv-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ub, ul, us, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  update public.profiles set full_name = 'Lena Leaver' where id = ul;
  update public.profiles set full_name = 'Sam Suspended' where id = us;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Leavers', 'lv-' || sfx, '{restaurant}', 'Site A'));
  perform pg_temp.as_user(ux, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Other', 'lx-' || sfx, '{restaurant}', 'Site X'));
  select id into org from public.organisations where slug = 'lv-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site B') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select org, m from unnest(array['staff', 'rota', 'time_attendance', 'daily_operations', 'tasks']) with ordinality m(m, i) order by i on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into bar;
  insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, x.u, r.id, current_date - 100
  from (values (um, 'department_manager'), (uk, 'team_member'), (ub, 'team_member'), (ul, 'team_member'), (us, 'team_member')) x(u, k) join public.roles r on r.organisation_id = org and r.key = x.k;
  select id into mo from public.memberships where organisation_id = org and user_id = uo;
  select id into mk from public.memberships where organisation_id = org and user_id = uk;
  select id into mb from public.memberships where organisation_id = org and user_id = ub;
  select id into ml from public.memberships where organisation_id = org and user_id = ul;
  select id into ms from public.memberships where organisation_id = org and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, loc, x.d from (values (um, kitchen), (uk, kitchen), (ub, bar), (ul, kitchen), (us, bar)) x(u, d) join public.memberships m on m.organisation_id = org and m.user_id = x.u;
  today := private.org_today(org);
  mon := date_trunc('week', today)::date + 7;
  wk2 := mon + 7;

  -- R: next week has a published shift of the leaver (Wednesday) and drafts of four people. The leaver goes today.
  s1 := pg_temp.shift(org, loc, kitchen, ml, mon + 2);
  perform pg_temp.as_user(uo, format('select public.publish_rota(%L, %L, %L)', org, loc, mon));
  s2 := pg_temp.shift(org, loc, kitchen, ml, mon + 3);
  s3 := pg_temp.shift(org, loc, kitchen, mk, mon + 3);
  s4 := pg_temp.shift(org, loc, bar, ms, mon + 3);
  s5 := pg_temp.shift(org, loc, bar, ml, mon + 4);
  perform pg_temp.as_user(uo, format('select public.set_member_dates(%L, %L, %L, true)', ml, today - 100, today));
  update public.memberships set status = 'suspended' where id = ms;
  delete from public.notifications where organisation_id = org;

  -- R1 the manager can still change a shift that the leaver holds without giving it to somebody else
  r := pg_temp.as_user(uo, format('update public.shifts set notes = ''Early start'' where id = %L returning notes', s2));
  if r = 'Early start' then passed := passed + 1; else fails := fails || ('R1 ' || r); end if;
  -- R2 a department manager publishes the kitchen: only kitchen shifts change, and the answer names the leaver with the number
  r := pg_temp.as_user(um, format('select public.publish_rota_week(%L, %L, %L)', org, loc, mon));
  if r not like 'ERR:%' and (r::jsonb ->> 'count')::int = 3 and r::jsonb -> 'opened' = jsonb_build_array(jsonb_build_object('membership_id', ml, 'name', 'Lena Leaver', 'shifts', 2)) then passed := passed + 1; else fails := fails || ('R2 ' || r); end if;
  -- R3 both kitchen shifts are published and open; the colleague keeps theirs
  if (select bool_and(membership_id is null and status = 'published' and not changed_since_publish) from public.shifts where id in (s1, s2)) and (select membership_id = mk and status = 'published' from public.shifts where id = s3) then passed := passed + 1; else fails := fails || 'R3'::text; end if;
  -- R4 the bar was not theirs to publish: nothing changed there
  if (select bool_and(membership_id is not null and status = 'draft') from public.shifts where id in (s4, s5)) then passed := passed + 1; else fails := fails || 'R4'::text; end if;
  -- R5 nobody tells somebody who left that their shift was taken off, and it isn't a short-notice cancellation
  if not exists (select 1 from public.notifications where organisation_id = org and recipient_id = ul) and not exists (select 1 from public.rota_change_notices where shift_id = s1 and kind = 'removed') then passed := passed + 1; else fails := fails || 'R5'::text; end if;
  -- R6 the owner publishes the rest with the old function (an open page calls it until it is loaded again): it still answers a number
  r := pg_temp.as_user(uo, format('select public.publish_rota(%L, %L, %L)', org, loc, mon));
  if r = '2' and (select bool_and(membership_id is null and status = 'published') from public.shifts where id in (s4, s5)) then passed := passed + 1; else fails := fails || ('R6 ' || r); end if;

  -- R7 a last day that is still to come: the shift on that day stays, the one after it becomes open, and the person is told
  s1 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 1);
  s2 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 2);
  perform pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2));
  perform pg_temp.as_user(uo, format('select public.set_member_dates(%L, %L, %L)', mk, today - 100, wk2 + 1));
  r := pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2));
  if r not like 'ERR:%' and r::jsonb #>> '{opened,0,shifts}' = '1' and (select membership_id = mk from public.shifts where id = s1) and (select membership_id is null from public.shifts where id = s2)
     and exists (select 1 from public.notifications where organisation_id = org and recipient_id = uk and kind = 'shift.removed') then passed := passed + 1; else fails := fails || ('R7 ' || r); end if;
  -- R8 they can't be given the published shift after their last day either
  r := pg_temp.as_user(uo, format('update public.shifts set membership_id = %L where id = %L returning id', mk, s2));
  if r like 'ERR:P0001:%last day%' then passed := passed + 1; else fails := fails || ('R8 ' || r); end if;
  perform pg_temp.as_user(uo, format('select public.set_member_dates(%L, %L, null)', mk, today - 100));

  -- R9 a shift in the past stays as it was
  s3 := pg_temp.shift(org, loc, bar, mb, today - 1);
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at) values (org, loc, kitchen, mb, now() - interval '30 minutes', now() + interval '3 hours') returning id into s4;
  s5 := pg_temp.shift(org, loc, bar, mb, wk2 + 3);
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) values (org, mb, loc2, null);
  delete from public.employee_assignments where membership_id = mb and location_id = loc;
  r := pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, date_trunc('week', today - 1)::date));
  if r not like 'ERR:%' and r::jsonb -> 'opened' = '[]'::jsonb and (select count(*) = 2 from public.shifts where id in (s3, s4) and membership_id = mb) then passed := passed + 1; else fails := fails || ('R9 ' || r); end if;
  -- R10 taken off the property: the coming shift becomes open
  r := pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2));
  if r not like 'ERR:%' and r::jsonb #>> '{opened,0,membership_id}' = mb::text and (select membership_id is null from public.shifts where id = s5) then passed := passed + 1; else fails := fails || ('R10 ' || r); end if;
  -- R11 the leaver can't be put on a shift again
  r := pg_temp.as_user(uo, format('update public.shifts set membership_id = %L where id = %L returning id', ml, s5));
  if r like 'ERR:P0001:That person does not work at this property%' then passed := passed + 1; else fails := fails || ('R11 ' || r); end if;
  -- R12 undoing the changes of a week: a shift published for somebody who left since comes back as an open shift, and the rest comes back too
  s1 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 8); s2 := pg_temp.shift(org, loc, kitchen, mo, wk2 + 9); s3 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 10);
  perform pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2 + 7));
  update public.shifts set membership_id = null where id = s1;
  update public.shifts set notes = 'Changed' where id = s2;
  perform pg_temp.as_user(uo, format('delete from public.shifts where id = %L returning id', s3));
  update public.memberships set status = 'suspended' where id = mk;
  r := pg_temp.as_user(uo, format('select public.revert_rota_week(%L, %L, %L)', org, loc, wk2 + 7));
  if r not like 'ERR:%' and (select count(*) = 2 from public.shifts where id in (s1, s3) and membership_id is null) and (select notes is null and membership_id = mo from public.shifts where id = s2) then passed := passed + 1; else fails := fails || ('R12 ' || r); end if;
  update public.memberships set status = 'active' where id = mk;

  -- R13 suspended today with a last day still to come: that day doesn't count any more. The coming shifts become open, and the manager hears whose
  s1 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 15); s2 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 16);
  perform pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2 + 14));
  update public.memberships set status = 'suspended', ends_on = wk2 + 15 where id = mk;
  r := pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2 + 14));
  if r not like 'ERR:%' and r::jsonb #>> '{opened,0,shifts}' = '2' and (select bool_and(membership_id is null and status = 'published') from public.shifts where id in (s1, s2)) then passed := passed + 1; else fails := fails || ('R13 ' || r); end if;
  -- R14 and they can't be given one; the days until today still count (their hours can be added)
  r := pg_temp.as_user(uo, format('update public.shifts set membership_id = %L where id = %L returning id', mk, s1));
  if r like 'ERR:P0001:That person does not work at this property%' and private.member_works_on(mk, loc, today) and not private.member_works_on(mk, loc, today + 1) then passed := passed + 1; else fails := fails || ('R14 ' || r); end if;
  update public.memberships set status = 'active', ends_on = null where id = mk;

  -- R15 swaps of shifts that publishing opens are closed: a colleague who took the leaver's shift, and a colleague whose swap gave the leaver's back, are told
  update public.memberships set status = 'active', ends_on = null where id = ml;
  s1 := pg_temp.shift(org, loc, kitchen, ml, wk2 + 22); s2 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 23); s3 := pg_temp.shift(org, loc, kitchen, ml, wk2 + 24); s4 := pg_temp.shift(org, loc, kitchen, mk, wk2 + 25); s5 := pg_temp.shift(org, loc, kitchen, ml, wk2 + 26);
  perform pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2 + 21));
  perform pg_temp.as_user(ul, format('insert into public.shift_swaps (organisation_id, shift_id) values (%L, %L), (%L, %L) returning id', org, s1, org, s5));
  perform pg_temp.as_user(uk, format('insert into public.shift_swaps (organisation_id, shift_id) values (%L, %L), (%L, %L) returning id', org, s2, org, s4));
  perform pg_temp.as_user(uk, format('update public.shift_swaps set status = ''accepted'' where shift_id = %L returning id', s1));
  perform pg_temp.as_user(ul, format('update public.shift_swaps set status = ''accepted'', return_shift_id = %L where shift_id = %L returning id', s3, s2));
  select string_agg(w.status, ' ' order by s.starts_at) into r from public.shift_swaps w join public.shifts s on s.id = w.shift_id where w.shift_id in (s1, s2, s4, s5);
  if r is distinct from 'accepted accepted offered offered' then fails := fails || ('R15 setup ' || coalesce(r, '-')); end if;
  delete from public.notifications where organisation_id = org;
  update public.memberships set status = 'suspended', ends_on = today where id = ml;
  perform pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2 + 21));
  select string_agg(w.status, ' ' order by s.starts_at) into r from public.shift_swaps w join public.shifts s on s.id = w.shift_id where w.shift_id in (s1, s2, s4, s5);
  select count(*) into n from public.notifications where organisation_id = org and kind = 'shift.swap_decided' and recipient_id = uk and title like 'A shift offer was withdrawn: %';
  if r = 'cancelled cancelled offered cancelled' and n = 2 and not exists (select 1 from public.notifications where organisation_id = org and recipient_id = ul) then passed := passed + 1; else fails := fails || format('R15 %s, %s told', r, n); end if;
  -- R16 nobody else can close a swap that still stands
  r := pg_temp.as_user(uo, format('update public.shift_swaps set status = ''cancelled'' where shift_id = %L returning status', s4));
  if r like 'ERR:P0001:Only the person who offered%' or r = '' then passed := passed + 1; else fails := fails || ('R16 ' || r); end if;

  -- T: a repeating task of the leaver
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  insert into public.tasks (organisation_id, location_id, title, assignee_id, recurrence, due_at, created_by) values (org, loc, 'Wipe the shelves', uk, 'daily', now(), uo) returning id into t1;
  insert into public.tasks (organisation_id, location_id, title, assignee_id, created_by) values (org, loc, 'Order napkins', uk, uo) returning id into t2;
  update public.memberships set status = 'suspended' where id = mk;
  -- T1 it can be finished; the next one is for nobody yet
  r := pg_temp.as_user(uo, format('update public.tasks set status = ''done'' where id = %L returning status', t1));
  if r = 'done' and (select assignee_id is null and status = 'open' from public.tasks where source_type = 'recurrence' and source_id = t1) then passed := passed + 1; else fails := fails || ('T1 ' || r); end if;
  -- T2 it can be given to somebody else
  r := pg_temp.as_user(uo, format('update public.tasks set assignee_id = %L where id = %L returning status', ub, t2));
  if r = 'open' then passed := passed + 1; else fails := fails || ('T2 ' || r); end if;
  -- T3 but not to somebody who left
  r := pg_temp.as_user(uo, format('update public.tasks set assignee_id = %L where id = %L returning status', ul, t2));
  if r like 'ERR:P0001:The assignee%' then passed := passed + 1; else fails := fails || ('T3 ' || r); end if;
  -- T4 it can be cancelled
  update public.tasks set assignee_id = ub where id = t2;
  update public.memberships set status = 'suspended' where id = mb;
  r := pg_temp.as_user(uo, format('update public.tasks set status = ''cancelled'' where id = %L returning status', t2));
  if r = 'cancelled' then passed := passed + 1; else fails := fails || ('T4 ' || r); end if;
  update public.memberships set status = 'active' where id in (mk, mb);

  -- O: two people ask for an open shift, and the manager gives it to one of them
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) values (org, mb, loc, kitchen);
  s1 := pg_temp.shift(org, loc, kitchen, null, wk2 + 4);
  perform pg_temp.as_user(uo, format('select public.publish_rota_week(%L, %L, %L)', org, loc, wk2));
  perform pg_temp.as_user(uk, format('insert into public.shift_claims (organisation_id, shift_id) values (%L, %L) returning id', org, s1));
  perform pg_temp.as_user(ub, format('insert into public.shift_claims (organisation_id, shift_id) values (%L, %L) returning id', org, s1));
  delete from public.notifications where organisation_id = org;
  -- O1 staff can't give it to themselves
  r := pg_temp.as_user(uk, format('select public.assign_open_shift(%L, %L, %L)', org, s1, mk));
  if r <> 'true' and (select membership_id is null from public.shifts where id = s1) then passed := passed + 1; else fails := fails || ('O1 ' || r); end if;
  r := pg_temp.as_user(uo, format('select public.assign_open_shift(%L, %L, %L)', org, s1, mk));
  -- O2 theirs is approved and the other declined
  if r = 'true' and (select string_agg(status, ',' order by (membership_id = mk) desc) from public.shift_claims where shift_id = s1) = 'approved,declined' and (select membership_id = mk from public.shifts where id = s1) then passed := passed + 1; else fails := fails || ('O2 ' || r); end if;
  -- O3 each hears their own answer, once
  if (select string_agg(title, '|') from public.notifications where organisation_id = org and recipient_id = uk) like 'The shift is yours%' and (select count(*) = 1 from public.notifications where organisation_id = org and recipient_id = uk)
     and (select string_agg(title, '|') from public.notifications where organisation_id = org and recipient_id = ub) like '%was not approved%' then passed := passed + 1; else fails := fails || ('O3 ' || coalesce((select string_agg(title, '|') from public.notifications where organisation_id = org), '-')); end if;
  -- O4 a shift that is taken, and one of another business, answer no
  if pg_temp.as_user(uo, format('select public.assign_open_shift(%L, %L, %L)', org, s1, mb)) = 'false' and pg_temp.as_user(ux, format('select public.assign_open_shift(%L, %L, %L)', org, s1, mb)) = 'false' then passed := passed + 1; else fails := fails || 'O4'::text; end if;

  -- H: the leaver's last day was three days ago; their hours of that day were forgotten
  update public.memberships set ends_on = today - 3 where id = ml;
  r := pg_temp.as_user(uo, format('select public.add_time_entry(%L, %L, %L, %L, 0, null)', ml, loc, (today - 3 + time '09:00') at time zone 'Europe/London', (today - 3 + time '15:00') at time zone 'Europe/London'));
  if r ~ '^[0-9a-f-]{36}$' then passed := passed + 1; else fails := fails || ('H1 ' || r); end if;
  -- H2 not for a day after it, and the message says why
  r := pg_temp.as_user(uo, format('select public.add_time_entry(%L, %L, %L, %L, 0, null)', ml, loc, (today - 2 + time '09:00') at time zone 'Europe/London', (today - 2 + time '15:00') at time zone 'Europe/London'));
  if r like 'ERR:P0001:%last day%' then passed := passed + 1; else fails := fails || ('H2 ' || r); end if;
  -- H3 somebody suspended without a last day: still refused
  r := pg_temp.as_user(uo, format('select public.add_time_entry(%L, %L, %L, %L, 0, null)', ms, loc, (today - 2 + time '09:00') at time zone 'Europe/London', (today - 2 + time '15:00') at time zone 'Europe/London'));
  if r like 'ERR:P0001:%' then passed := passed + 1; else fails := fails || ('H3 ' || r); end if;
  -- H4 a property they never worked at
  r := pg_temp.as_user(uo, format('select public.add_time_entry(%L, %L, %L, %L, 0, null)', ml, loc2, (today - 4 + time '09:00') at time zone 'Europe/London', (today - 4 + time '15:00') at time zone 'Europe/London'));
  if r like 'ERR:P0001:%' then passed := passed + 1; else fails := fails || ('H4 ' || r); end if;
  -- H5 a colleague without the permission, and another business
  if pg_temp.as_user(uk, format('select public.add_time_entry(%L, %L, %L, %L, 0, null)', ml, loc, (today - 5 + time '09:00') at time zone 'Europe/London', (today - 5 + time '15:00') at time zone 'Europe/London')) like 'ERR:%'
     and pg_temp.as_user(ux, format('select public.add_time_entry(%L, %L, %L, %L, 0, null)', ml, loc, (today - 5 + time '09:00') at time zone 'Europe/London', (today - 5 + time '15:00') at time zone 'Europe/London')) like 'ERR:%' then passed := passed + 1; else fails := fails || 'H5'::text; end if;

  -- C: a required check is ticked, then unticked
  r := pg_temp.as_user(uo, format('select public.save_checklist_template(%L, null, null, ''Close down'', null, ''other'', ''daily'', ''{1,2,3,4,5,6,7}'', null, ''[{"kind": "check", "label": "Gas off", "required": true}, {"kind": "text", "label": "Note", "required": false}]'')', org));
  if r like 'ERR:%' then raise exception 'checklist: %', r; end if;
  select i.id into item from public.checklist_items i join public.checklist_templates x on x.current_version_id = i.version_id where x.organisation_id = org and i.kind = 'check';
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  select org, loc, x.id, x.current_version_id, today from public.checklist_templates x join public.checklist_items i on i.version_id = x.current_version_id where i.id = item returning id into run;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date) select organisation_id, location_id, template_id, version_id, today - 1 from public.checklist_runs where id = run returning id into run2;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at) values
    (gen_random_uuid(), org, run, item, true, now() - interval '10 minutes'), (gen_random_uuid(), org, run, item, false, now() - interval '5 minutes');
  -- C1 it isn't done
  r := pg_temp.as_user(uo, format('update public.checklist_runs set status = ''completed'' where id = %L returning status', run));
  if r like 'ERR:P0001:Complete all required%' then passed := passed + 1; else fails := fails || ('C1 ' || r); end if;
  -- C2 a tick made earlier on a phone without a signal, and sent now, doesn't count either
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at) values (gen_random_uuid(), org, run, item, true, now() - interval '8 minutes');
  r := pg_temp.as_user(uo, format('update public.checklist_runs set status = ''completed'' where id = %L returning status', run));
  if r like 'ERR:P0001:Complete all required%' then passed := passed + 1; else fails := fails || ('C2 ' || r); end if;
  -- C3 ticked again: done
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at) values (gen_random_uuid(), org, run, item, true, now() - interval '1 minute');
  r := pg_temp.as_user(uo, format('update public.checklist_runs set status = ''completed'' where id = %L returning status', run));
  if r = 'completed' then passed := passed + 1; else fails := fails || ('C3 ' || r); end if;

  -- C4 a phone whose clock is a few minutes ahead: the answer counts from when it was received, so a later one isn't hidden behind it
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at) values (gen_random_uuid(), org, run2, item, true, now() + interval '4 minutes') returning (responded_at = now())::text into r;
  if r = 'true' then passed := passed + 1; else fails := fails || ('C4 ' || r); end if;

  raise exception 'LEAVERS TESTS %', case when fails = '{}' then format('PASSED (%s/%s)', passed, passed) else format('FAILED (%s passed): %s', passed, array_to_string(fails, ' | ')) end;
end $t$;
