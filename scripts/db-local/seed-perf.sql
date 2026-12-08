-- Taventra Hub · local performance seed. LOCAL DISPOSABLE DATABASE ONLY.
--
-- One fictional business ("Perf Seed Group") with 3 properties, 3 departments each, 60 people
-- and about a year of operational history at realistic volumes, for EXPLAIN ANALYZE of the
-- report, Action Centre and approvals functions. No real data: every name is generated and
-- every e-mail address uses the reserved .test domain. Never run this against a live project.
--
-- Bulk rows are inserted with session_replication_role = replica, so row triggers (audit
-- logs, notifications, business events, validation) do not run for the history; the
-- templates are created through the app's own function first. Idempotent: does nothing if
-- the business exists.
--
-- Volumes (per year): ~4,000 checklist runs and ~20,000 responses, ~17,500 temperature
-- readings, ~7,300 tasks, ~1,100 issues, ~1,000 corrective actions, ~3,300 handovers,
-- ~1,100 briefings with 11,000 acknowledgements, ~16,000 shifts and time entries, cleaning sign-offs
-- and deliveries.
--
-- After seeding, measure as the owner:
--   set role authenticated;
--   select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000b001","role":"authenticated"}', false);

\set ON_ERROR_STOP on

do $seed$
declare
  v_owner constant uuid := '00000000-0000-4000-8000-00000000b001';
  v_days constant int := 365;
  v_org uuid;
  v_locs uuid[];
  v_loc uuid;
  v_tpl uuid;
  v_i int;
