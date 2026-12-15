-- Taventra Hub · Housekeeping v0 finish tests (15/12/2026): the occupancy and lost-property
-- disposal permissions (O1–O3); faults reported to Maintenance, out of order until the repair is
-- done (O4–O9); the lost property log, its keeping period, disposal and owner details (O10–O14);
-- Action Centre items for rooms not ready by check-in, rooms out of order for over a day and lost
-- property past its keeping date (O15–O18).
-- Plan: docs/superpowers/plans/2026-12-15-housekeeping-v0-finish.md.
-- Self-rolling-back. success → "HOUSEKEEPING OPS TESTS PASSED (18/18)". Development database only.
do $t$
declare
  -- uo: owner; ur: front desk with a custom role (view + occupancy only); uv: custom role with
  -- view only; ua: room attendant (team member in Housekeeping); ub: owner of another business
  uo uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ma uuid;
  loc2 uuid; i1 uuid; i2 uuid; i3 uuid; cid2 uuid := gen_random_uuid();
  r104 uuid; r105 uuid; ids uuid[];
  r102 uuid; r103 uuid; j1 uuid; j2 uuid; j3 uuid; j4 uuid; j5 uuid; st record;
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; hk uuid; rt uuid; r101 uuid; r_b uuid;
  role_r uuid; role_v uuid; mr uuid; mv uuid;
  n int; ok boolean; npass int := 0; s text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_r text := json_build_object('sub', ur, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  cid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hko-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ur, uv, ub, ua]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HKO Org A', 'hko-a-' || sfx, '{hotel}', 'Inn A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('HKO Org B', 'hko-b-' || sfx, '{hotel}', 'Inn B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o, unnest(array['housekeeping', 'maintenance']) k on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Housekeeping', 'housekeeping') returning id into hk;
  insert into public.locations (organisation_id, name) values (org_a, 'Inn A Annexe') returning id into loc2;
  insert into public.roles (organisation_id, key, name) values (org_a, 'front_desk_' || sfx, 'Front desk')
  returning id into role_r;
  insert into public.roles (organisation_id, key, name) values (org_a, 'viewer_' || sfx, 'Room viewer')
  returning id into role_v;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, role_r, 'housekeeping.view'), (org_a, role_v, 'housekeeping.view');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ur, role_r) returning id into mr;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uv, role_v) returning id into mv;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ua, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  returning id into ma;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mr, loc), (org_a, mv, loc);
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, ma, loc, hk);

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  rt := public.hk_save_room_type(org_a, null, loc, 'Double', null, null, 30);
  r101 := public.hk_save_room(org_a, null, loc, rt, '101', 'First', 'East', hk);
  r102 := public.hk_save_room(org_a, null, loc, rt, '102', 'First', 'East', hk);
  r103 := public.hk_save_room(org_a, null, loc, rt, '103', 'First', 'East', hk);
  r104 := public.hk_save_room(org_a, null, loc, rt, '104', 'First', 'East', hk);
  r105 := public.hk_save_room(org_a, null, loc, rt, '105', 'First', 'East', hk);
  reset role;

  -- O1 The two keys exist in the Housekeeping module and the templates hold them as agreed
  select count(*) into n from public.permissions
  where module_key = 'housekeeping' and key in ('housekeeping.occupancy', 'housekeeping.lost_dispose');
  if n <> 2 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O1 permissions (%)', n; end if;
  select string_agg(t.key || ':' || p.k, ',') into s
  from public.role_templates t
  cross join (values ('housekeeping.occupancy'), ('housekeeping.lost_dispose')) p(k)
  where (exists (select 1 from public.role_template_permissions x where x.role_key = t.key and x.permission_key = p.k))
     <> (case p.k
           when 'housekeeping.occupancy' then t.key in ('owner', 'admin', 'general_manager', 'manager', 'duty_manager')
           else t.key in ('owner', 'admin', 'general_manager') end
         or exists (select 1 from public.role_template_permissions x
                    where x.role_key = t.key and x.permission_key = 'housekeeping.manage'));
  if s is not null then raise exception 'HOUSEKEEPING OPS TEST FAILED: O1 template grants wrong: %', s; end if;
  if exists (select 1 from public.role_template_permissions
             where role_key = 'team_member' and permission_key in ('housekeeping.occupancy', 'housekeeping.lost_dispose')) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O1 team members hold a new key';
  end if;
  npass := npass + 1;

  -- O2 A custom role with view + occupancy sets occupancy (occupancy_by_view off); view alone cannot
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, role_r, 'housekeeping.occupancy');
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  perform public.hk_set_occupancy(org_a, r101, 'arriving');
  reset role;
  if (select occupancy from public.hk_room_status where room_id = r101) <> 'arriving' then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O2 occupancy holder could not set arriving';
  end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_occupancy(org_a, r101, 'occupied');
  exception when insufficient_privilege then ok := sqlerrm = 'You cannot change who is in this room.'; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O2 view-only changed occupancy'; end if;
  npass := npass + 1;

  -- O3 Existing businesses' system roles were backfilled; another business cannot use them on org A
  select count(*) into n from public.roles r
  where r.organisation_id = org_a and r.is_system and r.key in ('owner', 'admin', 'general_manager')
    and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'housekeeping.lost_dispose')
    and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'housekeeping.occupancy');
  if n <> 3 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O3 system roles hold % of 3', n; end if;
  if exists (select 1 from public.roles r
             join public.role_template_permissions rtp on rtp.role_key = r.key
             where r.is_system and rtp.permission_key in ('housekeeping.occupancy', 'housekeeping.lost_dispose')
               and not exists (select 1 from public.role_permissions rp
                               where rp.role_id = r.id and rp.permission_key = rtp.permission_key)) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O3 a system role is missing a template key';
  end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_occupancy(org_a, r101, 'occupied');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O3 another business changed occupancy'; end if;
  npass := npass + 1;

