-- F&B Hub · Gaps G4: downloads of the rota, timesheets and payroll are audited.
-- Self-rolling-back. success → "EXPORT AUDIT TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; n int; ok boolean; v text; passed int := 0; rec record;
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ea-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('EA Org A', 'ea-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('EA Org B', 'ea-b-' || sfx, '{restaurant}', 'Site B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality m(m, i)
  order by i
  on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';

  -- E1 A manager's rota download is recorded with who, which week, format and rows
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  perform public.log_export(org_a, 'rota',
    jsonb_build_object('week', '2026-11-30', 'format', 'xlsx', 'rows', 42, 'location_id', loc));
  reset role;
  select count(*) into n from public.audit_logs
   where organisation_id = org_a and action = 'event' and entity_type = 'export' and actor_id = ua
     and entity_id = loc and changes = jsonb_build_object('kind', 'rota', 'week', '2026-11-30',
       'format', 'xlsx', 'rows', 42, 'location_id', loc);
  if n <> 1 then raise exception 'EXPORT AUDIT TEST FAILED: E1 rota download not recorded as expected'; end if;
  passed := passed + 1;

  -- E2 A team member cannot write download events
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'rota', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E2 team member logged a download'; end if;
  ok := false;
  begin perform public.log_export(org_a, 'timesheets', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E2 team member logged timesheets'; end if;
  reset role;
  passed := passed + 1;

  -- E3 Payroll downloads need pay.manage with MFA (aal2)
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'payroll', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E3 payroll logged without MFA'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.log_export(org_a, 'payroll', jsonb_build_object('from', '2026-11-01', 'to', '2026-11-30', 'rows', 3));
  perform public.log_export(org_a, 'timesheets', jsonb_build_object('week', '2026-11-30', 'rows', 7));
  reset role;
  select count(*) into n from public.audit_logs
   where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' in ('payroll', 'timesheets');
  if n <> 2 then raise exception 'EXPORT AUDIT TEST FAILED: E3 payroll/timesheets not recorded'; end if;
  passed := passed + 1;

  -- E4 Unknown keys, bad values and another business's property are dropped
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  perform public.log_export(org_a, 'rota', jsonb_build_object('week', 'not a date', 'format', 'exe',
    'rows', 'many', 'name', 'Sam Staff', 'pay', 1234, 'location_id', loc_b));
  reset role;
  select * into rec from public.audit_logs
   where organisation_id = org_a and entity_type = 'export' order by id desc limit 1;
  if rec.changes <> jsonb_build_object('kind', 'rota') or rec.entity_id is not null then
    raise exception 'EXPORT AUDIT TEST FAILED: E4 detail not cleaned: %', rec.changes;
  end if;
  passed := passed + 1;

  -- E5 Another business's manager cannot write events into this business; unknown kinds fail
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'rota', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E5 cross-tenant event written'; end if;
  ok := false;
  begin perform public.log_export(org_b, 'contacts', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E5 unknown kind accepted'; end if;
  reset role;
  passed := passed + 1;

  -- E6 Only audit viewers of the business read the events; anon cannot call the function
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.audit_logs where organisation_id = org_a and entity_type = 'export';
  if n <> 0 then raise exception 'EXPORT AUDIT TEST FAILED: E6 team member read download events'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select count(*) into n from public.audit_logs where organisation_id = org_a;
  if n <> 0 then raise exception 'EXPORT AUDIT TEST FAILED: E6 other business read events'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select count(*) into n from public.audit_logs where organisation_id = org_a and entity_type = 'export';
  if n <> 4 then raise exception 'EXPORT AUDIT TEST FAILED: E6 owner sees % events', n; end if;
  reset role;
  if has_function_privilege('anon', 'public.log_export(uuid, text, jsonb)', 'execute') then
    raise exception 'EXPORT AUDIT TEST FAILED: E6 anon can call log_export';
  end if;
  passed := passed + 1;

  -- Reports Part B (10/12/2026): PDF downloads and the new report kinds
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'reporting'), (org_a, 'allergens') on conflict do nothing;
  update public.organisation_modules set disabled_at = null
   where organisation_id = org_a and module_key in ('reporting', 'allergens');

  -- E7 A manager's operations summary as PDF is recorded with format "pdf"
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  perform public.log_export(org_a, 'operations', jsonb_build_object('from', '2026-11-01', 'to', '2026-11-30', 'format', 'pdf', 'rows', 12));
  reset role;
  select count(*) into n from public.audit_logs
   where organisation_id = org_a and entity_type = 'export'
     and changes ->> 'kind' = 'operations' and changes ->> 'format' = 'pdf' and (changes ->> 'rows')::int = 12;
  if n <> 1 then raise exception 'EXPORT AUDIT TEST FAILED: E7 operations PDF not recorded'; end if;
  passed := passed + 1;

  -- E8 operations needs reports.view; allergens needs the module switched on
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'operations', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E8 team member logged operations'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  perform public.log_export(org_a, 'allergens', jsonb_build_object('format', 'xlsx', 'rows', 4));
  reset role;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'allergens';
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'allergens', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E8 allergens logged with the module off'; end if;
  reset role;
  passed := passed + 1;

  -- E9 labour_cost needs pay.manage with MFA (aal2)
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'labour_cost', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E9 labour cost logged without MFA'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.log_export(org_a, 'labour_cost', jsonb_build_object('format', 'pdf', 'rows', 2));
  reset role;
  select count(*) into n from public.audit_logs
   where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'labour_cost';
  if n <> 1 then raise exception 'EXPORT AUDIT TEST FAILED: E9 labour cost not recorded'; end if;
  passed := passed + 1;

  -- E10 workforce: refused with none of the three rules, allowed with time.manage alone
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'workforce', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E10 team member logged workforce'; end if;
  reset role;
  insert into public.roles (organisation_id, key, name) values (org_a, 'time_only_' || sfx, 'Time only')
  returning id into rec;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, rec.id, 'time.manage');
  update public.memberships set role_id = rec.id where organisation_id = org_a and user_id = us;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.log_export(org_a, 'workforce', jsonb_build_object('format', 'csv', 'rows', 5));
  reset role;
  select count(*) into n from public.audit_logs
   where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'workforce';
  if n <> 1 then raise exception 'EXPORT AUDIT TEST FAILED: E10 workforce not recorded'; end if;
  passed := passed + 1;

  -- Reports stage 2 (10/12/2026): seven more report kinds
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['maintenance','audits','housekeeping','events','stock']) m
  on conflict do nothing;
  update public.organisation_modules set disabled_at = null
   where organisation_id = org_a and module_key in ('maintenance','audits','housekeeping','events','stock','rota');

  -- E11 An owner's downloads of each new report kind are recorded
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  perform public.log_export(org_a, k, jsonb_build_object('from', '2026-11-01', 'to', '2026-11-30', 'format', 'xlsx', 'rows', 1))
  from unnest(array['maintenance','audits','housekeeping','events','stock','leave','labour_budget']) k;
  reset role;
  select count(distinct changes ->> 'kind') into n from public.audit_logs
   where organisation_id = org_a and entity_type = 'export'
     and changes ->> 'kind' in ('maintenance','audits','housekeeping','events','stock','leave','labour_budget');
  if n <> 7 then raise exception 'EXPORT AUDIT TEST FAILED: E11 % of 7 new kinds recorded', n; end if;
  passed := passed + 1;

  -- E12 Someone with time.manage only cannot record any of the new kinds
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  foreach v in array array['maintenance','audits','housekeeping','events','stock','leave','labour_budget'] loop
    ok := false;
    begin perform public.log_export(org_a, v, '{}'::jsonb);
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E12 % logged without its permission', v; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- E13 A new kind is refused when its module is switched off
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'maintenance';
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'maintenance', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E13 maintenance logged with the module off'; end if;
  reset role;
  passed := passed + 1;

  -- E14 haccp (HACCP and suppliers report): an owner's download is recorded; time.manage alone is refused
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'food_safety') on conflict do nothing;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'food_safety';
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  perform public.log_export(org_a, 'haccp', jsonb_build_object('from', '2026-11-01', 'to', '2026-11-30', 'format', 'pdf'));
  reset role;
  select count(*) into n from public.audit_logs
   where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'haccp';
  if n <> 1 then raise exception 'EXPORT AUDIT TEST FAILED: E14 haccp download not recorded'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'haccp', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'EXPORT AUDIT TEST FAILED: E14 haccp logged with time.manage only'; end if;
  passed := passed + 1;

  raise exception 'EXPORT AUDIT TESTS PASSED (%/14)', passed;
end
$t$;
