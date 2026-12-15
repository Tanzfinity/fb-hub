-- Taventra Hub · Housekeeping v0 finish tests (15/12/2026): the occupancy and lost-property
-- disposal permissions (O1–O3); faults reported to Maintenance, out of order until the repair is
-- done (O4–O9).
-- Plan: docs/superpowers/plans/2026-12-15-housekeeping-v0-finish.md.
-- Self-rolling-back. success → "HOUSEKEEPING OPS TESTS PASSED (9/9)". Development database only.
do $t$
declare
  -- uo: owner; ur: front desk with a custom role (view + occupancy only); uv: custom role with
  -- view only; ua: room attendant (team member in Housekeeping); ub: owner of another business
  uo uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ma uuid;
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

  raise exception 'HOUSEKEEPING OPS TESTS PASSED (%/9)', npass;
end;
$t$;
