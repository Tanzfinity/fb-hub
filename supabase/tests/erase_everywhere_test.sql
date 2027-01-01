-- Erasing somebody (private.purge_deleted_members, ten years after they were deleted) must not stop at a
-- record they once had a hand in, and must change nothing else in that record. Rolls itself back.
begin;
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); u uuid; org uuid; loc uuid; v_role uuid; m uuid; mo uuid; uc uuid := gen_random_uuid(); i uuid; sh uuid; tpl uuid; ver uuid; plan uuid;
  c record; b jsonb; a jsonb; q text; npass int := 0; ntotal int := 0; fails text[] := '{}';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (uo, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'er-o-' || sfx || '@example.test', now(), now(), now());
  insert into public.access_grants (email) values ('er-o-' || sfx || '@example.test');
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select id into org from public.create_organisation('Erase Test ' || sfx, 'er-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', '', true);
  select id into loc from public.locations where organisation_id = org;
  select id into v_role from public.roles where organisation_id = org and key = 'team_member';
  -- A colleague of then, who works nowhere now.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (uc, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'er-c-' || sfx || '@example.test', now(), now(), now());
  insert into public.memberships (organisation_id, user_id, role_id, status) values (org, uc, v_role, 'suspended') returning id into mo;
  insert into public.checklist_templates (id, organisation_id, name) values (gen_random_uuid(), org, 'Opening') returning id into tpl;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org, tpl, 1) returning id into ver;
  insert into public.fs_haccp_plans (organisation_id, location_id, nation) values (org, loc, 'england') returning id into plan;
  insert into public.rota_week_locks (organisation_id, location_id, week_start) values (org, loc, '2026-10-05');

  -- The state every record is in was reached years ago: written as it is kept, without the checks of the day.
  for c in select * from (values
    ('a shift in a locked week', 'public.shifts', $s$insert into public.shifts (id, organisation_id, location_id, membership_id, created_by, starts_at, ends_at, status) values (%1$L, %2$L, %3$L, %4$L, %5$L, '2026-10-06 09:00+01', '2026-10-06 17:00+01', 'published')$s$, '{membership_id,created_by}'::text[]),
    ('a colleague''s shift, who works elsewhere now', 'public.shifts', $s$insert into public.shifts (id, organisation_id, location_id, membership_id, created_by, starts_at, ends_at, status) values (%1$L, %2$L, %3$L, %6$L, %5$L, '2026-11-10 09:00+00', '2026-11-10 17:00+00', 'published')$s$, '{created_by}'),
    ('approved hours of a colleague', 'public.time_entries', $s$insert into public.time_entries (id, organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, approved_by, approved_at, edited_by) values (%1$L, %2$L, %3$L, %6$L, '2026-10-06 09:00+01', '2026-10-06 17:00+01', 'kiosk', 'approved', %5$L, now(), %5$L)$s$, '{approved_by,edited_by}'),
    ('an open shift given to a colleague', 'public.shift_claims', $s$insert into public.shift_claims (id, organisation_id, shift_id, membership_id, status, decided_by, decided_at) values (%1$L, %2$L, %7$L, %6$L, 'approved', %5$L, '2026-01-01')$s$, '{decided_by}'),
    ('a swap of colleagues', 'public.shift_swaps', $s$insert into public.shift_swaps (id, organisation_id, shift_id, from_membership_id, taker_membership_id, status, decided_by, decided_at) values (%1$L, %2$L, %7$L, %6$L, %6$L, 'approved', %5$L, '2026-01-01')$s$, '{decided_by}'),
    ('a completed checklist', 'public.checklist_runs', $s$insert into public.checklist_runs (id, organisation_id, location_id, template_id, version_id, run_date, status, started_by, completed_by, completed_at) values (%1$L, %2$L, %3$L, %8$L, %9$L, '2026-01-01', 'completed', %5$L, %5$L, now())$s$, '{started_by,completed_by}'),
    ('a resolved corrective action', 'public.corrective_actions', $s$insert into public.corrective_actions (id, organisation_id, title, status, resolution, created_by, resolved_by, resolved_at, source_type) values (%1$L, %2$L, 'Fridge', 'resolved', 'Done', %5$L, %5$L, now(), 'manual')$s$, '{created_by,resolved_by}'),
    ('a handover that was read', 'public.handovers', $s$insert into public.handovers (id, organisation_id, location_id, shift_label, author_id, acknowledged_by, acknowledged_at) values (%1$L, %2$L, %3$L, 'Late', %5$L, %5$L, now())$s$, '{author_id,acknowledged_by}'),
    ('a handover nobody has read', 'public.handovers', $s$insert into public.handovers (id, organisation_id, location_id, shift_label, author_id) values (%1$L, %2$L, %3$L, 'Late', %5$L)$s$, '{author_id}'),
    ('a briefing', 'public.briefings', $s$insert into public.briefings (id, organisation_id, location_id, briefing_date, title, body, published_by) values (%1$L, %2$L, %3$L, '2026-01-01', 'Today', 'Words', %5$L)$s$, '{published_by}'),
    ('an old briefing', 'public.briefings', $s$insert into public.briefings (id, organisation_id, location_id, briefing_date, title, body, published_by, archived_at) values (%1$L, %2$L, %3$L, '2026-01-02', 'Today', 'Words', %5$L, now())$s$, '{published_by}'),
    ('an open task', 'public.tasks', $s$insert into public.tasks (id, organisation_id, title, assignee_id, created_by) values (%1$L, %2$L, 'A task', %5$L, %5$L)$s$, '{assignee_id,created_by}'),
    ('a done task', 'public.tasks', $s$insert into public.tasks (id, organisation_id, title, status, assignee_id, completed_by, completed_at) values (%1$L, %2$L, 'A task', 'done', %10$L, %5$L, now())$s$, '{completed_by}'),
    ('an issue', 'public.incident_reports', $s$insert into public.incident_reports (id, organisation_id, location_id, kind, title, severity, assigned_to, reported_by) values (%1$L, %2$L, %3$L, 'other', 'Broken', 'low', %5$L, %5$L)$s$, '{assigned_to,reported_by}'),
    ('a published food safety plan', 'public.fs_haccp_versions', $s$insert into public.fs_haccp_versions (id, organisation_id, location_id, plan_id, version_no, status, published_at, review_due_on, created_by, published_by) values (%1$L, %2$L, %3$L, %11$L, 1, 'published', now(), '2027-01-01', %5$L, %5$L)$s$, '{created_by,published_by}'),
    ('the log of a consultation form', 'private.spa_access_log', $s$insert into private.spa_access_log (organisation_id, action, appointment_id, actor_id) values (%2$L, 'opened', %1$L, %5$L)$s$, '{actor_id}'),
    ('a decided leave request', 'public.leave_request_events', $s$insert into public.leave_request_events (id, organisation_id, membership_id, request_kind, request_id, event, actor_membership_id) values (%1$L, %2$L, %6$L, 'leave', gen_random_uuid(), 'approved', %4$L)$s$, '{actor_membership_id}')
  ) y(name, tab, ins, keys) loop
    ntotal := ntotal + 1; u := gen_random_uuid(); i := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'er-' || ntotal || '-' || sfx || '@example.test', now(), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id) values (org, u, v_role) returning id into m;
    if sh is null then insert into public.shifts (organisation_id, location_id, starts_at, ends_at) values (org, loc, '2026-12-01 09:00+00', '2026-12-01 17:00+00') returning id into sh; end if;
    execute format('alter table %s disable trigger user', c.tab);
    execute format(c.ins, i, org, loc, m, u, mo, sh, tpl, ver, uc, plan);
    execute format('alter table %s enable trigger user', c.tab);
    execute format('select to_jsonb(x) from %s x where x.%s = $1', c.tab, case when c.tab like '%spa_access_log' then 'appointment_id' else 'id' end) into b using i;
    -- As long as the person is here the record is as closed as ever: nobody takes their name out of it.
    begin
      update public.memberships set status = 'suspended', deleted_at = now() where id = m;
      insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, properties, retain_until) values (org, m, u, 'Er', '{}', current_date - 1);
      perform private.purge_deleted_members();
      q := null;
    exception when others then q := sqlerrm; end;
    execute format('select to_jsonb(x) from %s x where x.%s = $1', c.tab, case when c.tab like '%spa_access_log' then 'appointment_id' else 'id' end) into a using i;
    if q is null and (a - c.keys - 'updated_at' - 'changed_since_publish') = (b - c.keys - 'updated_at' - 'changed_since_publish')
       and not exists (select 1 from unnest(c.keys) k where a -> k <> 'null'
           -- their own shift stays for the reports of its year, under somebody without a name (reports_stay_test.sql)
           and not (c.tab = 'public.shifts' and k = 'membership_id' and a ->> k <> m::text
             and exists (select 1 from public.memberships n join public.profiles pr on pr.id = n.user_id where n.id = (a ->> k)::uuid and pr.full_name = 'Former colleague'))) and not exists (select 1 from auth.users where id = u) then npass := npass + 1;
    else fails := fails || (c.name || ': ' || coalesce(q, 'changed ' || (select string_agg(e.key, ',') from jsonb_each(a) e where b -> e.key is distinct from e.value))); end if;
  end loop;

  -- The gap is only for people who are gone: with the person still here the same change is refused.
  ntotal := ntotal + 1;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status) values (org, loc, mo, '2026-09-06 09:00+01', '2026-09-06 17:00+01', 'kiosk', 'completed') returning id into i;
  alter table public.time_entries disable trigger user;
  update public.time_entries set status = 'approved', approved_by = uo, approved_at = now() where id = i;
  alter table public.time_entries enable trigger user;
  alter table public.shifts disable trigger user;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at) values (org, loc, mo, '2026-10-07 09:00+01', '2026-10-07 17:00+01') returning id into sh;
  alter table public.shifts enable trigger user;
  q := '';
  begin update public.time_entries set approved_by = null where id = i; q := q || 'hours '; exception when sqlstate 'P0001' then null; end;
  begin update public.shifts set membership_id = null where id = sh; q := q || 'shift '; exception when sqlstate 'P0001' then null; end;
  if q = '' then npass := npass + 1; else fails := fails || ('open to the living: ' || q); end if;

  if cardinality(fails) > 0 then raise exception E'ERASE EVERYWHERE TESTS FAILED: %/%\n%', npass, ntotal, array_to_string(fails, E'\n'); end if;
  raise exception 'ERASE EVERYWHERE TESTS PASSED (%/%)', npass, ntotal;
end;
$t$;
rollback;
