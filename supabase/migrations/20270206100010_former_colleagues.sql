-- Taventra Hub · Reports of old years stay the same when somebody is erased (owner, 01/01/2027: a business sees its figures for as long as it uses Taventra Hub).
-- Ten years after somebody is deleted they are erased, and everything hung on them went along: their hours, shifts, leave, pay rates and place of work. So the
-- hours, labour cost, sickness, staff turnover, wages in Finance and read briefings of old years became smaller at night.
-- Now a colleague without a name takes over what the reports count, and the person is erased as before. Only what is named in private.keep_nameless() moves:
-- everything else about the person goes, in a table made tomorrow too. Notes, places of clock-ins and contact details don't move, the invitation they came in with goes too, and the person's lines in the
-- audit log lose everything but times, places and states. Who may see hours or pay doesn't change: the same role, property and department.
-- Roll back: docs/rollback/2027-02-06-former-colleagues.sql

-- While somebody is being erased, the checks and notes of an ordinary change don't run: nothing of the record itself changes.
create function private.erasing_person() returns boolean
language sql stable set search_path = '' as $$ select coalesce(current_setting('taventra.erasing_person', true), '') = 'on' $$;
revoke all on function private.erasing_person() from public, anon, authenticated;
comment on function private.erasing_person() is 'True only inside private.purge_deleted_members(). Asked by triggers, which run as the owner.';

do $p$
declare
  f text; d text; was constant text := E'\nbegin\n';
begin
  foreach f in array array['audit_row_change', 'shift_week_lock', 'shift_before_write', 'shift_track_changes', 'shift_log', 'record_shift_notice',
                           'time_entry_before_update', 'leave_before_write', 'ensure_role_assignable'] loop
    d := pg_get_functiondef(('private.' || f || '()')::regprocedure);
    if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 or d like '%erasing_person%' then raise exception 'private.% has changed: read it again.', f; end if;
    -- a role that was archived since may go along, so that one asks nothing about the kind of change
    execute replace(d, was, was || '  -- Somebody is erased: a colleague without a name takes over the record (20270206100010).' || E'\n'
      || case when f = 'ensure_role_assignable' then '  if ' else '  if tg_op = ''UPDATE'' and ' end || 'private.erasing_person() then return new; end if;' || E'\n');
  end loop;
end $p$;

-- The details of a shift, in its versions and history: the same for somebody else, without the note.
create function private.shift_details_nameless(p jsonb, p_old uuid, p_new uuid) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(x.v) <> 'object' then x.v else x.v
    || case when x.v ? 'notes' then '{"notes": null}'::jsonb else '{}' end
    || case when jsonb_typeof(x.v -> 'published_version') = 'object' then jsonb_build_object('published_version', (x.v -> 'published_version') || '{"notes": null}') else '{}' end
    || case when jsonb_typeof(x.v -> 'previous_version') = 'object' then jsonb_build_object('previous_version', (x.v -> 'previous_version') || '{"notes": null}') else '{}' end end
  from (select replace(p::text, p_old::text, p_new::text)::jsonb as v) x
$$;
revoke all on function private.shift_details_nameless(jsonb, uuid, uuid) from public, anon, authenticated;

