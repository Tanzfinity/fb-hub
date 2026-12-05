-- Taventra Hub · bug scan, second round (04/12/2026).
-- Self-rolling-back. success → "BUGFIX ROUND 2 TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_z uuid; loc_a uuid; role_tm uuid; role_z uuid; mz uuid;
  task1 uuid; doc uuid; v1 uuid; v2 uuid; inv1 uuid; d timestamptz; n int; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated')::text;
  c_z text := json_build_object('sub', uz, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'r2-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uz]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('R2 Org', 'r2-' || sfx, '{restaurant}', 'Site A');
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  set local role authenticated;
  select id into loc_a from public.locations where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_z, true);
  select id into org_z from public.create_organisation('R2 Other', 'r2z-' || sfx, '{restaurant}', 'Site Z');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_z, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_z, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_z
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_z, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, k from unnest(array['tasks', 'sop_library', 'handovers']) k on conflict do nothing;
  select id into role_tm from public.roles where organisation_id = org_a and key = 'team_member';
  select id into role_z from public.roles where organisation_id = org_z and key = 'team_member';
  select id into mz from public.memberships where organisation_id = org_z and user_id = uz;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;

  -- R1 Action Centre state can't be written directly, only through set_action_item()
  insert into public.tasks (organisation_id, location_id, title, assignee_id, due_at)
  values (org_a, loc_a, 'Overdue task', uo, now() - interval '2 hours') returning id into task1;
  ok := false;
  begin insert into public.action_item_states (organisation_id, kind, ref_id, title, owner_id)
        values (org_a, 'task_overdue', gen_random_uuid(), 'Fake', uo);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R1 direct write allowed'; end if;
  perform public.set_action_item(org_a, 'task_overdue', task1, 'take');
  select count(*) into n from public.action_item_states where ref_id = task1 and owner_id = uo;
  if n <> 1 then reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R1 set_action_item failed'; end if;
  passed := passed + 1;

  -- R2 Recurring task: one next occurrence, in the future, same London clock time; no duplicate on reopen
  update public.tasks set recurrence = 'daily', due_at = '2026-03-27 09:00:00+00' where id = task1; -- 09:00 GMT
  update public.tasks set status = 'done' where id = task1;
  update public.tasks set status = 'open' where id = task1;
  update public.tasks set status = 'done' where id = task1;
  select count(*), min(due_at) into n, d from public.tasks where source_type = 'recurrence' and source_id = task1;
  if n <> 1 then reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R2 % next tasks', n; end if;
  if d <= now() or (d at time zone 'Europe/London')::time <> time '09:00' then
    reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R2 next due %', d;
  end if;
  passed := passed + 1;

  -- R3 Re-inviting: a failed new invitation leaves the open one working
  select public.create_invitation(org_a, 'guest-' || sfx || '@example.test', role_tm, null, md5('a' || sfx) || md5('b' || sfx)) into inv1;
  ok := false;
  begin perform public.create_invitation(org_a, 'guest-' || sfx || '@example.test', role_z, null, md5('c' || sfx) || md5('d' || sfx));
  exception when others then ok := true; end;
  if not ok or not exists (select 1 from public.invitations where id = inv1 and revoked_at is null) then
    reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R3 open invitation lost';
  end if;
  perform public.create_invitation(org_a, 'guest-' || sfx || '@example.test', role_tm, null, md5('e' || sfx) || md5('f' || sfx));
  select count(*) into n from public.invitations
  where organisation_id = org_a and email = ('guest-' || sfx || '@example.test')::extensions.citext and revoked_at is null;
  if n <> 1 or exists (select 1 from public.invitations where id = inv1 and revoked_at is null) then
    reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R3 re-invite (%)', n;
  end if;
  passed := passed + 1;

  -- R4 A handover with a bad item saves nothing
  ok := false;
  begin perform public.create_handover(org_a, loc_a, null, 'Evening', 'Notes',
          '[{"kind":"note","severity":"normal","body":"Fine"},{"kind":"bogus","severity":"normal","body":"Bad"}]'::jsonb);
  exception when check_violation then ok := true; end;
  select count(*) into n from public.handovers where organisation_id = org_a;
  if not ok or n <> 0 then reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R4 partial handover (%)', n; end if;
  perform public.create_handover(org_a, loc_a, null, 'Evening', null,
          '[{"kind":"note","severity":"normal","body":"Fine"}]'::jsonb);
  select count(*) into n from public.handover_items where organisation_id = org_a;
  if n <> 1 then reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R4 handover not saved'; end if;
  passed := passed + 1;

  -- R5 A draft's new title waits for approval
  insert into public.sop_documents (organisation_id, title) values (org_a, 'Handwashing') returning id into doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body)
  values (org_a, doc, 1, 'Wash hands for 20 seconds with soap and warm water.') returning id into v1;
  perform public.sop_transition(v1, 'submit');
  perform public.sop_transition(v1, 'approve');
  insert into public.sop_versions (organisation_id, document_id, version_no, body)
  values (org_a, doc, 2, 'Wash hands for 30 seconds with soap and warm water.') returning id into v2;
  update public.sop_versions set draft_title = 'Handwashing (kitchen)' where id = v2;
  if (select title from public.sop_documents where id = doc) <> 'Handwashing' then
    reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R5 live title changed early';
  end if;
  perform public.sop_transition(v2, 'submit');
  perform public.sop_transition(v2, 'approve');
  if (select title from public.sop_documents where id = doc) <> 'Handwashing (kitchen)' then
    reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R5 title not applied on approval';
  end if;
  passed := passed + 1;

  -- R6 membership_org() no longer reveals another business's membership
  if private.membership_org(mz) is not null then
    reset role; raise exception 'BUGFIX ROUND 2 TEST FAILED: R6 cross-business lookup';
  end if;
  reset role;
  passed := passed + 1;

  -- R7 Signed-out visitors can't call internal helpers
  if has_function_privilege('anon', 'private.hr_can(uuid, text)', 'execute')
     or has_function_privilege('anon', 'private.membership_org(uuid)', 'execute')
     or has_function_privilege('anon', 'public.fs_cleaning_schedule(uuid, date, date)', 'execute') then
    raise exception 'BUGFIX ROUND 2 TEST FAILED: R7 anon can execute helpers';
  end if;
  passed := passed + 1;

  raise exception 'BUGFIX ROUND 2 TESTS PASSED (%/7)', passed;
end;
$t$;
