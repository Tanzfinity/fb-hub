-- Taventra Hub · Who may open a property's spa (22/12/2026). Plan: docs/superpowers/plans/2026-12-22-department-home.md, task 1.
-- Impersonates the default role templates and proves, for a spa that is not linked to a department, linked, relinked,
-- linked to an archived department and unlinked again by a deleted department, that:
--   * a restaurant manager, another department's supervisor, a suspended therapist, a therapist who does not work at the
--     property and another business read nothing and are refused by every spa function, even with every spa permission;
--   * the owner, general manager, duty manager and whole-property staff keep the spa throughout; the spa manager has it
--     while linked, and named therapists while linked or not.
-- U unlinked · L linked · R relinked · A archived department · D deleted department · V all-properties vouchers ·
-- G the consultation log · C the nightly job with nobody signed in · B the backfill's choice · M spa_my_locations.
-- Self-rolling-back. success → "SPA DEPARTMENT ACCESS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  u jsonb := '{}'; m jsonb := '{}';     -- user and membership ids by short name
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc3 uuid; dep_spa uuid; dep_rest uuid; dep_hk uuid; dep_x uuid;
  room uuid; tr uuid; tr2 uuid; eq uuid; pkg uuid; conn uuid; ap uuid; ap_new uuid; bk uuid; vo uuid; vo_loc uuid;
  code text; code_loc text; wl uuid; clo uuid; blk uuid; j jsonb; k text; n int; n2 int; at_ timestamptz;
  bad text[] := '{}'; npass int := 0; before int; expected int;