-- O4 A room attendant reports a fault: one Maintenance job, the room out of order and linked
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  j1 := public.hk_report_fault(org_a, r101, ' Shower leaking ', 'Drips all night', 'high', true, cid);
  reset role;
  select * into st from public.mt_jobs where id = j1;
  if st.id is null or st.source_type <> 'housekeeping' or st.source_id <> r101 or st.location_id <> loc
     or st.title <> 'Room 101: Shower leaking' or st.priority <> 'high' or st.details <> 'Drips all night'
     or st.kind <> 'fault' or st.status <> 'reported' or st.reported_by <> ua then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O4 job row wrong';
  end if;
  select * into st from public.hk_room_status where room_id = r101;
  if st.service <> 'out_of_order' or st.service_job_id is distinct from j1 or st.service_since is null then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O4 room not out of order and linked';
  end if;
  select count(*) into n from public.hk_room_events
  where room_id = r101 and mt_job_id = j1 and kind in ('fault_reported', 'service');
  if n <> 2 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O4 events with the job (%)', n; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  j2 := public.hk_report_fault(org_a, r101, 'Shower leaking', null, 'high', true, cid);
  reset role;
  select count(*) into n from public.mt_jobs where organisation_id = org_a and source_id = r101;
  if j2 is distinct from j1 or n <> 1 then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O4 a retry made another job';
  end if;
  npass := npass + 1;

  -- O5 Maintenance switched off: a plain refusal
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'maintenance';
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_report_fault(org_a, r102, 'Lamp broken', null, 'normal', false, null);
  exception when sqlstate 'P0001' then ok := sqlerrm = 'Maintenance is not switched on for this business.'; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O5 fault accepted with Maintenance off'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'maintenance');
  npass := npass + 1;

  -- O6 Nobody inserts a housekeeping job directly; view-only members and other businesses cannot
  -- report faults
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.mt_jobs (organisation_id, location_id, title, source_type, source_id)
    values (org_a, loc, 'Sneaky job', 'housekeeping', r102);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O6 direct housekeeping job insert'; end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_report_fault(org_a, r102, 'Lamp broken', null, 'normal', false, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O6 view-only reported a fault'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_report_fault(org_a, r102, 'Lamp broken', null, 'normal', false, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O6 another business reported a fault'; end if;
  npass := npass + 1;

  -- O7 A second fault on a room already out of order: the room stays with the first job, and
  -- fixing the second job does not bring the room back
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  j2 := public.hk_report_fault(org_a, r101, 'Window will not close', null, 'normal', true, null);
  reset role;
  if j2 is null or j2 = j1 or (select service_job_id from public.hk_room_status where room_id = r101) <> j1 then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O7 second fault relinked the room';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.mt_set_job_status(j2, 'fixed', 'Hinge tightened');
  reset role;
  if (select service from public.hk_room_status where room_id = r101) <> 'out_of_order' then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O7 fixing the second job brought the room back';
  end if;
  npass := npass + 1;

  -- O8 Fixing the linked job brings the room back, dirty; a room a manager already put back is
  -- left as it is
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.mt_set_job_status(j1, 'fixed', 'Washer replaced');
  reset role;
  select * into st from public.hk_room_status where room_id = r101;
  if st.service <> 'in_service' or st.cleanliness <> 'dirty' or st.service_job_id is not null
     or st.service_since is not null then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O8 room not back in service after the repair';
  end if;
  if not exists (select 1 from public.hk_room_events where room_id = r101 and kind = 'service'
                 and to_value = 'in_service' and mt_job_id = j1) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O8 no service event for the repair';
  end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  j3 := public.hk_report_fault(org_a, r102, 'Kettle broken', null, 'low', true, null);
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.hk_set_service(org_a, r102, 'in_service', null);
  reset role;
  if (select service_job_id from public.hk_room_status where room_id = r102) is not null then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O8 back in service by hand kept the job link';
  end if;
  update public.hk_room_status set cleanliness = 'clean' where room_id = r102;
  select count(*) into n from public.hk_room_events where room_id = r102;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.mt_set_job_status(j3, 'fixed', 'New kettle');
  reset role;
  if (select cleanliness from public.hk_room_status where room_id = r102) <> 'clean'
     or (select count(*) from public.hk_room_events where room_id = r102) <> n then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O8 repair changed a room already back in service';
  end if;
  npass := npass + 1;

  -- O9 A cancelled job leaves the room as it is; a fault without "out of order" leaves the room
  -- in service
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  j4 := public.hk_report_fault(org_a, r103, 'Carpet stain', null, 'low', true, null);
  j5 := public.hk_report_fault(org_a, r102, 'Loose tile', null, 'low', false, null);
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.mt_set_job_status(j4, 'cancelled', 'Not a repair');
  reset role;
  select * into st from public.hk_room_status where room_id = r103;
  if st.service <> 'out_of_order' or st.service_job_id is distinct from j4 then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O9 cancelling changed the room';
  end if;
  select * into st from public.hk_room_status where room_id = r102;
  if st.service <> 'in_service' or st.service_job_id is not null
     or not exists (select 1 from public.hk_room_events where room_id = r102 and kind = 'fault_reported'
                    and mt_job_id = j5) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O9 fault without out of order';
  end if;
  npass := npass + 1;

  -- O10 A room attendant logs a found item: held, kept until the London date found + the
  -- property's keeping period; a retry returns the same item; not at a property they cannot reach
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.hk_save_settings(org_a, loc, true, false, '15:00'::time, 30);
  reset role;
  if (select lost_keep_days from public.hk_settings where location_id = loc) <> 30 then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O10 keeping period not saved';
  end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  -- 23:30 UTC on 30/06 is 00:30 on 01/07 in London (summer time)
  i1 := public.hk_log_lost_item(org_a, loc, r101, ' Black umbrella ', 'other', 'Back office shelf 2',
                                '2026-06-30 23:30:00+00', cid2);
  i2 := public.hk_log_lost_item(org_a, loc, r101, 'Black umbrella', 'other', null, '2026-06-30 23:30:00+00', cid2);
  reset role;
  select * into st from public.hk_lost_items where id = i1;
  if st.status <> 'held' or st.dispose_after <> date '2026-07-31' or st.description <> 'Black umbrella'
     or st.room_id <> r101 or st.location_id <> loc or st.found_by <> ua or st.storage_location <> 'Back office shelf 2' then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O10 item row wrong (%, %)', st.status, st.dispose_after;
  end if;
  if i2 is distinct from i1 or (select count(*) from public.hk_lost_items where organisation_id = org_a) <> 1 then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O10 a retry logged another item';
  end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_log_lost_item(org_a, loc2, null, 'Phone charger', 'electronics', null, now(), null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O10 logged at a property out of reach'; end if;
  npass := npass + 1;

  -- O11 Disposal needs a reason and housekeeping.lost_dispose; closed is final; the other
  -- outcomes need housekeeping.manage
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_lost_status(org_a, i1, 'disposed', null);
  exception when sqlstate 'P0001' then ok := sqlerrm = 'Give a reason for disposing of this item.'; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O11 disposed without a reason'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_lost_status(org_a, i1, 'disposed', 'Kept past the date');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O11 disposed without the permission'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_lost_status(org_a, i1, 'returned', 'Guest collected');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O11 returned without manage'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.hk_set_lost_status(org_a, i1, 'disposed', 'Kept past the date');
  reset role;
  select * into st from public.hk_lost_items where id = i1;
  if st.status <> 'disposed' or st.closed_at is null or st.closed_by <> uo or st.close_note <> 'Kept past the date' then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O11 disposal not recorded';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_lost_status(org_a, i1, 'held', null);
  exception when sqlstate 'P0001' then ok := sqlerrm = 'This item is closed.'; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O11 a closed item reopened'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  i2 := public.hk_log_lost_item(org_a, loc, null, 'Gold ring', 'jewellery', 'Safe', now(), null);
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.hk_set_lost_status(org_a, i2, 'claimed', null);
  reset role;
  if (select status from public.hk_lost_items where id = i2) <> 'claimed'
     or (select closed_at from public.hk_lost_items where id = i2) is not null then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O11 claimed is not open';
  end if;
  npass := npass + 1;

  -- O12 Owner details: managers set and read them; view-only members cannot read them; no grant
  -- on the private table
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.hk_set_lost_owner(org_a, i2, 'Jane Guest', '07700 900123');
  select count(*) into n from public.hk_lost_owner(org_a, i2) o
  where o.owner_name = 'Jane Guest' and o.owner_contact = '07700 900123';
  reset role;
  if n <> 1 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O12 manager cannot read owner details'; end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_lost_owner(org_a, i2);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O12 view-only read owner details'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_lost_owner(org_a, i2, 'Someone', null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O12 a cleaner set owner details'; end if;
  if has_table_privilege('authenticated', 'private.hk_lost_owners', 'select')
     or has_any_column_privilege('authenticated', 'private.hk_lost_owners', 'select') then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O12 owner table readable';
  end if;
  npass := npass + 1;

  -- O13 Owner details are deleted 90 days after the item closed; others are kept
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  i3 := public.hk_log_lost_item(org_a, loc, null, 'Blue scarf', 'clothing', null, now(), null);
  reset role;
  insert into private.hk_lost_owners (item_id, organisation_id, owner_name) values (i1, org_a, 'Old owner'), (i3, org_a, 'Recent owner');
  update public.hk_lost_items set closed_at = now() - interval '91 days', status = 'returned' where id = i1;
  update public.hk_lost_items set closed_at = now() - interval '10 days', status = 'returned' where id = i3;
  perform private.hk_lost_owner_purge();
  if exists (select 1 from private.hk_lost_owners where item_id = i1)
     or not exists (select 1 from private.hk_lost_owners where item_id = i3)
     or not exists (select 1 from private.hk_lost_owners where item_id = i2) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O13 purge removed the wrong owner details';
  end if;
  if not exists (select 1 from cron.job where jobname = 'hk-lost-owner-purge' and schedule = '29 4 * * *') then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O13 purge job not scheduled';
  end if;
  npass := npass + 1;

  -- O14 Items are readable by housekeeping users at the property, not by other businesses or
  -- anonymous visitors; nobody writes the table directly
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  select count(*) into n from public.hk_lost_items where organisation_id = org_a;
  reset role;
  if n <> 3 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O14 view-only sees % of 3 items', n; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.hk_lost_items where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O14 another business sees items'; end if;
  if has_table_privilege('anon', 'public.hk_lost_items', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.hk_lost_items', 'insert')
     or has_table_privilege('authenticated', 'public.hk_lost_items', 'update')
     or has_table_privilege('authenticated', 'public.hk_lost_items', 'delete')
     or has_any_column_privilege('authenticated', 'public.hk_lost_items', 'insert')
     or has_any_column_privilege('authenticated', 'public.hk_lost_items', 'update') then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O14 direct access to the items table';
  end if;
  npass := npass + 1;

  -- O15 Not ready by check-in (15:00 London, summer): arriving rooms that are not ready, only once
  -- check-in time has passed; clean counts as ready only when inspection is not required
  update public.hk_room_status set occupancy = 'vacant', service = 'in_service', service_job_id = null
  where room_id in (r101, r102, r103);
  update public.hk_room_status set occupancy = 'arriving', cleanliness = 'dirty' where room_id = r104;
  update public.hk_room_status set occupancy = 'arriving', cleanliness = 'clean' where room_id = r105;
  update public.hk_room_status set occupancy = 'arriving', cleanliness = 'inspected' where room_id = r101;
  update public.hk_room_status set occupancy = 'arriving', cleanliness = 'dirty', service = 'out_of_order'
  where room_id = r102;
  update public.hk_settings set inspection_required = true, check_in_time = '15:00' where location_id = loc;
  select coalesce(array_agg(x), '{}') into ids from private.hk_not_ready_rooms(org_a, '2026-06-01 14:30+01') x;
  if cardinality(ids) <> 0 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O15 listed before check-in'; end if;
  select coalesce(array_agg(x), '{}') into ids from private.hk_not_ready_rooms(org_a, '2026-06-01 15:01+01') x;
  if not (ids @> array[r104, r105] and ids <@ array[r104, r105]) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O15 wrong rooms after check-in (inspection on)';
  end if;
  update public.hk_settings set inspection_required = false where location_id = loc;
  select coalesce(array_agg(x), '{}') into ids from private.hk_not_ready_rooms(org_a, '2026-06-01 15:01+01') x;
  if ids <> array[r104] then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O15 wrong rooms after check-in (inspection off)';
  end if;
  npass := npass + 1;

  -- O16 The same rule in winter: 15:01 UTC on 01/12 is 15:01 in London; 14:59 is not yet
  select coalesce(array_agg(x), '{}') into ids from private.hk_not_ready_rooms(org_a, '2026-12-01 14:59+00') x;
  if cardinality(ids) <> 0 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O16 listed before check-in'; end if;
  select coalesce(array_agg(x), '{}') into ids from private.hk_not_ready_rooms(org_a, '2026-12-01 15:01+00') x;
  if ids <> array[r104] then raise exception 'HOUSEKEEPING OPS TEST FAILED: O16 winter rooms wrong'; end if;
  -- 15:30 UTC in summer is 16:30 in London: listed; 13:30 UTC (14:30 London) is not
  select coalesce(array_agg(x), '{}') into ids from private.hk_not_ready_rooms(org_a, '2026-06-01 13:30+00') x;
  if cardinality(ids) <> 0 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O16 summer time not used'; end if;
  npass := npass + 1;

  -- O17 Out of order for over a day (not under); lost property past its date for managers and
  -- disposal holders only
  update public.hk_room_status set service = 'out_of_order', service_since = now() - interval '25 hours'
  where room_id = r103;
  update public.hk_room_status set service = 'out_of_order', service_since = now() - interval '23 hours'
  where room_id = r102;
  update public.hk_lost_items set status = 'held', closed_at = null, closed_by = null, close_note = null,
    dispose_after = private.org_today(org_a) - 1 where id = i3;
  update public.hk_lost_items set dispose_after = private.org_today(org_a) + 5 where id = i2;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select coalesce(array_agg(a.ref_id), '{}') into ids
  from private.action_items_for(org_a, array['room_out_of_order']) a;
  reset role;
  if ids <> array[r103] then raise exception 'HOUSEKEEPING OPS TEST FAILED: O17 out-of-order rooms wrong'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select coalesce(array_agg(a.ref_id), '{}') into ids
  from private.action_items_for(org_a, array['lost_item_due']) a
  where a.link = '/housekeeping/lost/' || a.ref_id and a.severity = 3;
  reset role;
  if ids <> array[i3] then raise exception 'HOUSEKEEPING OPS TEST FAILED: O17 lost items wrong for a manager'; end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['lost_item_due', 'room_out_of_order']) a;
  reset role;
  if n <> 0 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O17 view-only sees % manager items', n; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, role_v, 'housekeeping.lost_dispose');
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['lost_item_due']) a;
  reset role;
  if n <> 1 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O17 disposal holder sees % lost items', n; end if;
  -- Not ready by check-in reaches inspectors and managers through the Action Centre (check-in at
  -- midnight, so it holds at any hour the suite runs)
  update public.hk_settings set check_in_time = '00:00' where location_id = loc;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['room_not_ready']) a
  where a.link = '/housekeeping/rooms/' || a.ref_id and a.severity = 2;
  reset role;
  if n <> 1 then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O17 room_not_ready does not follow the rule';
  end if;
  npass := npass + 1;

  -- O18 With Housekeeping switched off none of the three appear
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'housekeeping';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['room_not_ready', 'room_out_of_order', 'lost_item_due']) a;
  reset role;
  if n <> 0 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O18 % items with the module off', n; end if;
  npass := npass + 1;

  raise exception 'HOUSEKEEPING OPS TESTS PASSED (%/18)', npass;
end;
$t$;