-- A colleague without a name, with the records of one person that reports count. Returns the new membership.
create function private.keep_nameless(p_membership uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships; v_user uuid := gen_random_uuid(); v_new uuid := gen_random_uuid(); v_first date;
begin
  select * into strict m from public.memberships where id = p_membership for update;
  if m.deleted_at is null then raise exception 'Only somebody who was deleted can be erased.' using errcode = 'P0001'; end if;
  v_first := coalesce(m.starts_on, (m.joined_at at time zone 'Europe/London')::date);

  -- No email, password or identity: nobody can ever sign in with it, and its place in the business is a deleted one.
  insert into auth.users (id, instance_id, aud, role, confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '', '', '', '', '{}', '{"full_name": "Former colleague"}', now(), now());
  insert into public.memberships (id, organisation_id, user_id, role_id, status, joined_at, created_at, deleted_at, starts_on, ends_on)
  values (v_new, m.organisation_id, v_user, m.role_id, 'suspended', m.joined_at, m.created_at, m.deleted_at, m.starts_on, m.ends_on);

  -- Where they worked: reports are per property and department, and it decides who may see them
  update public.employee_assignments set membership_id = v_new, job_title = null where membership_id = m.id;

  -- Planned and worked hours
  update public.shifts s set membership_id = v_new, notes = null,
    published_version = private.shift_details_nameless(s.published_version, m.id, v_new), previous_version = private.shift_details_nameless(s.previous_version, m.id, v_new)
  where s.membership_id = m.id;
  update public.shift_history h set membership_id = case when h.membership_id = m.id then v_new else h.membership_id end,
    before = private.shift_details_nameless(h.before, m.id, v_new), after = private.shift_details_nameless(h.after, m.id, v_new)
  where h.membership_id = m.id or h.shift_id in (select s.id from public.shifts s where s.membership_id = v_new union select k.shift_id from public.shift_history k where k.membership_id = m.id);
  update public.rota_change_notices set membership_id = v_new where membership_id = m.id;
  update public.time_entries set membership_id = v_new, manager_note = null, in_latitude = null, in_longitude = null, in_accuracy_m = null, in_distance_m = null,
    out_latitude = null, out_longitude = null, out_accuracy_m = null, out_distance_m = null where membership_id = m.id;
  update public.time_entry_reopenings set reason = '---', manager_note = null where entry_id in (select t.id from public.time_entries t where t.membership_id = v_new);

  -- Leave and sickness: the kind and the days, never the reason. What was refused or taken back goes.
  update public.leave_requests set membership_id = v_new, note = null, decision_note = null, internal_note = null
  where membership_id = m.id and status in ('approved', 'pending', 'clarification_requested');

  -- What an hour cost. Read only through the pay functions (pay.manage and two-step sign-in), as before.
  update private.pay_rates set membership_id = v_new, note = null where membership_id = m.id;
  update private.rota_contract_history set membership_id = v_new where membership_id = m.id;
  update public.rota_people set membership_id = v_new, wtr_opt_out = false, opt_out_signed_on = null, leave_days = null, leave_hours = null where membership_id = m.id;
  insert into public.staff_profiles (membership_id, organisation_id, employment_type, start_date)
  select v_new, sp.organisation_id, sp.employment_type, sp.start_date from public.staff_profiles sp where sp.membership_id = m.id;
  update public.memberships set starts_on = m.starts_on where id = v_new and starts_on is distinct from m.starts_on;
  -- Employer National Insurance depends on being under 21 (an apprentice under 25) on the last day of a month. So the month of birth, never the day,
  -- and only of somebody who was that young when they started.
  insert into private.staff_personal (membership_id, organisation_id, date_of_birth)
  select v_new, pd.organisation_id,
         case when to_char(pd.date_of_birth, 'MM-DD') = '02-29' then pd.date_of_birth + 1 else date_trunc('month', pd.date_of_birth)::date end
  from private.staff_personal pd left join public.staff_profiles sp on sp.membership_id = pd.membership_id
  where pd.membership_id = m.id and pd.date_of_birth > v_first - case when sp.employment_type = 'apprentice' then interval '25 years' else interval '21 years' end;

  -- Money shared as tips stays as it was paid (without a colleague it would count as "still to pay another way"). The record itself keeps its own time.
  update private.tip_shares set membership_id = v_new, person = 'Former colleague' where membership_id = m.id;

  -- Spa figures per therapist, and how many people read a briefing, a procedure or an allergen sheet
  update public.spa_appointments set therapist_id = v_new where therapist_id = m.id;
  update public.briefing_acknowledgements set user_id = v_user where user_id = m.user_id and organisation_id = m.organisation_id;
  update public.sop_acknowledgements set user_id = v_user where user_id = m.user_id and organisation_id = m.organisation_id;
  update public.allergen_acknowledgements set user_id = v_user where user_id = m.user_id and organisation_id = m.organisation_id;
  return v_new;
end $$;
revoke all on function private.keep_nameless(uuid) from public, anon, authenticated;

-- The audit log keeps that something was changed, when and by whom. Of an erased person's lines only times, places and states stay.
-- Lines are found by index (20 years of them are too many to read through at night): a full line names the membership, a change is found by its record.
create index audit_logs_membership_idx on public.audit_logs ((changes ->> 'membership_id')) where changes ? 'membership_id';
create function private.blank_person_audit(p_org uuid, p_old uuid, p_new uuid, p_invitations uuid[]) returns void
language sql security definer set search_path = '' as $$
  with about as materialized (
    select a.entity_type, a.entity_id, a.id from public.audit_logs a
    where a.changes ? 'membership_id' and a.changes ->> 'membership_id' = p_old::text and a.organisation_id = p_org
  ), named as materialized (
    select entity_type, entity_id from about where entity_id is not null
    union select 'memberships', p_old
    union select 'staff_profiles', p_old
    union select 'rota_people', p_old
    union select 'invitations', i from unnest(p_invitations) i
    union select 'shifts', s.id from public.shifts s where s.membership_id = p_new
    union select 'time_entries', t.id from public.time_entries t where t.membership_id = p_new
    union select 'leave_requests', r.id from public.leave_requests r where r.membership_id = p_new
    union select 'employee_assignments', e.id from public.employee_assignments e where e.membership_id = p_new
  ), lines as (
    select id from about
    union select a.id from named n join public.audit_logs a on a.entity_type = n.entity_type and a.entity_id = n.entity_id where a.organisation_id = p_org
  )
  update public.audit_logs a set entity_id = case when a.entity_id = p_old then p_new else a.entity_id end,
    changes = (select coalesce(jsonb_object_agg(c.key, c.value), '{}') from jsonb_each(replace(a.changes::text, p_old::text, p_new::text)::jsonb) c
               where c.key = any (array['id', 'organisation_id', 'location_id', 'department_id', 'membership_id', 'shift_id', 'status', 'starts_at', 'ends_at', 'break_minutes', 'is_training',
                 'clock_in_at', 'clock_out_at', 'starts_on', 'ends_on', 'leave_type_id', 'published_at', 'approved_at', 'deleted_at', 'created_at']))
  from lines l where l.id = a.id
$$;
revoke all on function private.blank_person_audit(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;

-- A change to somebody's staff record says whose it is, so that it can be found when they are erased (the table has no id of its own).
do $p$
declare
  d text := pg_get_functiondef('private.audit_row_change()'::regprocedure);
  was constant text := $q$case when row_data ? 'id' then (row_data ->> 'id')::uuid end,$q$;
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'private.audit_row_change has changed: read it again.'; end if;
  execute replace(d, was, $q$case when row_data ? 'id' then (row_data ->> 'id')::uuid when tg_table_name in ('staff_profiles', 'rota_people') then (row_data ->> 'membership_id')::uuid end,$q$);
  -- Somebody erased left on the day they were deleted, not again tonight
  d := pg_get_functiondef('public.team_leavers(uuid, date, date)'::regprocedure);
  if (length(d) - length(replace(d, $q$al.action = 'delete'$q$, ''))) / length($q$al.action = 'delete'$q$) <> 1 then raise exception 'public.team_leavers has changed: read it again.'; end if;
  execute replace(d, $q$al.action = 'delete'$q$, $q$al.action = 'delete' and not exists (select 1 from public.memberships k where k.id = al.entity_id)$q$);
end $p$;

CREATE OR REPLACE FUNCTION private.purge_deleted_members()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
  v_new uuid;
  v_invitations uuid[];
  v_state text;
begin
  for r in
    select d.id, d.membership_id, d.user_id, d.organisation_id
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
      -- a person whose records are kept for a claim stays until the hold ends
      and not exists (select 1 from private.hr_holds h where h.membership_id = m.id and h.released_at is null)
    order by d.retain_until, d.id
  loop
    begin
      -- what the reports count goes to a colleague without a name; everything else about the person goes with them
      perform set_config('taventra.erasing_person', 'on', true);
      v_new := private.keep_nameless(r.membership_id);
      perform set_config('taventra.erasing_person', '', true);
      delete from public.memberships where id = r.membership_id; -- cascades to the archive row
      -- the invitation they came in with has their name and address too
      with gone as (delete from public.invitations i where i.organisation_id = r.organisation_id and i.accepted_by = r.user_id returning i.id)
      select coalesce(array_agg(g.id), '{}') into v_invitations from gone g;
      if not exists (select 1 from public.memberships where user_id = r.user_id)
         and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
        delete from auth.users where id = r.user_id;
      end if;
      perform private.blank_person_audit(r.organisation_id, r.membership_id, v_new, v_invitations);
      n := n + 1;
    exception when others then
      v_state := sqlstate;
      perform set_config('taventra.erasing_person', '', true);
      raise warning 'a deleted person could not be erased (%)', v_state;
      insert into private.app_faults as f (on_day, kind, route, digest, release, seen)
      values ((now() at time zone 'Europe/London')::date, 'part', 'Erasing deleted people', v_state, 'database', 1)
      on conflict (on_day, kind, route, digest) do update set seen = f.seen + 1, last_at = clock_timestamp();
    end;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$function$;
