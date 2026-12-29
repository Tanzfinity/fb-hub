-- Taventra Hub · What happens later to somebody added from another property (review, 26/12/2026).
--   MV1 Editing the departments of the first property never makes the second one the person's own.
--   MV2 When the first property ends the work, the second becomes the person's own, for good: a third
--       property that adds or invites them gets a visitor, and the second keeps its reach.
--   MV3 The first property can then add them again, and the search of a third one finds them.
--   MV4 Every way a place can go: department or property deleted, several people at once, archiving
--       (which ends nothing), a person with another own place, a person purged.
--   MV5 Somebody deleted and invited by another property starts there as ordinary staff; the places from
--       before do not come back, the history keeps them. Invited to the same property: as before.
--   MV6 A swap that gives back a shift of another property is not for the second manager to approve.
--   MV7 The search stops after 51 names, so that the page can say there are more; accents don't matter.
--   MV8 Changing the departments of a visitor, by anybody who manages them, leaves them a visitor.
--   MV9 A property's own place that goes leaves its other places there its own, not a visitor's.
-- Self-rolling-back. success → "OTHER PROPERTY MOVES TESTS PASSED (9/9)". Development database only.
create function pg_temp.mv_try(q text) returns text language plpgsql as $f$
declare n int;
begin
  execute q; get diagnostics n = row_count; return 'ok ' || n;
exception when others then return sqlstate || ' ' || sqlerrm;
end $f$;
create function pg_temp.mv_as(u uuid) returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal1')::text, true)
$f$;
-- What the end of a request does: the checks that wait for the commit.
create function pg_temp.mv_commit() returns void language plpgsql as $f$
begin
  set constraints all immediate; set constraints all deferred;
end $f$;
-- 'A-,B+' : places by first letter, + when marked, * for the home.
create function pg_temp.mv_places(m uuid) returns text language sql security definer as $f$
  select string_agg(distinct substr(l.name, 4, 1) || case when a.added_from_elsewhere then '+' else '-' end, ',' order by substr(l.name, 4, 1) || case when a.added_from_elsewhere then '+' else '-' end)
  from public.employee_assignments a join public.locations l on l.id = a.location_id where a.membership_id = m
$f$;

do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ubg uuid := gen_random_uuid();
  us uuid[]; ms uuid[]; mbg uuid; mg uuid;
  org uuid; la uuid; lb uuid; lg uuid; ld uuid; da uuid; da2 uuid; bar uuid;
  r_gm uuid; r_team uuid; pos uuid; keep uuid; sw uuid; s1 uuid; s2 uuid;
  tok text := repeat('m', 32) || substr(md5(random()::text), 1, 8);
  r text; n int; x record; passed int := 0;
