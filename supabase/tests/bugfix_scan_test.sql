-- Taventra Hub · bug-scan fixes (04/12/2026): withdrawn invitations stay withdrawn,
-- checklists can't be started for past days, and a QR clock-in with no location
-- is never approved automatically where the property has a location set.
-- Self-rolling-back. success → "BUGFIX SCAN TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; loc uuid; ms uuid; mt uuid; r_team uuid; inv uuid; tpl uuid; ver uuid;
  sh uuid; sh2 uuid; en uuid; en2 uuid; today date; n int; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'bs-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('BS Org', 'bs-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['daily_operations','staff','rota','time_attendance']) with ordinality m(m, i)
  order by i on conflict do nothing;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc), (org_a, mt, loc);
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  today := private.org_today(org_a);

  -- B1 A withdrawn invitation can't be reinstated
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.invitations (organisation_id, email, role_id, token_hash)
  values (org_a, 'bs-inv-' || sfx || '@example.test', r_team, encode(sha256(convert_to('bs' || sfx, 'UTF8')), 'hex'))
  returning id into inv;
  update public.invitations set revoked_at = now() where id = inv;
  update public.invitations set revoked_at = null where id = inv;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 or (select revoked_at from public.invitations where id = inv) is null then
    raise exception 'BUGFIX SCAN TEST FAILED: B1 withdrawn invitation reinstated';
  end if;
  passed := passed + 1;

  -- B2 A checklist can be started for today, not for a past day
  set local role authenticated;
  select public.save_checklist_template(org_a, null, null, 'Opening', null, 'food_safety', 'daily',
    '{1,2,3,4,5,6,7}', '09:00', '[{"kind":"check","label":"Lights on"}]'::jsonb) into tpl;
  select current_version_id into ver from public.checklist_templates where id = tpl;
  ok := false;
  begin
    insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
    values (org_a, loc, tpl, ver, today - 3);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'BUGFIX SCAN TEST FAILED: B2 back-dated run accepted'; end if;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (org_a, loc, tpl, ver, today);
  reset role;
  passed := passed + 1;

  -- B3 With a property location set, a QR entry with no measured distance is
  --    left for a manager; the same entry with distances is approved automatically
  insert into public.clock_settings (location_id, organisation_id, method, latitude, longitude, auto_approve, auto_approve_minutes)
  values (loc, org_a, 'qr', 51.5, -0.12, true, 5);
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, ms, now() - interval '8 hours', now(), 30, 'published') returning id into sh;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, mt, now() - interval '8 hours', now(), 30, 'published') returning id into sh2;
  update public.shifts set status = 'published' where organisation_id = org_a and status = 'draft';
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method)
  values (org_a, loc, ms, sh, now() - interval '8 hours', 'qr') returning id into en;
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method, in_distance_m)
  values (org_a, loc, mt, sh2, now() - interval '8 hours', 'qr', 10) returning id into en2;
  insert into public.time_breaks (organisation_id, entry_id, started_at, ended_at)
  values (org_a, en, now() - interval '4 hours', now() - interval '3 hours 30 minutes'),
         (org_a, en2, now() - interval '4 hours', now() - interval '3 hours 30 minutes');
  perform set_config('fbhub.clocking', 'on', true);
  update public.time_entries set clock_out_at = now(), status = 'completed' where id = en;
  update public.time_entries set clock_out_at = now(), out_distance_m = 12, status = 'completed' where id = en2;
  perform set_config('fbhub.clocking', 'off', true);
  if exists (select 1 from public.time_entries where id = en and auto_approved) then
    raise exception 'BUGFIX SCAN TEST FAILED: B3 entry without a location approved automatically';
  end if;
  if not exists (select 1 from public.time_entries where id = en2 and auto_approved) then
    raise exception 'BUGFIX SCAN TEST FAILED: B3 control entry with distances not approved';
  end if;
  passed := passed + 1;

  raise exception 'BUGFIX SCAN TESTS PASSED (%/3)', passed;
end;
$t$;
