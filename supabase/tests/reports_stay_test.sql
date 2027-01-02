-- Taventra Hub · A business sees its figures for as long as it uses Taventra Hub (owner, 01/01/2027).
-- A business of 20 years: somebody who left 14 years ago is erased, guests' details reach the end of their time, every nightly clean-up runs,
-- and the reports of those years say the same as before. What makes a person known is gone, and nobody sees more than before.
-- Dates count back from today, in whole days at noon, so the suite does not depend on the day or the hour. All failures are listed, not only the first one.
-- Self-rolling-back. success → "REPORTS STAY TESTS PASSED (24/24)".
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); up uuid := gen_random_uuid(); uq uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ma uuid; i1 uuid;
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; dep uuid; mg uuid; mt uuid; mp uuid; mq uuid; mn uuid; un uuid; t_sick uuid; t_hol uuid; br uuid; sh uuid; sg uuid; te uuid; ev uuid; rf uuid; rf2 uuid; e1 uuid;
  today date := (now() at time zone 'Europe/London')::date;
  d0 date := (now() at time zone 'Europe/London')::date - 5475;  -- 15 years ago
  s0 date := (now() at time zone 'Europe/London')::date - 7300;  -- 20 years ago
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_o1 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text;
  before jsonb; after jsonb; v jsonb; k text; x text; n bigint; r record; fails text[] := '{}'; npass int := 0; ntot int := 20; h numeric; h2 numeric;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  select z.u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rs-' || substr(z.u::text, 1, 8) || '-' || sfx || '@example.test', now(),
         jsonb_build_object('full_name', z.nm), now(), now()
  from (values (uo, 'Olive Owner'), (ug, 'Rosemary Manager'), (ut, 'Tom Member'), (up, 'Petra Uniquename'), (uq, 'Quinn Stays'), (ua, 'Alan Sagegreen')) z(u, nm);
  update public.profiles set preferred_name = case id when up then 'Rosemary' else 'Al' end where id in (up, ua);
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org from public.create_organisation('Stay Hotel', 'rs-' || sfx, '{restaurant}', 'Seaview');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org, z.k from unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'reporting', 'incidents', 'daily_operations', 'events', 'food_safety', 'audits', 'stock', 'spa', 'briefings']) with ordinality z(k, i)
  order by z.i on conflict do nothing;
  perform set_config('request.jwt.claims', '', true);
  alter table public.organisations disable trigger a_same_business;
  update public.organisations set created_at = s0::timestamp + interval '12 hours' where id = org;
  alter table public.organisations enable trigger a_same_business;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Old Mill') returning id into loc2;
  update public.locations set created_at = s0::timestamp + interval '12 hours' where organisation_id = org;
  select id into t_sick from public.leave_types where organisation_id = org and system_key = 'sick';
  select id into t_hol from public.leave_types where organisation_id = org and system_key is distinct from 'sick' and uses_allowance order by sort_order limit 1;
  insert into public.departments (organisation_id, location_id, name) values (org, loc, 'Kitchen RS') returning id into dep;
  insert into public.memberships (organisation_id, user_id, role_id, joined_at)
  select org, z.u, ro.id, (s0 + 30)::timestamp + interval '12 hours'
  from (values (ug, 'general_manager'), (ut, 'team_member'), (up, 'team_member'), (uq, 'team_member')) z(u, k) join public.roles ro on ro.organisation_id = org and ro.key = z.k;
  select id into mg from public.memberships where organisation_id = org and user_id = ug;
  select id into mt from public.memberships where organisation_id = org and user_id = ut;
  select id into mp from public.memberships where organisation_id = org and user_id = up;
  select id into mq from public.memberships where organisation_id = org and user_id = uq;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
  values (org, mg, loc, null, null, true), (org, mt, loc, dep, null, true), (org, mp, loc, dep, 'Uniquetitle', true), (org, mq, loc, dep, null, true);
  update public.memberships set starts_on = s0 + 30 where organisation_id = org and id in (mg, mt, mq);
  insert into public.staff_profiles (membership_id, organisation_id, phone, employment_type, start_date) values (mp, org, '07700900123', 'part_time', s0 + 30)
  on conflict (membership_id) do update set phone = excluded.phone, employment_type = excluded.employment_type, start_date = excluded.start_date;
  update public.staff_profiles set phone = '07700900456' where membership_id = mp;
  insert into private.staff_personal (membership_id, organisation_id, date_of_birth) values (mp, org, s0 - 17 * 365), (mq, org, s0 - 40 * 365)
  on conflict (membership_id) do update set date_of_birth = excluded.date_of_birth;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, note)
  values (org, mp, 'hourly', 1234, s0 + 30, 'Uniquenote pay'), (org, mq, 'hourly', 1100, s0 + 30, null);

  -- Old work: a shift, a clock-in with its place and a note, sickness with a reason, a briefing that was read
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, status, notes)
  select org, loc, dep, z.m, (d0 + i.i)::timestamp + interval '9 hours', (d0 + i.i)::timestamp + interval '17 hours', 30, 'published', case when z.m = mp then 'Uniquenote shift' end
  from (values (mp), (mq)) z(m), generate_series(0, 4) i(i);
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, method, status, in_latitude, in_longitude, manager_note)
  select org, loc, s.membership_id, s.id, s.starts_at, s.ends_at, 'manager', 'approved', 51.5, -0.12, case when s.membership_id = mp then 'Uniquenote entry' end from public.shifts s where s.organisation_id = org;
  insert into public.time_breaks (organisation_id, entry_id, started_at, ended_at)
  select org, t.id, t.clock_in_at + interval '3 hours', t.clock_in_at + interval '3 hours 30 minutes' from public.time_entries t where t.organisation_id = org;
  -- one clock-in with a second break and one that is still open, one where a manager typed the break
  insert into public.time_breaks (organisation_id, entry_id, started_at, ended_at)
  select org, t.id, t.clock_in_at + interval '5 hours', case i.i when 1 then t.clock_in_at + interval '5 hours 7 minutes 40 seconds' end
  from (select t1.id, t1.clock_in_at from public.time_entries t1 where t1.membership_id = mq order by t1.clock_in_at limit 1) t, generate_series(1, 2) i(i);
  alter table public.time_entries disable trigger user;
  update public.time_entries set break_minutes_override = 11 where id = (select id from public.time_entries where membership_id = mq order by clock_in_at desc limit 1);
  alter table public.time_entries enable trigger user;
  alter table public.leave_requests disable trigger user;
  insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, status, note)
  values (org, mp, t_sick, d0 + 10, d0 + 11, 'approved', 'Uniquenote illness'), (org, mp, t_hol, d0 + 20, d0 + 21, 'approved', null), (org, mp, t_hol, d0 + 25, d0 + 25, 'declined', 'Uniquenote declined'), (org, mp, t_hol, d0 + 27, d0 + 27, 'pending', 'Uniquenote pending');
  alter table public.leave_requests enable trigger user;
  alter table public.briefings disable trigger user;
  insert into public.briefings (organisation_id, briefing_date, title, body, published_at, published_by) values (org, d0, 'Old briefing', 'x', d0::timestamp + interval '8 hours', uo) returning id into br;
  alter table public.briefings enable trigger user;
  foreach x in array array[up, uq] loop
    perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
    insert into public.briefing_acknowledgements (organisation_id, briefing_id, user_id) values (org, br, x::uuid);
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- Guests of those years: enquiries, the spa's waiting list, refusals, what was sold out
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org, loc, 'Old wedding', 'wedding', 'confirmed', (d0 + 200)::timestamp, (d0 + 200)::timestamp + interval '5 hours', 80) returning id into ev;
  insert into public.ev_enquiries (organisation_id, location_id, ref, status, event_type, wanted_on, guests, name, email, phone, event_id, answered_at, first_answered_at, created_at)
  values (org, loc, 'RS1', 'booked', 'wedding', d0 + 200, 80, 'Guest Uniqueguest', 'g1@example.test', '1', ev, d0::timestamp + interval '16 hours', d0::timestamp + interval '16 hours', d0::timestamp + interval '12 hours'),
         (org, loc, 'RS2', 'declined', 'party', d0 + 90, 20, 'Guest Uniqueguest', 'g2@example.test', '2', null, d0::timestamp + interval '20 hours', d0::timestamp + interval '20 hours', d0::timestamp + interval '12 hours'),
         (org, loc, 'RS3', 'new', 'party', d0 + 91, 20, 'Guest Uniqueguest', 'g3@example.test', '3', null, null, null, d0::timestamp + interval '12 hours'),
         (org, loc, 'RS4', 'spam', 'party', d0 + 91, 20, 'Guest Uniqueguest', 'g4@example.test', '4', null, d0::timestamp + interval '13 hours', d0::timestamp + interval '13 hours', d0::timestamp + interval '12 hours');
  insert into public.spa_waitlist (organisation_id, location_id, on_date, guest_name, status)
  values (org, loc, d0, 'Guest Uniqueguest', 'open'), (org, loc, d0, 'Guest Uniqueguest', 'closed'), (org, loc, d0, 'Guest Uniqueguest', 'booked');
  insert into public.fnb_refusals (organisation_id, location_id, occurred_at, area, product, reason, description, recorded_by, witness_id)
  values (org, loc, d0::timestamp + interval '12 hours', 'bar', 'alcohol', 'no_id', 'Uniqueguest in a red coat', up, mp) returning id into rf;
  insert into public.fnb_refusals (organisation_id, location_id, occurred_at, area, product, reason, description, recorded_by)
  values (org, loc, (today - 500)::timestamp, 'bar', 'alcohol', 'no_id', 'Uniqueguest in a blue coat', uq) returning id into rf2;
  insert into public.fnb_refusal_notes (organisation_id, location_id, refusal_id, body, created_at) values (org, loc, rf, 'Uniqueguest came back', d0::timestamp + interval '13 hours');
  insert into public.fnb_eighty_six (organisation_id, location_id, name, area, reason, marked_at, expires_at) values (org, loc, 'Lobster', 'kitchen', 'ran_out', d0::timestamp + interval '12 hours', d0::timestamp + interval '20 hours');

  -- Petra came back for a second time here: the start in both places was typed again, at an age over 21
  update public.staff_profiles set start_date = d0 + 300 where membership_id = mp;
  update public.memberships set starts_on = d0 + 300, joined_at = (d0 + 300)::timestamp + interval '12 hours' where id = mp;
  -- Petra left 14 years ago and was deleted then
  update public.memberships set status = 'suspended', ends_on = d0 + 365, deleted_at = (d0 + 366)::timestamp + interval '12 hours' where id = mp;
  insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, email, reason, deleted_at, retain_until)
  select org, mp, up, 'Petra Uniquename', u.email, 'Uniquenote reason', (d0 + 366)::timestamp, today - 1 from auth.users u where u.id = up;
  insert into public.invitations (organisation_id, email, full_name, role_id, token_hash, accepted_at, accepted_by)
  select org, u.email, 'Petra Uniquename', m.role_id, encode(sha256(convert_to(sfx, 'UTF8')), 'hex'), now(), up from auth.users u, public.memberships m where u.id = up and m.id = mp;
  delete from public.notifications where organisation_id = org;
  -- Alan, called Al, goes too. Food, a supplier and messages have words like Al's names and Petra's pet name Rosemary
  insert into public.memberships (organisation_id, user_id, role_id, status, deleted_at, joined_at) select org, ua, m.role_id, 'suspended', (d0 + 366)::timestamp, (s0 + 30)::timestamp from public.memberships m where m.id = mp returning id into ma;
  -- Due a day after the first: the job takes one person per run, the one due longest first
  insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, email, deleted_at, retain_until) select org, ma, ua, 'Alan Sagegreen', u.email, (d0 + 366)::timestamp, today from auth.users u where u.id = ua;
  insert into public.allergen_ingredients (organisation_id, name, created_by) values (org, 'Rosemary', up) returning id into i1;
  insert into public.allergen_recipes (organisation_id, name, created_by) values (org, 'Alan Sagegreen', ua);
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  select org, z.who, 'update', z.t, i1, z.c from (values
    (up, 'allergen_ingredients', jsonb_build_object('k', 'food 1', 'name', 'Rosemary', 'allergens', '["celery"]'::jsonb, 'created_by', up)),
    (ua, 'allergen_recipes', jsonb_build_object('k', 'food 2', 'name', jsonb_build_object('old', 'Al', 'new', 'Alan Sagegreen'), 'created_by', ua)),
    (uo, 'suppliers', jsonb_build_object('k', 'food 3', 'name', 'Alan Sagegreen', 'contact_name', 'Alan Sagegreen', 'email', (select email from auth.users where id = ua))),
    (ua, 'st_items', jsonb_build_object('k', 'food 4', 'name', 'Alan Sagegreen', 'created_by', ua)),
    (up, 'invitations', jsonb_build_object('k', 'other person', 'full_name', 'Rosemary', 'invited_by', up)),
    (uo, 'allergen_dish_versions', jsonb_build_object('k', 'theirs 1', 'name', 'Alan Sagegreen', 'approved_by', jsonb_build_object('old', null, 'new', ua), 'approved_by_name', jsonb_build_object('old', null, 'new', 'Al'))),
    (uo, 'staff_notes', jsonb_build_object('k', 'theirs 2', 'user_id', ua, 'name', 'Al', 'full_name', 'Alan Sagegreen')),
    (uo, 'tasks', jsonb_build_object('k', 'theirs 3', 'closed_by_name', 'Alan Sagegreen'))) z(who, t, c);
  insert into public.notifications (organisation_id, recipient_id, kind, title, body, link)
  select org, uo, z.kind, z.title, z.body, z.link from (values
    ('leave.submitted', 'Al asked for leave', 'goes', null), ('rota.late', 'Late: Al''s shift', 'goes', null), ('task.assigned', 'New task: show Alan Sagegreen out', 'goes', null), ('audit.submitted', 'By Al', 'goes', '/app/x/staff/' || ma),
    ('leave.submitted', 'Alina asked for leave', 'stays', null), ('shift.changed', 'Also changed: Saturday', 'stays', null), ('task.assigned', 'New task: order Al foil', 'stays', null),
    ('allergen.updated', 'Allergen information changed: Alan Sagegreen', 'stays', null), ('finance.purchase_asked', 'Alan Sagegreen', 'stays', null), ('leave.submitted', 'Rosemary Manager asked for leave', 'stays', null),
    ('task.assigned', 'New task: chop Rosemary', 'stays', null)) z(kind, title, body, link);
  -- the second property was open in those years and closed since
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org, loc2, null, (d0 + 1)::timestamp + interval '9 hours', (d0 + 1)::timestamp + interval '15 hours', 0, 'published');
  update public.locations set archived_at = (today - 1000)::timestamp where id = loc2;
  alter table public.shifts disable trigger user;
  update public.shifts s set status = 'published', published_at = s.starts_at - interval '7 days', published_version = private.shift_version(s) where s.organisation_id = org;
  -- a shift that was Petra's, with a note, and was given to Quinn after it was published
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, status, notes, created_by)
  values (org, loc, dep, mp, (d0 + 8)::timestamp + interval '9 hours', (d0 + 8)::timestamp + interval '17 hours', 30, 'published', 'Uniquenote given away', up) returning id into sg;
  update public.shifts s set published_version = private.shift_version(s), previous_version = private.shift_version(s) where s.id = sg;
  insert into public.shift_history (organisation_id, location_id, shift_id, shift_starts_at, action, before, after)
  select org, loc, sg, s.starts_at, 'changed', private.shift_version(s), private.shift_version(s) || jsonb_build_object('membership_id', mq, 'notes', 'For Quinn') from public.shifts s where s.id = sg;
  update public.shifts set membership_id = mq, notes = 'For Quinn' where id = sg;
  alter table public.shifts enable trigger user;

  create function pg_temp.rs_say(q text, o uuid, f date, t date, l uuid) returns jsonb language plpgsql as $f$
  declare j jsonb; begin execute q into j using o, f, t, l; return coalesce(j, 'null'); exception when others then return to_jsonb(sqlstate || ' ' || sqlerrm); end $f$;
  create temp table rs_ask (k text primary key, q text) on commit drop;
  insert into rs_ask values
    ('labour', 'select public.report_labour($1, $2, $3)'),
    ('operations', 'select public.report_operations($1, $2, $3)'),
    ('enquiries', 'select public.report_event_enquiries($1, $2, $3)'),
    ('events', 'select public.report_events($1, $2, $3)'),
    ('performance', 'select jsonb_agg(to_jsonb(x) order by x::text) from public.performance_summary($1, $2, $3) x'),
    ('labour cost by department', 'select jsonb_agg(to_jsonb(x) order by x::text) from public.labour_cost_breakdown($1, $2, $3) x'),
    ('labour cost planned', 'select jsonb_agg(to_jsonb(x) order by x::text) from public.labour_cost($1, $4, $2, $2 + 30) x'),
    ('labour cost worked', 'select jsonb_agg(to_jsonb(x) order by x::text) from public.labour_cost_actual($1, $4, $2, $2 + 30) x'),
    ('sickness cost', 'select jsonb_agg(to_jsonb(x) order by x::text) from public.sickness_cost($1, $2, $3) x'),
    ('absence', 'select jsonb_agg(z order by z::text) from (select to_jsonb(x) - ''membership_id'' - ''full_name'' as z from public.absence_report($1, $2, $3) x) y'),
    ('attendance', 'select jsonb_agg(z order by z::text) from (select to_jsonb(x) - ''membership_id'' - ''full_name'' as z from public.attendance_summary($4, $2, $3) x) y'),
    ('overtime', 'select jsonb_agg(z order by z::text) from (select to_jsonb(x) - ''membership_id'' - ''full_name'' as z from public.overtime_summary($4, $2, $3) x) y'),
    ('turnover', 'select to_jsonb(x) from public.staff_turnover($1, $2 + 200, $2 + 500) x'),
    ('leavers', 'select jsonb_agg(to_jsonb(x) - ''full_name'') from public.team_leavers($1, $2 + 200, $2 + 500) x'),
    ('leavers today', 'select to_jsonb(count(*)) from public.team_leavers($1, $3 + 5400, $3 + 5416) x where x.left_at > now() - interval ''2 days'''),
    ('spa', 'select public.spa_booking_summary($1, null, $2, $3)'),
    ('read', 'select to_jsonb(count(*)) from public.briefing_acknowledgements b where b.organisation_id = $1'),
    ('refusals', 'select jsonb_agg(to_jsonb(x) - ''description'' - ''recorded_by'' - ''witness_id'' order by x.id) from public.fnb_refusals x where x.organisation_id = $1'),
    ('sold out', 'select to_jsonb(count(*)) from public.fnb_eighty_six x where x.organisation_id = $1');
  grant select on rs_ask to authenticated;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select jsonb_object_agg(a.k, pg_temp.rs_say(a.q, org, d0 - 2, d0 + 60, loc)) into before from rs_ask a;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- R1 The fixture really shows in the reports (else the comparison would prove nothing)
  select string_agg(b.key || ': ' || left(b.value::text, 120), '; ') into x from jsonb_each(before) b
  where b.value::text ~ '^"[0-9A-Z]{5} ' or (b.value in ('null', '[]', '0') and b.key <> 'leavers today');
  if x is null then npass := npass + 1; else fails := fails || ('R1 empty or refused before: ' || x); end if;

  -- Every nightly clean-up, as the jobs call them
  for r in select distinct btrim(j.command, '; ') as c from cron.job j where j.command !~* 'net\.http|demo|showcase' loop
    begin execute r.c; exception when others then fails := fails || ('a clean-up failed: ' || r.c || ': ' || sqlerrm); end;
  end loop;
  if exists (select 1 from public.memberships where id = mp) or exists (select 1 from public.ev_enquiries where organisation_id = org) or exists (select 1 from public.spa_waitlist where organisation_id = org) then
    fails := fails || 'the clean-ups did not run'::text;
  end if;

  -- R2 Every report says the same
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select jsonb_object_agg(a.k, pg_temp.rs_say(a.q, org, d0 - 2, d0 + 60, loc)) into after from rs_ask a;
  reset role;
  select string_agg(b.key, ', ' order by b.key) into x from jsonb_each(before) b where b.value is distinct from after -> b.key;
  if x is null then npass := npass + 1; else fails := fails || ('R2 changed by the clean-ups: ' || x); end if;

  -- R3 The person is gone: account, place in the business, contact details, archive row
  if not exists (select 1 from auth.users where id = up) and not exists (select 1 from public.profiles where id = up) and not exists (select 1 from public.memberships where id = mp)
     and not exists (select 1 from public.deleted_members where membership_id = mp) and exists (select 1 from public.memberships where id = mq) then npass := npass + 1;
  else fails := fails || 'R3 the person is still there'::text; end if;

  -- R4 Nowhere in the database is their name, address, phone or a note about them, nor a guest's name
  x := null;
  for r in select c.oid::regclass as t, string_agg(format('coalesce(z.%I::text, '''')', a.attname), ' || '' '' || ') as q
           from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
           where c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace)
             and a.atttypid in ('text'::regtype, 'varchar'::regtype, 'jsonb'::regtype, 'text[]'::regtype) group by c.oid loop
    execute format('select count(*) from %s z where %s ~* %L', r.t, r.q, 'uniquename|uniquetitle|uniquenote|07700900(123|456)|' || substr(up::text, 1, 8) || '-' || sfx || '|guest uniqueguest|red coat|came back') into n;
    if n > 0 and r.t::text <> 'access_grants' then x := concat_ws(', ', x, r.t || ' ' || n); end if;
  end loop;
  if x is null then npass := npass + 1; else fails := fails || ('R4 still known in: ' || x); end if;

  -- R21 A shift that is somebody else's now: theirs as it is, nothing of Petra in its versions
  ntot := ntot + 1;
  if (select s.membership_id = mq and s.notes = 'For Quinn' and s.published_version is not null and s.created_by is null from public.shifts s where s.id = sg)
     and not exists (select 1 from public.shifts s where s.id = sg and strpos(s::text, mp::text) + strpos(s::text, up::text) > 0)
     and exists (select 1 from public.shift_history z where z.shift_id = sg and z.after ->> 'notes' = 'For Quinn' and z.after ->> 'membership_id' = mq::text)
     and not exists (select 1 from public.shift_history z where z.shift_id = sg and strpos(z::text, mp::text) + strpos(z::text, up::text) > 0) then npass := npass + 1;
  else fails := fails || 'R21 a shift that was given to somebody else still tells of them, or lost more'::text; end if;

  -- R5 The colleague without a name: no way to sign in, no contact, a deleted place with the same role
  select t.membership_id into mn from public.time_entries t where t.organisation_id = org and t.membership_id <> mq limit 1;
  select m.user_id into un from public.memberships m where m.id = mn and m.deleted_at is not null and m.status = 'suspended' and m.role_id = (select role_id from public.memberships where id = mq);
  if un is not null and un <> up and mn <> mp
     and exists (select 1 from auth.users u where u.id = un and u.email is null and u.phone is null and u.encrypted_password is null and u.email_confirmed_at is null)
     and not exists (select 1 from auth.identities i where i.user_id = un)
     and exists (select 1 from public.profiles p where p.id = un and p.full_name = 'Former colleague' and p.email is null)
     and not exists (select 1 from public.notifications x1 where x1.recipient_id = un) then npass := npass + 1;
  else fails := fails || 'R5 no nameless colleague, or one who could sign in'::text; end if;

  -- R6 What moved carries no place, note or day of birth; the month of birth only because they were under 21 on their first paid day, whatever start date was typed later
  if exists (select 1 from public.time_entries t where t.membership_id = mn) and not exists (select 1 from public.time_entries t where t.membership_id = mn and (t.in_latitude is not null or t.manager_note is not null))
     and not exists (select 1 from public.leave_requests l where l.membership_id = mn and l.note is not null)
     and (select date_of_birth from private.staff_personal where membership_id = mn) = date_trunc('month', s0 - 17 * 365)::date
     and (select sp.phone is null and sp.employment_type = 'part_time' and sp.start_date = d0 + 300 from public.staff_profiles sp where sp.membership_id = mn) then npass := npass + 1;
  else fails := fails || 'R6 more than needed moved, or too little'::text; end if;

  -- R7 A refused leave request is not kept, nor one that nobody answered: it would wait in the Action Centre for ever
  if exists (select 1 from public.leave_requests where membership_id = mn) and not exists (select 1 from public.leave_requests where organisation_id = org and status <> 'approved') then npass := npass + 1;
  else fails := fails || 'R7 the refused request stayed'::text; end if;

  -- R8 Nobody sees more than before: a team member sees no hours or leave of the nameless one, pay needs the permission and two steps
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.time_entries t where t.membership_id = mn;
  select n + count(*) into n from public.leave_requests l where l.membership_id = mn;
  v := pg_temp.rs_say('select jsonb_agg(to_jsonb(x)) from public.pay_rate_changes($1, $2, $3) x', org, s0, s0 + 60, loc);
  perform set_config('request.jwt.claims', c_o1, true);
  v := jsonb_build_array(v, pg_temp.rs_say('select jsonb_agg(to_jsonb(x)) from public.pay_rate_changes($1, $2, $3) x', org, s0, s0 + 60, loc));
  reset role;
  if mn is not null and n = 0 and v::text !~ '1234' then npass := npass + 1; else fails := fails || ('R8 seen by somebody new: ' || n || ' ' || left(v::text, 200)); end if;

  -- R9 The nameless one is in no list of people who work here
  if mn is not null and not exists (select 1 from public.memberships where id = mn and (status = 'active' or deleted_at is null)) and not exists (select 1 from public.deleted_members where membership_id = mn) then npass := npass + 1;
  else fails := fails || 'R9 listed as a colleague'::text; end if;

  -- R10 The log still says when and by whom, and nothing else about the person
  select count(*) into n from public.audit_logs a where a.organisation_id = org and a.entity_type = 'time_entries' and a.changes ->> 'membership_id' = mn::text and a.changes ? 'clock_in_at';
  if n > 0 and not exists (select 1 from public.audit_logs a where a.organisation_id = org and a.changes ->> 'membership_id' = mn::text and jsonb_strip_nulls(a.changes) ?| array['manager_note', 'in_latitude', 'note', 'phone', 'notes']) then npass := npass + 1;
  else fails := fails || ('R10 the log: ' || n); end if;

  -- R11 A second night changes nothing more
  perform private.purge_deleted_members(); perform private.fnb_retention_sweep(); perform private.ev_enquiries_purge(); perform private.spa_guest_purge(today);
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select string_agg(a.k, ', ') into x from rs_ask a where pg_temp.rs_say(a.q, org, d0 - 2, d0 + 60, loc) is distinct from after -> a.k;
  reset role;
  if x is null then npass := npass + 1; else fails := fails || ('R11 changed by the second night: ' || x); end if;

  -- R12 A refusal stays; its description and notes go after the time the business chose, 12 months when it chose nothing
  if (select r1.description is null from public.fnb_refusals r1 where r1.id = rf) and not exists (select 1 from public.fnb_refusal_notes where refusal_id = rf)
     and (select r1.description is null from public.fnb_refusals r1 where r1.id = rf2) then npass := npass + 1;
  else fails := fails || 'R12 refusals: lost, or the text stayed'::text; end if;

  -- R13 The business chooses longer, within limits; only who manages the business can
  begin
    insert into public.fnb_refusals (organisation_id, location_id, occurred_at, area, product, reason, description) values (org, loc, (today - 500)::timestamp, 'bar', 'alcohol', 'no_id', 'Green coat') returning id into rf2;
    perform set_config('request.jwt.claims', c_t, true);
    set local role authenticated;
    execute 'update public.organisations set refusal_text_months = 72 where id = $1' using org;
    get diagnostics n = row_count;
    perform set_config('request.jwt.claims', c_o, true);
    execute 'update public.organisations set refusal_text_months = 24 where id = $1' using org;
    reset role;
    perform private.fnb_retention_sweep();
    if n = 0 and (select description from public.fnb_refusals where id = rf2) = 'Green coat' then
      begin execute 'update public.organisations set refusal_text_months = 1200 where id = $1' using org; fails := fails || 'R13 no upper limit'::text;
      exception when check_violation then npass := npass + 1; end;
    else fails := fails || ('R13 the setting: ' || n); end if;
  exception when others then reset role; fails := fails || ('R13 ' || sqlerrm); end;

  -- R14 A refusal still can't be changed or deleted, not even by the clean-up's switch
  n := 0;
  perform set_config('taventra.fnb_retention', 'on', true);
  begin update public.fnb_refusals set description = 'other' where id = rf2; exception when others then n := n + 1; end;
  begin update public.fnb_refusals set reason = 'behaviour', description = null where id = rf2; exception when others then n := n + 1; end;
  begin delete from public.fnb_refusals where id = rf2; exception when others then n := n + 1; end;
  perform set_config('taventra.fnb_retention', 'off', true);
  begin update public.fnb_refusals set description = null where id = rf2; exception when others then n := n + 1; end;
  if n = 4 then npass := npass + 1; else fails := fails || ('R14 a refusal could be changed: ' || n); end if;

  -- R15 The counts that stay name nobody and nobody reads them directly
  if to_regclass('private.ev_enquiries_past') is not null and to_regclass('private.spa_waitlist_past') is not null then
    select count(*) into n from information_schema.columns c where c.table_schema = 'private' and c.table_name in ('ev_enquiries_past', 'spa_waitlist_past')
      and c.column_name not in ('id', 'organisation_id', 'location_id', 'event_type', 'created_on', 'answered', 'hours', 'event_id', 'on_date', 'not_booked');
    if n = 0 and not has_table_privilege('authenticated', 'private.ev_enquiries_past', 'select') and not has_table_privilege('authenticated', 'private.spa_waitlist_past', 'select') then npass := npass + 1;
    else fails := fails || 'R15 more than counts, or open to read'::text; end if;
  else fails := fails || 'R15 no counts kept'::text; end if;

  -- R16 The whole 20 years in one report
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  x := null;
  foreach k in array array['report_labour', 'report_operations', 'report_event_enquiries', 'report_events', 'report_food_safety', 'report_audits', 'report_stock'] loop
    v := pg_temp.rs_say(format('select public.%I($1, $2, $3)', k), org, s0, today, loc);
    if jsonb_typeof(v) = 'string' then x := concat_ws(', ', x, k || ' ' || v); end if;
  end loop;
  if x is null then npass := npass + 1; else fails := fails || ('R16 refused 20 years: ' || x); end if;

  -- R17 A property that was closed later is in the years when it was open, and not after that
  if public.report_labour(org, d0 - 2, d0 + 60)::text like '%Old Mill%' and public.report_labour(org, today - 90, today)::text not like '%Old Mill%'
     and public.report_food_safety(org, d0 - 2, d0 + 60)::text like '%Old Mill%' then npass := npass + 1;
  else fails := fails || 'R17 the closed property'::text; end if;

  -- R18 The list of posts opens the first year
  if (public.hr_headcount(org, d0) ->> 'year')::date <= d0 and (public.hr_headcount(org, s0 - 4000) ->> 'year')::date > s0 - 400 then npass := npass + 1;
  else fails := fails || ('R18 the list of posts starts ' || (public.hr_headcount(org, d0) ->> 'year')); end if;
  reset role;

  -- R19 Only the clean-up erases: nobody signed in can call it, and somebody who works here can't be made nameless
  if to_regprocedure('private.keep_nameless(uuid)') is null then fails := fails || 'R19 no such function'::text;
  else
    begin execute 'select private.keep_nameless($1)' using mq; fails := fails || 'R19 somebody who works here became nameless'::text;
    exception when others then
      if sqlerrm like 'Only somebody who was deleted%' and not has_function_privilege('authenticated', 'private.keep_nameless(uuid)', 'execute') then npass := npass + 1;
      else fails := fails || ('R19 ' || sqlerrm); end if;
    end;
  end if;

  -- R20 Outside an erasure the checks of hours and rota work as ever
  n := 0;
  select id into sh from public.shifts where organisation_id = org and membership_id = mq limit 1;
  select count(*) into n from public.shift_history where shift_id = sh;
  update public.shifts set ends_at = ends_at + interval '15 minutes' where id = sh;
  if (select count(*) from public.shift_history where shift_id = sh) > n and coalesce(current_setting('taventra.erasing_person', true), '') = '' then npass := npass + 1;
  else fails := fails || 'R20 a change to a shift is no longer written down'::text; end if;

  -- R22 The hours worked: breaks that ended count, one still open does not, what a manager typed goes first
  ntot := ntot + 1;
  select round(sum(greatest(0, round(extract(epoch from (t.clock_out_at - t.clock_in_at)) / 60) - coalesce(t.break_minutes_override,
    (select coalesce(sum(round(extract(epoch from (b.ended_at - b.started_at)) / 60)), 0) from public.time_breaks b where b.entry_id = t.id and b.ended_at is not null))))) into h
  from public.time_entries t where t.organisation_id = org and t.location_id = loc;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select (e ->> 'worked_minutes')::numeric into h2 from jsonb_array_elements(public.report_labour(org, d0 - 2, d0 + 60)) e where e ->> 'location_id' = loc::text;
  -- ... and the sums are for those who may open the reports
  execute 'select count(*) from private.break_totals($1, $2, $3)' into n using org, s0::timestamptz, now();
  perform set_config('request.jwt.claims', c_t, true);
  execute 'select $1 * 1000 + count(*) from private.break_totals($2, $3, $4)' into n using n, org, s0::timestamptz, now();
  reset role;
  if h > 0 and h = h2 and n = 10000 then npass := npass + 1; else fails := fails || format('R22 minutes worked %s, in the report %s, breaks read %s', h, h2, n); end if;

  -- R23 Food, suppliers and other people keep their names in the log, whatever somebody who was erased was called; next to their id the name goes
  ntot := ntot + 1;
  select string_agg(a.changes::text, '; ') into x from public.audit_logs a where a.organisation_id = org and a.changes ? 'k' and case a.changes ->> 'k'
    when 'food 1' then a.changes ->> 'name' <> 'Rosemary' or a.changes -> 'allergens' <> '["celery"]' or a.changes ->> 'created_by' is not null
    when 'food 2' then a.changes -> 'name' <> '{"old": "Al", "new": "Alan Sagegreen"}' or a.changes ->> 'created_by' is not null
    when 'food 3' then a.changes ->> 'name' <> 'Alan Sagegreen' or a.changes ->> 'contact_name' <> 'Alan Sagegreen' or a.changes ->> 'email' is null
    when 'food 4' then a.changes ->> 'name' <> 'Alan Sagegreen' or a.changes ->> 'created_by' is not null
    when 'other person' then a.changes ->> 'full_name' <> 'Rosemary'
    when 'theirs 1' then a.changes ->> 'name' <> 'Alan Sagegreen' or a.changes -> 'approved_by_name' ->> 'new' <> 'Former colleague' or a.changes -> 'approved_by' ->> 'new' is not null
    when 'theirs 2' then a.changes ->> 'name' <> 'Former colleague' or a.changes ->> 'full_name' <> 'Former colleague'
    else a.changes ->> 'closed_by_name' <> 'Former colleague' end;
  select count(*) into n from public.audit_logs a where a.organisation_id = org and a.changes ? 'k';
  if x is null and n = 8 and exists (select 1 from public.allergen_ingredients where id = i1 and name = 'Rosemary') and exists (select 1 from public.allergen_recipes where organisation_id = org and name = 'Alan Sagegreen') then npass := npass + 1;
  else fails := fails || format('R23 %s lines, wrong: %s', n, x); end if;

  -- R24 Of the messages only those about the person go: Al is not in "also", "Alina" or a dish
  ntot := ntot + 1;
  select string_agg(z.title, '; ') filter (where z.body = 'goes'), count(*) filter (where z.body = 'stays') into x, n from public.notifications z where z.organisation_id = org and z.body in ('goes', 'stays');
  if x is null and n = 7 then npass := npass + 1; else fails := fails || format('R24 %s of 7 stayed, should have gone: %s', n, x); end if;

  if cardinality(fails) > 0 then raise exception E'REPORTS STAY TESTS FAILED (%/%):\n  %', npass, ntot, array_to_string(fails, E'\n  '); end if;
  raise exception 'REPORTS STAY TESTS PASSED (%/%)', npass, ntot;
end;
$t$;