begin
  select array_agg(gen_random_uuid()) into us from generate_series(1, 14);
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'mv-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, ub, ug, ubg] || us) y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.mv_as(uo);
  set local role authenticated;
  select id into org from public.create_organisation('MV Org', 'mv-' || sfx, '{restaurant}', 'MV Alpha');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org, k from unnest(array['rota', 'staff']) k on conflict do nothing;
  select id into la from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'MV Beta') returning id into lb;
  insert into public.locations (organisation_id, name) values (org, 'MV Gamma') returning id into lg;
  insert into public.locations (organisation_id, name) values (org, 'MV Delta') returning id into ld;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, la, 'MV Kitchen', 'kitchen') returning id into da;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, la, 'MV Bar', 'bar') returning id into da2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, lb, 'MV Beta bar', 'bar') returning id into bar;
  select id into r_gm from public.roles where organisation_id = org and key = 'general_manager';
  select id into r_team from public.roles where organisation_id = org and key = 'team_member';
  insert into public.job_positions (organisation_id, name) values (org, 'MV Waiter') returning id into pos;
  insert into public.memberships (organisation_id, user_id, role_id) select org, y, r_gm from unnest(array[ua, ub]) y;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ug, r_gm) returning id into mg;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ubg, r_gm) returning id into mbg;
  insert into public.memberships (organisation_id, user_id, role_id) select org, y, r_team from unnest(us) y;
  select array_agg(m.id order by array_position(us, m.user_id)) into ms from public.memberships m where m.organisation_id = org and m.user_id = any (us);
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
  select org, m.id, y.l, true from (values (ua, la), (ub, lb), (ug, lg), (ubg, lb)) y(u, l) join public.memberships m on m.organisation_id = org and m.user_id = y.u;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, mbg, lg);
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary, job_position_id)
  select org, m, la, true, pos from unnest(ms) m;
  -- Everybody is added to Beta by its manager.
  perform pg_temp.mv_as(ub);
  set local role authenticated;
  foreach keep in array ms loop
    perform public.set_member_departments(keep, lb, '{}', null);
  end loop;
  reset role;
  perform pg_temp.mv_commit();
  if exists (select 1 from unnest(ms) m where pg_temp.mv_places(m) <> 'A-,B+') then raise exception 'OTHER PROPERTY MOVES TEST FAILED: set-up'; end if;

  -- MV1 -----------------------------------------------------------------------------------------
  perform pg_temp.mv_as(ua);
  set local role authenticated;
  for x in select * from (values
      ('whole to a department', array[da], da), ('to another department', array[da2], da2), ('to two', array[da, da2], da),
      ('to one of them', array[da2], da2), ('back to the whole property', '{}'::uuid[], null)) v(what, d, p) loop
    perform public.set_member_departments(ms[1], la, x.d, x.p);
    perform pg_temp.mv_commit();
    if pg_temp.mv_places(ms[1]) <> 'A-,B+' then reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV1 % gave %', x.what, pg_temp.mv_places(ms[1]); end if;
  end loop;
  reset role;
  -- Taken out and put back in one request, the other order.
  perform pg_temp.mv_as(uo);
  set local role authenticated;
  delete from public.employee_assignments where membership_id = ms[1] and location_id = la;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) values (org, ms[1], la, da);
  reset role;
  perform pg_temp.mv_commit();
  if pg_temp.mv_places(ms[1]) <> 'A-,B+' then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV1 out and in again gave %', pg_temp.mv_places(ms[1]); end if;
  passed := passed + 1;

  -- MV8 -----------------------------------------------------------------------------------------
  -- Beta gets a second department; the owner moves the visitor about there, then takes them out and adds them again.
  insert into public.departments (organisation_id, location_id, name, kind) values (org, lb, 'MV Beta kitchen', 'kitchen') returning id into keep;
  perform pg_temp.mv_as(uo);
  set local role authenticated;
  for x in select * from (values ('bar', array[bar], bar), ('kitchen', array[keep], keep), ('both', array[bar, keep], bar),
                                 ('whole property', '{}'::uuid[], null)) v(what, d, p) loop
    perform public.set_member_departments(ms[13], lb, x.d, x.p);
    perform pg_temp.mv_commit();
    if pg_temp.mv_places(ms[13]) <> 'A-,B+' then reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV8 % gave %', x.what, pg_temp.mv_places(ms[13]); end if;
  end loop;
  reset role;
  perform pg_temp.mv_as(ub);
  set local role authenticated;
  if private.can_manage_member(ms[13], 'people.manage') then reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV8 the visitor''s manager gained authority'; end if;
  reset role;
  perform pg_temp.mv_as(uo);
  set local role authenticated;
  perform public.set_member_departments(ms[13], lb, null, null);
  perform pg_temp.mv_commit();
  perform public.set_member_departments(ms[13], lb, '{}', null);
  perform pg_temp.mv_commit();
  reset role;
  if pg_temp.mv_places(ms[13]) <> 'A-,B-' then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV8 taken out and added again gave %', pg_temp.mv_places(ms[13]); end if;
  passed := passed + 1;

  -- MV9 -----------------------------------------------------------------------------------------
  -- Own at Alpha's kitchen and at Gamma, and in Alpha's bar with a mark: moved to the bar only.
  delete from public.employee_assignments where membership_id = ms[14];
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, added_from_elsewhere)
  values (org, ms[14], la, da, false), (org, ms[14], lg, null, false), (org, ms[14], la, da2, true), (org, ms[14], lb, null, true);
  perform pg_temp.mv_commit();
  perform pg_temp.mv_as(ua);
  set local role authenticated;
  perform public.set_member_departments(ms[14], la, array[da2], da2);
  perform pg_temp.mv_commit();
  if not private.can_manage_member(ms[14], 'people.manage') or pg_temp.mv_places(ms[14]) <> 'A-,B+,G-' then
    reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV9 Alpha lost its own person (%)', pg_temp.mv_places(ms[14]); end if;
  reset role;
  passed := passed + 1;

  -- MV2 -----------------------------------------------------------------------------------------
  perform pg_temp.mv_as(ua);
  set local role authenticated;
  for n in 1..4 loop perform public.set_member_departments(ms[n], la, null, null); end loop;
  reset role;
  perform pg_temp.mv_commit();
  if exists (select 1 from unnest(ms[1:4]) m where pg_temp.mv_places(m) <> 'B-') then
    raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV2 the second place stayed marked (%)', pg_temp.mv_places(ms[1]); end if;
  if not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'employee_assignments' and action = 'update'
      and actor_id = ua and changes ? 'added_from_elsewhere') then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV2 not in the audit log'; end if;
  -- An invitation from Gamma, and an ordinary add by somebody who runs Beta and Gamma.
  perform pg_temp.mv_as(ug);
  set local role authenticated;
  perform public.create_invitation(org, 'mv-' || substr(us[1]::text, 1, 8) || '-' || sfx || '@example.test', r_team, lg, encode(sha256(convert_to(tok || '1', 'UTF8')), 'hex'), '{}');
  reset role;
  perform pg_temp.mv_as(us[1]);
  set local role authenticated;
  perform public.accept_invitation(tok || '1');
  reset role;
  perform pg_temp.mv_as(ubg);
  set local role authenticated;
  perform public.set_member_departments(ms[2], lg, '{}', null);
  reset role;
  perform pg_temp.mv_commit();
  if pg_temp.mv_places(ms[1]) <> 'B-,G+' then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV2 invited by a third property: %', pg_temp.mv_places(ms[1]); end if;
  perform pg_temp.mv_as(ub);
  set local role authenticated;
  if not (private.can_manage_member(ms[1], 'people.manage') and private.can_manage_member(ms[2], 'people.manage')) then
    reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV2 the second property lost its reach'; end if;
  reset role;
  perform pg_temp.mv_as(ug);
  set local role authenticated;
  if private.can_manage_member(ms[1], 'people.manage') then reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV2 the third property took over'; end if;

  -- MV3 -----------------------------------------------------------------------------------------
  if not exists (select 1 from public.people_at_other_properties(org, lg) p where p.membership_id = ms[3]) then
    reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV3 a third property does not find them'; end if;
  r := pg_temp.mv_try(format('select public.set_member_departments(%L, %L, ''{}'', null)', ms[3], lg));
  reset role;
  if r <> 'ok 1' then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV3 a third property cannot add them (%)', r; end if;
  perform pg_temp.mv_as(ua);
  set local role authenticated;
  r := pg_temp.mv_try(format('select public.set_member_departments(%L, %L, ''{}'', null)', ms[4], la));
  reset role;
  perform pg_temp.mv_commit();
  if r <> 'ok 1' or pg_temp.mv_places(ms[4]) <> 'A+,B-' or pg_temp.mv_places(ms[3]) <> 'B-,G+' then
    raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV3 the first property cannot add them again (% %)', r, pg_temp.mv_places(ms[4]); end if;
  passed := passed + 2;

  -- MV4 -----------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', '', true);
  -- 5: only in a department that is deleted; 6: in that one and another; 7 also works at Delta; 8 is purged; 9, 10: several at once.
  delete from public.employee_assignments where membership_id = any (ms[5:6]) and location_id = la;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org, ms[5], la, da2), (org, ms[6], la, da2), (org, ms[6], la, da), (org, ms[7], ld, null);
  perform pg_temp.mv_commit();
  update public.departments set archived_at = now() where id = da2;
  perform pg_temp.mv_commit();
  if pg_temp.mv_places(ms[5]) <> 'A-,B+' then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV4 archiving a department ended something'; end if;
  delete from public.departments where id = da2;
  delete from public.employee_assignments where membership_id = ms[7] and location_id = ld;
  delete from public.employee_assignments where membership_id = any (ms[9:10]) and location_id = la;
  delete from public.memberships where id = ms[8];
  perform pg_temp.mv_commit();
  if pg_temp.mv_places(ms[5]) <> 'B-' or pg_temp.mv_places(ms[6]) <> 'A-,B+' or pg_temp.mv_places(ms[7]) <> 'A-,B+'
     or pg_temp.mv_places(ms[9]) <> 'B-' or pg_temp.mv_places(ms[10]) <> 'B-' then
    raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV4 % % % %', pg_temp.mv_places(ms[5]), pg_temp.mv_places(ms[6]), pg_temp.mv_places(ms[7]), pg_temp.mv_places(ms[9]); end if;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, ms[9], ld);
  update public.employee_assignments set added_from_elsewhere = true where membership_id = ms[9] and location_id = lb;
  update public.locations set archived_at = now() where id = ld;
  perform pg_temp.mv_commit();
  if pg_temp.mv_places(ms[9]) <> 'B+,D-' then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV4 archiving a property ended something'; end if;
  delete from public.locations where id = ld;
  perform pg_temp.mv_commit();
  if pg_temp.mv_places(ms[9]) <> 'B-' then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV4 deleting a property: %', pg_temp.mv_places(ms[9]); end if;
  passed := passed + 1;

  -- MV5 -----------------------------------------------------------------------------------------
  -- 11: also a visitor at Beta before; 12: only at Alpha. Both deleted by Alpha, invited by Beta.
  delete from public.employee_assignments where membership_id = ms[12] and location_id = lb;
  select id into keep from public.employee_assignments where membership_id = ms[6] and location_id = la;
  perform pg_temp.mv_as(ua);
  set local role authenticated;
  perform public.delete_member(ms[11], null);
  perform public.delete_member(ms[12], null);
  perform public.delete_member(ms[6], null);
  perform public.create_invitation(org, 'mv-' || substr(us[6]::text, 1, 8) || '-' || sfx || '@example.test', r_team, la, encode(sha256(convert_to(tok || '6', 'UTF8')), 'hex'), array[da]);
  reset role;
  perform pg_temp.mv_as(ub);
  set local role authenticated;
  for n in 11..12 loop
    perform public.create_invitation(org, 'mv-' || substr(us[n]::text, 1, 8) || '-' || sfx || '@example.test', r_team, lb, encode(sha256(convert_to(tok || n, 'UTF8')), 'hex'), array[bar]);
  end loop;
  reset role;
  foreach n in array array[6, 11, 12] loop
    perform pg_temp.mv_as(us[n]);
    set local role authenticated;
    perform public.accept_invitation(tok || n);
    reset role;
  end loop;
  perform pg_temp.mv_commit();
  for n in 11..12 loop
    if pg_temp.mv_places(ms[n]) <> 'B-' or (select count(*) from public.employee_assignments where membership_id = ms[n] and is_primary and department_id = bar) <> 1 then
      raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV5 the hire of the second property has %', pg_temp.mv_places(ms[n]); end if;
    if not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'employee_assignments' and action = 'delete'
        and changes ->> 'membership_id' = ms[n]::text and changes ->> 'location_id' = la::text)
       or not exists (select 1 from public.deleted_members where membership_id = ms[n] and 'MV Alpha' = any (properties) and restored_at is not null) then
      raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV5 the history is gone'; end if;
    perform pg_temp.mv_as(ub);
    set local role authenticated;
    if not private.can_manage_member(ms[n], 'people.manage') then reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV5 the second property does not manage its own hire'; end if;
    reset role;
    perform pg_temp.mv_as(ua);
    set local role authenticated;
    if private.can_manage_member(ms[n], 'people.manage') then reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV5 the first property is back'; end if;
    reset role;
  end loop;
  if pg_temp.mv_places(ms[6]) <> 'A-,B+' or not exists (select 1 from public.employee_assignments where id = keep) then
    raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV5 invited to the same property: %', pg_temp.mv_places(ms[6]); end if;
  passed := passed + 1;

  -- MV6 -----------------------------------------------------------------------------------------
  -- 7 (a visitor at Beta) offers a shift there, 10 (Beta's own) and 6 (a visitor) take it.
  perform set_config('request.jwt.claims', '', true);
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
  values (org, lb, ms[7], now() + interval '5 days', now() + interval '5 days 4 hours', 0) returning id into s1;
  update public.shifts set status = 'published', published_at = now() where id = s1;
  for x in select * from (values ('no shift back', null::uuid, 'approved', 'ok 1'), ('one of this property', lb, 'approved', 'ok 1'),
      ('one of another property', la, 'approved', 'P0001 The shift given in return is at another property%'),
      ('one of another property, declined', la, 'declined', 'ok 1')) v(what, l, st, want) loop
    begin
      s2 := null;
      if x.l is not null then
        insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
        values (org, x.l, ms[6], now() + interval '6 days', now() + interval '6 days 4 hours', 0) returning id into s2;
        update public.shifts set status = 'published', published_at = now() where id = s2;
      end if;
      perform pg_temp.mv_as(us[7]);
      set local role authenticated;
      insert into public.shift_swaps (organisation_id, shift_id) values (org, s1) returning id into sw;
      reset role;
      perform pg_temp.mv_as(us[6]);
      set local role authenticated;
      update public.shift_swaps set status = 'accepted', return_shift_id = s2 where id = sw;
      reset role;
      perform pg_temp.mv_as(ub);
      set local role authenticated;
      r := pg_temp.mv_try(format('update public.shift_swaps set status = %L where id = %L', x.st, sw));
      reset role;
      raise exception 'undo' using errcode = 'MV001';
    exception when sqlstate 'MV001' then null;
    end;
    if r not like x.want then raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV6 % gave %', x.what, r; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- MV7 -----------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', '', true);
  with u as (
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mv-many-' || i || '-' || sfx || '@example.test', now(), now(), now()
    from generate_series(1, 60) i returning id)
  insert into public.memberships (organisation_id, user_id, role_id) select org, id, r_team from u;
  update public.profiles p set full_name = 'Many ' || split_part(p.email::text, '-', 3) where p.email::text like 'mv-many-%' || sfx || '%';
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
  select org, m.id, la, true from public.memberships m join auth.users u on u.id = m.user_id where m.organisation_id = org and u.email like 'mv-many-%';
  update public.profiles set full_name = 'Zoë Many' where email::text like 'mv-many-7-%' || sfx || '%';
  perform pg_temp.mv_as(ug);
  set local role authenticated;
  if (select count(*) from public.people_at_other_properties(org, lg, 'MANY  zoe')) <> 1 then
    reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV7 accents and word order'; end if;
  if (select count(*) from public.people_at_other_properties(org, lg)) <> 51 or (select count(*) from public.people_at_other_properties(org, lg, 'many 60')) <> 1 then
    reset role; raise exception 'OTHER PROPERTY MOVES TEST FAILED: MV7 the search gives %', (select count(*) from public.people_at_other_properties(org, lg)); end if;
  reset role;
  passed := passed + 1;

  raise exception 'OTHER PROPERTY MOVES TESTS PASSED (%/9)', passed;
end;
$t$;