begin
  create function pg_temp.act(p_user uuid) returns void language sql as $f$
    select set_config('request.jwt.claims', case when p_user is null then '' else
      json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  $f$;
  -- 'allowed' or the refusal's code; what an allowed call did is undone, so one leak cannot hide another
  create function pg_temp.code_of(p_sql text) returns text language plpgsql as $f$
  begin
    execute p_sql;
    raise exception 'undo' using errcode = 'ZZ001';
  exception
    when sqlstate 'ZZ001' then return 'allowed';
    when others then return sqlstate;
  end $f$;
  -- rows of every spa table the signed-in person can read in a business
  create function pg_temp.spa_rows(p_org uuid) returns jsonb language plpgsql as $f$
  declare t text; c int; r jsonb := '{}';
  begin
    foreach t in array array['spa_settings', 'spa_rooms', 'spa_treatments', 'spa_therapist_treatments',
      'spa_consent_form_versions', 'spa_consult_form_versions', 'spa_opening_hours', 'spa_closures', 'spa_equipment',
      'spa_treatment_equipment', 'spa_packages', 'spa_package_items', 'spa_appointments', 'spa_appointment_events',
      'spa_consents', 'spa_bookings', 'spa_blocks', 'spa_waitlist', 'spa_vouchers', 'spa_voucher_redemptions', 'spa_payments',
      'spa_pay_accounts'] loop
      execute format('select count(*) from public.%I where organisation_id = $1', t) into c using p_org;
      if c > 0 then r := r || jsonb_build_object(t, c); end if;
    end loop;
    select count(*) into c from private.spa_attention(p_org, now());
    if c > 0 then r := r || jsonb_build_object('spa_attention', c); end if;
    select count(*) into c from public.action_centre(p_org) a where a.kind like 'spa%';
    if c > 0 then r := r || jsonb_build_object('action_centre', c); end if;
    select count(*) into c from public.search_workspace(p_org, 'Massage') x where to_jsonb(x)::text ilike '%massage%';
    if c > 0 then r := r || jsonb_build_object('search', c); end if;
    return r;
  end $f$;
  -- every signed-in spa function with real ids; returns those that were not refused with 42501
  create table pg_temp.spa_calls (name text, call text);
  grant select on pg_temp.spa_calls to authenticated;
  create function pg_temp.not_refused() returns text[] language plpgsql as $f$
  declare c record; s text; r text[] := '{}';
  begin
    for c in select * from pg_temp.spa_calls loop
      s := pg_temp.code_of(c.call);
      if s <> '42501' then r := r || (c.name || '=' || s); end if;
    end loop;
    return r;
  end $f$;

  -- people: o owner, gm, dm duty manager, wp whole-property supervisor, sm spa manager, th therapist,
  -- rm restaurant manager, rx restaurant manager given every spa permission, hs housekeeping supervisor,
  -- ts suspended therapist, tx named therapist who works only at the lodge, b another business's owner
  foreach k in array array['o', 'gm', 'dm', 'wp', 'sm', 'th', 'rm', 'rx', 'hs', 'ts', 'tx', 'b'] loop
    u := u || jsonb_build_object(k, gen_random_uuid());
  end loop;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select v::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'spad-' || e.key || '-' || sfx || '@example.test', now(), now(), now()
  from jsonb_each_text(u) e(key, v);
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.act((u ->> 'b')::uuid);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa Dept B', 'spad-b-' || sfx, '{hotel}', 'Hotel B');
  reset role;
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  select id into org from public.create_organisation('Spa Dept A', 'spad-a-' || sfx, '{hotel}', 'Hotel A');
  reset role;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Lodge') returning id into loc2;
  insert into public.locations (organisation_id, name) values (org, 'Barn') returning id into loc3;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'spa' from unnest(array[org, org_b]) o on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Wellness', 'other')
  returning id into dep_spa;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Restaurant', 'other')
  returning id into dep_rest;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Rooms', 'housekeeping')
  returning id into dep_hk;
  -- rx's role: the default Department Manager plus everything else about spas
  insert into public.roles (organisation_id, key, name, is_system) values (org, 'dm_plus', 'Department Manager plus', false);
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, p from public.roles r,
    (select rtp.permission_key as p from public.role_template_permissions rtp where rtp.role_key = 'department_manager'
     union select unnest(array['spa.view', 'spa.book', 'spa.manage', 'spa.consult', 'spa.block', 'audit.view', 'integrations.manage'])) x
  where r.organisation_id = org and r.key = 'dm_plus';
  insert into public.memberships (organisation_id, user_id, role_id, status)
  select org, (u ->> x.k)::uuid, r.id, case when x.k = 'ts' then 'suspended' else 'active' end
  from (values ('gm', 'general_manager'), ('dm', 'duty_manager'), ('wp', 'supervisor'), ('sm', 'department_manager'),
               ('th', 'team_member'), ('rm', 'department_manager'), ('rx', 'dm_plus'), ('hs', 'supervisor'),
               ('ts', 'team_member'), ('tx', 'team_member')) x(k, role)
  join public.roles r on r.organisation_id = org and r.key = x.role;
  select jsonb_object_agg(e.key, ms.id) into m
  from jsonb_each_text(u) e(key, v) join public.memberships ms on ms.user_id = v::uuid and ms.organisation_id = org;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, (m ->> x.k)::uuid, x.l, x.d
  from (values ('gm', loc, null::uuid), ('dm', loc, null), ('wp', loc, null), ('sm', loc, dep_spa), ('th', loc, dep_spa),
               ('rm', loc, dep_rest), ('rx', loc, dep_rest), ('hs', loc, dep_hk), ('ts', loc, dep_rest),
               ('tx', loc2, null)) x(k, l, d);

  -- the spa, set up by the owner and not linked to a department
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  perform public.spa_save_settings(org, loc, null, 10);
  room := public.spa_save_room(org, null, loc, 'Room 1', 'treatment', false);
  tr := public.spa_save_treatment(org, null, loc, 'Massage', 60, true, 'M60', false);
  tr2 := public.spa_save_treatment(org, null, loc, 'Facial', 30, false, null, false);
  eq := public.spa_save_equipment(org, null, loc, 'Heater', 2, false);
  perform public.spa_save_treatment_extras(org, tr, jsonb_build_object('price_pence', 6000, 'equipment',
    jsonb_build_array(jsonb_build_object('equipment_id', eq, 'units', 1))));
  perform public.spa_set_therapist_treatments(org, (m ->> 'th')::uuid, array[tr, tr2]);
  perform public.spa_publish_consent_form(org, loc, 'Consent', 'I agree.');
  perform public.spa_publish_consult_form(org, loc, '[{"id":"q1","text":"Any allergies?","type":"yes_no"}]');
  pkg := public.spa_save_package(org, null, loc, jsonb_build_object('name', 'Day', 'price_pence', 9000,
    'items', jsonb_build_array(tr)));
  clo := public.spa_save_closure(org, loc, date '2035-12-25', 'Christmas');
  j := public.spa_issue_voucher(org, jsonb_build_object('kind', 'value', 'value_pence', 9000, 'expires_on', '2040-01-01',
    'buyer_name', 'Pat Buyer'));
  vo := (j ->> 'id')::uuid; code := j ->> 'code';
  j := public.spa_issue_voucher(org, jsonb_build_object('kind', 'value', 'value_pence', 500, 'expires_on', '2040-01-01',
    'location_id', loc));
  vo_loc := (j ->> 'id')::uuid; code_loc := j ->> 'code';
  at_ := date_trunc('minute', now()) + interval '5 minutes';
  j := public.spa_book_booking(org, loc, jsonb_build_object('guest_name', 'Ada Guest', 'guest_email', 'ada@example.test',
    'guest_stay_ref', '101', 'payment', 'room_charge', 'voucher_code', code, 'lines', jsonb_build_array(
      jsonb_build_object('treatment_id', tr, 'therapist_id', m ->> 'th', 'room_id', room, 'starts_at', at_))));
  bk := (j ->> 'booking_id')::uuid;
  select id into ap from public.spa_appointments where booking_id = bk;
  perform public.spa_record_consent(org, ap, false);
  wl := public.spa_save_waitlist(org, null, loc, jsonb_build_object('on_date', '2035-01-01', 'guest_name', 'Wendy Wait',
    'guest_phone', '01234 567890'));
  blk := (public.spa_block_time(org, loc, array[room], null, '2035-06-01 10:00+01', '2035-06-01 11:00+01', 'Deep clean', false))[1];
  reset role;
  -- opening hours last, so that the booking above does not depend on the time of day
  insert into public.spa_opening_hours (organisation_id, location_id, weekday, opens, closes) values (org, loc, 1, '09:00', '17:00');
  insert into public.spa_therapist_treatments (organisation_id, membership_id, treatment_id)
  values (org, (m ->> 'ts')::uuid, tr), (org, (m ->> 'tx')::uuid, tr);
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (org, loc, 'mock_spa_booking', 'spa_booking', 'active') returning id into conn;

  insert into pg_temp.spa_calls
  select x.name, 'select public.' || x.name || '(' || quote_literal(org) || ', ' || x.args || ')'
  from (values
    ('spa_availability', format('%L, %L, %L', loc, '2035-01-02', tr)),
    ('spa_book', format('%L, %L, %L, %L, %L, %L, null', loc, tr2, m ->> 'th', room, '2035-01-02 10:00+00', 'X')),
    ('spa_book_booking', format('%L, %L', loc, jsonb_build_object('guest_name', 'X', 'lines', jsonb_build_array(
       jsonb_build_object('treatment_id', tr2, 'therapist_id', m ->> 'th', 'room_id', room, 'starts_at', '2035-01-02 10:00+00'))))),
    ('spa_move', format('%L, %L, %L, %L', ap, m ->> 'th', room, '2035-01-02 10:00+00')),
    ('spa_assign_import', format('%L, %L, %L', ap, m ->> 'th', room)),
    ('spa_set_status', format('%L, %L', ap, 'cancelled')),
    ('spa_set_booking_status', format('%L, %L', bk, 'cancelled')),
    ('spa_record_consent', format('%L, true', ap)),
    ('spa_mark_posted', format('%L', bk)),
    ('spa_to_post', format('%L', loc)),
    ('spa_booking_contact', format('%L', bk)),
    ('spa_booking_export', format('%L', bk)),
    ('spa_booking_erase', format('%L', bk)),
    ('spa_booking_summary', format('array[%L]::uuid[], %L, %L', loc, '2026-01-01', '2026-06-01')),
    ('spa_booking_summary', format('null, %L, %L', '2026-01-01', '2026-06-01')),
    ('spa_save_waitlist', format('null, %L, %L', loc, '{"on_date":"2035-01-01","guest_name":"X"}')),
    ('spa_save_waitlist', format('%L, %L, %L', wl, loc, '{"on_date":"2035-01-01","guest_name":"X"}')),
    ('spa_set_waitlist_status', format('%L, %L', wl, 'closed')),
    ('spa_issue_voucher', format('%L', '{"kind":"value","value_pence":100,"expires_on":"2040-01-01"}')),
    ('spa_issue_voucher', format('%L', jsonb_build_object('kind', 'value', 'value_pence', 100, 'expires_on', '2040-01-01',
       'location_id', loc))),
    ('spa_void_voucher', format('%L, %L', vo, 'x')),
    ('spa_void_voucher', format('%L, %L', vo_loc, 'x')),
    ('spa_restore_voucher', format('%L', bk)),
    ('spa_voucher_lookup', format('%L', code)),
    ('spa_voucher_lookup', format('%L', code_loc)),
    ('spa_voucher_lookup', format('%L', 'NOSUCHCD')),
    ('spa_consult_status', format('%L', ap)),
    ('spa_consult_open', format('%L', ap)),
    ('spa_consult_enter', format('%L, %L', ap, '{"q1":true}')),
    ('spa_consult_decide', format('%L, %L, null', ap, 'go_ahead')),
    ('spa_consult_export', format('%L', ap)),
    ('spa_consult_erase', format('%L', ap)),
    ('spa_consult_log', format('%L, %L', '2026-01-01', '2040-01-01')),
    ('spa_save_settings', format('%L, %L, 10', loc, dep_rest)),
    ('spa_save_booking_settings', format('%L, 5, 24', loc)),
    ('spa_save_online', format('%L, %L', loc, '{"enabled":false}')),
    ('spa_save_online_sites', format('%L, %L', loc, '{}')),
    ('spa_save_pay', format('%L, %L, 25, 50', loc, 'none')),
    ('spa_pay_connect_begin', format('%L', loc)),
    ('spa_pay_fee', format('%L, 100, %L', bk, 'X')),
    ('spa_guest_cancel', format('%L, 0', bk)),
    ('spa_pay_refund', format('%L, 100, %L', bk, 'X')),
    ('spa_set_consultations', format('%L, false, null, false', loc)),
    ('spa_save_room', format('null, %L, %L, %L, false', loc, 'X', 'treatment')),
    ('spa_save_room', format('%L, %L, %L, %L, true', room, loc, 'X', 'treatment')),
    ('spa_save_room_capacity', format('%L, 2', room)),
    ('spa_save_treatment', format('null, %L, %L, 60, false, null, false', loc, 'X')),
    ('spa_save_treatment_extras', format('%L, %L', tr, '{"price_pence":1}')),
    ('spa_set_therapist_treatments', format('%L, array[%L]::uuid[]', m ->> 'rx', tr)),
    ('spa_save_equipment', format('null, %L, %L, 1, false', loc, 'X')),
    ('spa_save_opening_hours', format('%L, %L', loc, '[]')),
    ('spa_save_closure', format('%L, %L, null', loc, '2035-01-03')),
    ('spa_delete_closure', format('%L', clo)),
    ('spa_save_package', format('null, %L, %L', loc, jsonb_build_object('name', 'X', 'price_pence', 1, 'items', jsonb_build_array(tr)))),
    ('spa_publish_consent_form', format('%L, %L, %L', loc, 'X', 'X')),
    ('spa_publish_consult_form', format('%L, %L', loc, '[{"id":"q1","text":"X","type":"text"}]')),
    ('spa_import', format('%L, %L, %L', conn, loc, '[]')),
    ('spa_confirm_booking', format('%L, true', bk)),
    ('spa_move_group', format('%L, %L, %L, %L, %L', ap, m ->> 'th', room, '2035-01-02 10:00+00',
      (select jsonb_agg(jsonb_build_object('id', x.id, 'starts_at', x.starts_at, 'therapist_id', x.therapist_id, 'room_id', x.room_id))
       from public.spa_appointments x where x.id = ap))),
    ('spa_block_time', format('%L, array[%L]::uuid[], null, %L, %L, null, true', loc, room, '2035-01-02 10:00+00', '2035-01-02 11:00+00')),
    ('spa_edit_block', format('%L, %L, null, %L, %L, null, true, %L', blk, room, '2035-06-01 12:00+01', '2035-06-01 13:00+01',
      (select to_jsonb(x) from public.spa_blocks x where x.id = blk))),
    ('spa_unblock_time', format('%L', blk)),
    ('spa_book_many', format('%L, %L, %L, %L, %L', loc, tr2, room, '2035-01-02 10:00+00', '[{"guest_name":"X","guests":1}]'))
  ) x(name, args);
  -- a new spa_* function must be added above (spa_waitlist_contact and spa_my_locations are checked on their own; the spa_public_* ones
  -- are for website visitors, not staff: spa_online_test); nobody signed in can call the ones for the spa-pay Edge Function
  select string_agg(p.proname, ', ') into k from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname like 'spa\_%' and p.proname not in ('spa_waitlist_contact', 'spa_my_locations')
    and has_function_privilege('authenticated', p.oid, 'execute')
    and p.proname not like 'spa\_public\_%' and p.proname not in (select name from pg_temp.spa_calls);
  if k is not null then bad := bad || ('functions not covered: ' || k); end if;

  -- The matrix, in each state of the link. "in" people read the appointment, the settings and the voucher.
  declare
    phase text; who text; open_to text[]; closed_to text[]; got jsonb; refused text[];
  begin
    foreach phase in array array['U', 'L', 'R', 'A', 'D'] loop
      before := coalesce(cardinality(bad), 0);
      perform pg_temp.act((u ->> 'o')::uuid);
      if phase = 'L' then
        set local role authenticated;
        perform public.spa_save_settings(org, loc, dep_spa, 10);
        reset role;
      elsif phase = 'R' then
        -- linked to the wrong department by mistake, used, then put right: rows made meanwhile carry the old department
        set local role authenticated;
        perform public.spa_save_settings(org, loc, dep_rest, 10);
        reset role;
        delete from public.spa_opening_hours where location_id = loc;
        set local role authenticated;
        ap_new := public.spa_book(org, loc, tr2, (m ->> 'th')::uuid, room, '2035-02-01 10:00+00', 'Rae Relink', null);
        perform public.spa_save_settings(org, loc, dep_spa, 10);
        reset role;
        if (select department_id from public.spa_appointments where id = ap_new) is distinct from dep_rest then
          bad := bad || 'R: the fixture row does not carry the old department'::text;
        end if;
        insert into pg_temp.spa_calls values
          ('spa_set_status', format('select public.spa_set_status(%L, %L, %L)', org, ap_new, 'cancelled')),
          ('spa_consult_status', format('select public.spa_consult_status(%L, %L)', org, ap_new));
      elsif phase = 'A' then
        update public.departments set archived_at = now() where id = dep_spa;
      elsif phase = 'D' then
        update public.departments set archived_at = null where id = dep_spa;
        insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Wellness 2', 'other')
        returning id into dep_x;
        update public.employee_assignments set department_id = dep_x where department_id = dep_spa;
        delete from public.departments where id = dep_spa;
        if (select department_id from public.spa_settings where location_id = loc) is not null then
          bad := bad || 'D: deleting the department did not unlink the spa'::text;
        end if;
      end if;
      open_to := array['o', 'gm', 'dm', 'wp', 'th'] || case when phase in ('L', 'R', 'A') then array['sm'] else '{}' end;
      closed_to := array['rm', 'rx', 'hs', 'ts', 'tx', 'b'] || case when phase in ('U', 'D') then array['sm'] else '{}' end;
      foreach who in array open_to loop
        perform pg_temp.act((u ->> who)::uuid);
        set local role authenticated;
        got := pg_temp.spa_rows(org);
        select count(*) into n from public.spa_appointments where id = ap;
        select count(*) into n2 from public.spa_waitlist_contact(org, array[wl]) c where c.guest_phone is not null;
        k := pg_temp.code_of(format('select public.spa_voucher_lookup(%L, %L)', org, code));
        reset role;
        if n <> 1 or n2 <> 1 or k <> 'allowed' or not (got ?& array['spa_settings', 'spa_rooms', 'spa_bookings', 'spa_blocks', 'spa_vouchers',
             'spa_waitlist', 'spa_consents', 'spa_attention', 'search']) then
          bad := bad || (phase || ': ' || who || ' lost the spa: ' || k || ' ' || got::text);
        end if;
      end loop;
      foreach who in array closed_to loop
        perform pg_temp.act((u ->> who)::uuid);
        set local role authenticated;
        got := pg_temp.spa_rows(org);
        refused := pg_temp.not_refused();
        select count(*) into n from unnest(array[pg_temp.code_of(format(
          'select 1 / count(*) from public.spa_waitlist_contact(%L, array[%L]::uuid[])', org, wl))]) c where c = 'allowed';
        reset role;
        -- the lodge therapist covers the whole lodge: all-properties vouchers and the lodge's own (empty) figures are theirs
        if who = 'tx' then
          got := got - 'spa_vouchers' - 'spa_voucher_redemptions';
          refused := array_remove(array_remove(array_remove(refused, 'spa_voucher_lookup=allowed'), 'spa_voucher_lookup=P0002'),
            'spa_booking_summary=allowed');
        end if;
        if got <> '{}' or n <> 0 then bad := bad || (phase || ': ' || who || ' reads ' || got::text || ' contacts ' || n); end if;
        if cardinality(refused) > 0 then bad := bad || (phase || ': ' || who || ' not refused: ' || array_to_string(refused, ', ')); end if;
      end loop;
      if coalesce(cardinality(bad), 0) = before then npass := npass + 1; end if;
    end loop;
  end;

  -- V all-properties vouchers for a department's manager: only with a spa of their own
  before := cardinality(bad);
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  perform public.spa_save_settings(org, loc, dep_x, 10);
  reset role;
  perform pg_temp.act((u ->> 'sm')::uuid);
  set local role authenticated;
  select count(*) into n from public.spa_vouchers where organisation_id = org;
  reset role;
  if n <> 2 then bad := bad || format('V: spa manager sees %s vouchers', n); end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- G the consultation log: a department role with audit.view sees only its own spa's entries
  before := cardinality(bad);
  insert into private.spa_access_log (organisation_id, appointment_id, action) values (org, ap, 'opened');
  insert into private.spa_access_log (organisation_id, appointment_id, action) values (org, gen_random_uuid(), 'opened');
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org, (m ->> 'rx')::uuid, loc3, null);
  perform pg_temp.act((u ->> 'rx')::uuid);
  set local role authenticated;
  select count(*) into n from public.spa_consult_log(org, date '2026-01-01', date '2040-01-01');
  reset role;
  if n <> 0 then bad := bad || format('G: a manager of another property reads %s log rows', n); end if;
  update public.employee_assignments set department_id = dep_x where membership_id = (m ->> 'rx')::uuid and location_id = loc;
  perform pg_temp.act((u ->> 'rx')::uuid);
  set local role authenticated;
  select count(*) into n from public.spa_consult_log(org, date '2026-01-01', date '2040-01-01') l where l.appointment_id = ap;
  select count(*) into n2 from public.spa_consult_log(org, date '2026-01-01', date '2040-01-01') l where l.appointment_id is distinct from ap;
  reset role;
  if n < 1 or n2 <> 0 then bad := bad || format('G: a spa auditor reads %s own and %s other log rows', n, n2); end if;
  perform pg_temp.act((u ->> 'o')::uuid);
  set local role authenticated;
  select count(distinct appointment_id) into n from public.spa_consult_log(org, date '2026-01-01', date '2040-01-01');
  reset role;
  if n < 2 then bad := bad || format('G: the owner reads %s of the log', n); end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- C the nightly retention job runs with nobody signed in
  before := cardinality(bad);
  perform pg_temp.act(null);
  select count(*) into expected from public.spa_bookings where organisation_id = org and guest_name <> '—';
  perform private.spa_consult_purge(date '2045-01-01');
  select count(*) into n from public.spa_bookings where organisation_id = org and guest_name <> '—';
  select count(*) into n2 from public.spa_waitlist where organisation_id = org;
  if expected = 0 or n <> 0 or n2 <> 0 then bad := bad || format('C: purge left %s of %s guests, %s waiting', n, expected, n2); end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- B the backfill chooses only when exactly one active department holds every named therapist
  before := cardinality(bad);
  if to_regprocedure('private.spa_department_candidate(uuid)') is null then
    bad := bad || 'B: private.spa_department_candidate is missing'::text;
  else
    delete from public.spa_therapist_treatments where organisation_id = org;
    execute 'select private.spa_department_candidate($1)' into dep_spa using loc;
    if dep_spa is not null then bad := bad || 'B: chose with no therapist'::text; end if;
    insert into public.spa_therapist_treatments (organisation_id, membership_id, treatment_id)
    values (org, (m ->> 'th')::uuid, tr), (org, (m ->> 'ts')::uuid, tr);
    execute 'select private.spa_department_candidate($1)' into dep_spa using loc;
    if dep_spa is distinct from dep_x then bad := bad || 'B: did not choose the therapists'' department'::text; end if;
    foreach k in array array['kitchen', 'foh', 'bar', 'housekeeping', 'reception', 'maintenance', 'events', 'management'] loop
      update public.departments set kind = k where id = dep_x;
      execute 'select private.spa_department_candidate($1)' into dep_spa using loc;
      if dep_spa is not null then bad := bad || ('B: chose a department of kind ' || k); end if;
    end loop;
    update public.departments set kind = 'other' where id = dep_x;
    insert into public.department_modules (organisation_id, department_id, module_key) values (org, dep_x, 'rota');
    execute 'select private.spa_department_candidate($1)' into dep_spa using loc;
    if dep_spa is not null then bad := bad || 'B: chose a department that does not use the spa module'::text; end if;
    delete from public.department_modules where department_id = dep_x;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    values (org, (m ->> 'th')::uuid, loc, dep_rest);
    execute 'select private.spa_department_candidate($1)' into dep_spa using loc;
    if dep_spa is not null then bad := bad || 'B: chose between two departments'::text; end if;
    update public.departments set archived_at = now() where id = dep_rest;
    execute 'select private.spa_department_candidate($1)' into dep_spa using loc;
    if dep_spa is distinct from dep_x then bad := bad || 'B: an archived department counted'::text; end if;
    insert into public.spa_therapist_treatments (organisation_id, membership_id, treatment_id)
    values (org, (m ->> 'hs')::uuid, tr);
    execute 'select private.spa_department_candidate($1)' into dep_spa using loc;
    if dep_spa is not null then bad := bad || 'B: chose with a therapist outside the department'::text; end if;
  end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  -- M spa_my_locations tells the page which spas the person may open
  before := cardinality(bad);
  if to_regprocedure('public.spa_my_locations(uuid)') is null then
    bad := bad || 'M: public.spa_my_locations is missing'::text;
  else
    foreach k in array array['o:3', 'gm:3', 'wp:1', 'sm:1', 'th:1', 'rm:0', 'hs:0', 'ts:0', 'b:0'] loop
      perform pg_temp.act((u ->> split_part(k, ':', 1))::uuid);
      set local role authenticated;
      execute 'select count(*) from public.spa_my_locations($1)' into n using org;
      reset role;
      if n <> split_part(k, ':', 2)::int then bad := bad || format('M: %s got %s', k, n); end if;
    end loop;
    if has_function_privilege('anon', 'public.spa_my_locations(uuid)', 'execute')
       or has_function_privilege('anon', 'private.rls_spa_locations()', 'execute')
       or has_function_privilege('authenticated', 'private.spa_department_candidate(uuid)', 'execute') then
      bad := bad || 'M: a function is open to too many'::text;
    end if;
  end if;
  if cardinality(bad) = before then npass := npass + 1; end if;

  if cardinality(bad) > 0 then
    raise exception 'SPA DEPARTMENT ACCESS TEST FAILED (% of 10 passed): %', npass, array_to_string(bad, ' | ');
  end if;
  raise exception 'SPA DEPARTMENT ACCESS TESTS PASSED (%/10)', npass;
end
$t$;