begin
  if exists (select 1 from public.organisations where slug = 'perf-seed') then
    raise notice 'perf seed already present';
    return;
  end if;

  -- People: the owner and 60 staff (no passwords; reserved .test addresses)
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  select case when g = 0 then v_owner else ('00000000-0000-4000-8000-' || lpad(to_hex(47872 + g), 12, '0'))::uuid end,
         '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'perf-' || g || '@example.test', now(),
         jsonb_build_object('full_name', 'Perf Person ' || g), now(), now()
  from generate_series(0, 60) g
  on conflict (id) do nothing;
  insert into public.access_grants (email) select email from auth.users where email like 'perf-%@example.test'
  on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into v_org from public.create_organisation('Perf Seed Group', 'perf-seed', '{restaurant}', 'Perf Site 1');
  reset role;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select v_org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select v_org, key from public.modules where status = 'available' on conflict do nothing;

  insert into public.locations (organisation_id, name, created_by)
  select v_org, 'Perf Site ' || g, v_owner from generate_series(2, 3) g;
  select array_agg(id order by name) into v_locs from public.locations where organisation_id = v_org;

  insert into public.departments (organisation_id, location_id, name, kind)
  select v_org, l, k.name, k.kind
  from unnest(v_locs) l
  cross join (values ('Kitchen', 'kitchen'), ('Bar', 'bar'), ('Front of house', 'foh')) k(name, kind);

  -- Staff: people 1–3 general managers (one per site), 4–12 department managers, the rest team
  insert into public.memberships (organisation_id, user_id, role_id)
  select v_org, u.id, r.id
  from auth.users u
  join lateral (select substring(u.email from 'perf-([0-9]+)@')::int as n) x on true
  join public.roles r on r.organisation_id = v_org
   and r.key = case when x.n <= 3 then 'general_manager' when x.n <= 12 then 'department_manager' else 'team_member' end
  where u.email like 'perf-%@example.test' and x.n > 0;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select v_org, m.id, v_locs[1 + (x.n % 3)],
         case when x.n <= 3 then null
              else (select d.id from public.departments d where d.location_id = v_locs[1 + (x.n % 3)]
                    order by d.name offset (x.n / 3) % 3 limit 1) end
  from public.memberships m
  join auth.users u on u.id = m.user_id
  join lateral (select substring(u.email from 'perf-([0-9]+)@')::int as n) x on true
  where m.organisation_id = v_org and u.id <> v_owner;

  -- Checklist templates through the app (4 per site, one temperature item each)
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  set local role authenticated;
  foreach v_loc in array v_locs loop
    for v_i in 1..4 loop
      v_tpl := public.save_checklist_template(v_org, null, v_loc, 'Perf checklist ' || v_i, null,
        case when v_i <= 2 then 'opening' else 'closing' end, 'daily', '{1,2,3,4,5,6,7}',
        case when v_i <= 2 then time '11:00' else time '23:00' end,
        '[{"kind":"temperature","label":"Fridge","min":"0","max":"5","unit":"°C"},
          {"kind":"check","label":"Surfaces clean"},{"kind":"check","label":"Bins emptied"},
          {"kind":"check","label":"Floors"},{"kind":"number","label":"Covers"}]'::jsonb);
    end loop;
  end loop;
  reset role;

  -- History is back-dated; the business, sites and set-up existed before it
  set local session_replication_role = replica;
  update public.organisations set created_at = now() - make_interval(days => v_days + 10) where id = v_org;
  update public.locations set created_at = now() - make_interval(days => v_days + 10) where organisation_id = v_org;
  update public.checklist_templates set created_at = now() - make_interval(days => v_days + 5) where organisation_id = v_org;
  update public.memberships set created_at = now() - make_interval(days => v_days + 5),
         joined_at = now() - make_interval(days => v_days + 5), starts_on = current_date - v_days - 5
   where organisation_id = v_org;

  -- Checklist runs: every template, every day; 92 % completed, 3 % of temperatures out of range
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, is_scheduled,
                                     status, started_by, started_at, completed_by, completed_at)
  select v_org, t.location_id, t.id, t.current_version_id, (current_date - d)::date, true,
         'completed', v_owner, (current_date - d) + time '09:00', v_owner,
         (current_date - d) + coalesce(t.due_time, time '12:00') - interval '20 minutes'
           + case when random() < 0.1 then interval '2 hours' else interval '0' end
  from public.checklist_templates t
  cross join generate_series(1, v_days) d
  where t.organisation_id = v_org and random() < 0.92;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, value_number,
                                          is_out_of_range, responded_by, responded_at)
  select gen_random_uuid(), v_org, r.id, i.id,
         case when i.kind = 'check' then true end,
         case when i.kind = 'temperature' then case when random() < 0.03 then 9 else 3 end
              when i.kind = 'number' then 40 end,
         false, v_owner, r.completed_at - interval '5 minutes'
  from public.checklist_runs r
  join public.checklist_items i on i.version_id = r.version_id
  where r.organisation_id = v_org;
  update public.checklist_responses set is_out_of_range = true
   where organisation_id = v_org and value_number = 9;

  -- Corrective actions (from out-of-range readings and manual), 85 % resolved
  insert into public.corrective_actions (organisation_id, location_id, source_type, title, status, due_at,
                                         resolved_by, resolved_at, created_by, created_at)
  select v_org, v_locs[1 + (g % 3)], 'manual', 'Perf action ' || g,
         case when random() < 0.85 then 'resolved' else 'open' end,
         now() - make_interval(hours => g * 8) + interval '1 day', null, null, v_owner,
         now() - make_interval(hours => g * 8)
  from generate_series(1, 1000) g;
  update public.corrective_actions set resolved_by = v_owner, resolved_at = created_at + interval '5 hours'
   where organisation_id = v_org and status = 'resolved';

  -- Tasks: 20 a day, 90 % done
  insert into public.tasks (organisation_id, location_id, title, priority, due_at, status, completed_by, completed_at,
                            created_by, created_at, updated_at)
  select v_org, v_locs[1 + (g % 3)], 'Perf task ' || g,
         (array['low', 'normal', 'normal', 'high', 'urgent'])[1 + g % 5],
         now() - make_interval(mins => g * 72) + interval '6 hours',
         case when g > 40 and random() < 0.9 then 'done' else 'open' end, null, null, v_owner,
         now() - make_interval(mins => g * 72), now()
  from generate_series(1, v_days * 20) g;
  update public.tasks set completed_by = v_owner, completed_at = created_at + interval '4 hours'
   where organisation_id = v_org and status = 'done';

  -- Issues: 3 a day, 90 % resolved
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, status,
                                       reported_by, reported_at, resolved_by, resolved_at, updated_at)
  select v_org, l.loc, (select d.id from public.departments d where d.location_id = l.loc order by d.name limit 1),
         (array['maintenance', 'accident', 'guest', 'stock', 'security', 'other'])[1 + g % 6],
         (array['low', 'medium', 'medium', 'high', 'critical'])[1 + g % 5], 'Perf issue ' || g,
         case when g > 20 and random() < 0.9 then 'resolved' else 'open' end, v_owner,
         now() - make_interval(hours => g * 8), null, null, now()
  from generate_series(1, v_days * 3) g
  cross join lateral (select v_locs[1 + (g % 3)] as loc) l;
  update public.incident_reports set resolved_by = v_owner, resolved_at = reported_at + interval '1 day'
   where organisation_id = v_org and status = 'resolved';

  -- Handovers: 3 a day per site, 95 % acknowledged
  insert into public.handovers (organisation_id, location_id, shift_label, notes, author_id, submitted_at,
                                acknowledged_by, acknowledged_at)
  select v_org, l, 'Shift ' || s, 'Perf notes', v_owner, (current_date - d) + make_interval(hours => 6 + s * 5),
         case when random() < 0.95 then v_owner end,
         null
  from unnest(v_locs) l cross join generate_series(1, v_days) d cross join generate_series(1, 3) s;
  update public.handovers set acknowledged_at = submitted_at + interval '40 minutes'
   where organisation_id = v_org and acknowledged_by is not null;

  -- Briefings: one a day per site, acknowledged by 10 people each
  insert into public.briefings (organisation_id, location_id, briefing_date, title, body, requires_ack,
                                published_by, published_at)
  select v_org, l, current_date - d, 'Perf briefing ' || d, 'Perf body', true, v_owner,
         (current_date - d) + time '08:00'
  from unnest(v_locs) l cross join generate_series(0, v_days) d;
  insert into public.briefing_acknowledgements (briefing_id, organisation_id, user_id, acknowledged_at)
  select b.id, v_org, m.user_id, b.published_at + interval '1 hour'
  from public.briefings b
  join lateral (select user_id from public.memberships where organisation_id = v_org and user_id <> v_owner
                order by md5(user_id::text || b.id::text) limit 10) m on true
  where b.organisation_id = v_org;

  -- Food safety: 8 pieces of equipment per site, two readings a day; cleaning; deliveries
  insert into public.fs_equipment (organisation_id, location_id, name, kind, min_c, max_c, created_by, created_at, updated_at)
  select v_org, l, 'Perf fridge ' || g, 'fridge', 0, 5, v_owner, now() - make_interval(days => v_days + 5), now()
  from unnest(v_locs) l cross join generate_series(1, 8) g;
  insert into public.fs_temperature_logs (organisation_id, location_id, equipment_id, reading_c, min_c, max_c,
                                          in_range, recorded_by, recorded_at)
  select v_org, e.location_id, e.id, x.r, 0, 5, x.r <= 5, v_owner,
         (current_date - d) + make_interval(hours => 8 + s * 8)
  from public.fs_equipment e
  cross join generate_series(0, v_days) d cross join generate_series(0, 1) s
  cross join lateral (select case when random() < 0.03 + 0 * d then 8.0 else 3.0 end::numeric(4,1) as r) x
  where e.organisation_id = v_org and random() < 0.95;
  insert into public.fs_cleaning_tasks (organisation_id, location_id, title, frequency, starts_on, created_by, created_at, updated_at)
  select v_org, l, 'Perf clean ' || g, (array['daily', 'daily', 'weekly', 'monthly'])[1 + g % 4],
         current_date - v_days - 5, v_owner, now() - make_interval(days => v_days + 5), now()
  from unnest(v_locs) l cross join generate_series(1, 6) g;
  insert into public.fs_cleaning_signoffs (organisation_id, location_id, task_id, period_start, signed_by, signed_at)
  select distinct on (t.id, p.ps) v_org, t.location_id, t.id, p.ps, v_owner, p.ps + time '20:00'
  from public.fs_cleaning_tasks t
  cross join generate_series(1, v_days) d
  cross join lateral (select private.fs_period_start(t.frequency, current_date - d) as ps) p
  where t.organisation_id = v_org and random() < 0.9;
  insert into public.fs_deliveries (organisation_id, location_id, supplier_name, packaging_ok, dates_ok, outcome,
                                    issue, recorded_by, recorded_at)
  select v_org, l, 'Perf supplier', true, true, o.outcome,
         case when o.outcome <> 'accepted' then 'Perf issue' end, v_owner, (current_date - d) + time '07:30'
  from unnest(v_locs) l cross join generate_series(1, v_days) d
  cross join lateral (select case when random() < 0.05 + 0 * d then 'rejected' when random() < 0.1 then 'accepted_with_issue'
                                  else 'accepted' end as outcome) o;

  -- Rota: each person ~5 shifts a week, published, with clock records for the past
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                             break_minutes, status, published_at, created_by, created_at, updated_at)
  select v_org, a.location_id, a.department_id, a.membership_id,
         (current_date - d) + time '10:00', (current_date - d) + time '18:00', 30, 'published',
         (current_date - d) - interval '7 days', v_owner, now(), now()
  from public.employee_assignments a
  cross join generate_series(-14, v_days) d
  where a.organisation_id = v_org and extract(isodow from current_date - d) <= 5;
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at,
                                   method, status, created_at)
  select v_org, s.location_id, s.membership_id, s.id, s.starts_at + interval '3 minutes', s.ends_at,
         'kiosk', case when s.starts_at > now() - interval '7 days' then 'completed' else 'approved' end, s.starts_at
  from public.shifts s
  where s.organisation_id = v_org and s.ends_at < now();
  insert into public.time_breaks (organisation_id, entry_id, started_at, ended_at)
  select v_org, te.id, te.clock_in_at + interval '4 hours', te.clock_in_at + interval '4 hours 30 minutes'
  from public.time_entries te where te.organisation_id = v_org;

  -- A few pending approvals (leave, availability are created through the app normally)
  set local session_replication_role = origin;
end
$seed$;

analyze;
